# Refactor index.ts + Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce `index.ts` from 1720 lines to ~200 lines by extracting per-tool handlers and shared helpers, and remove the dead `web-search` code paths.

**Architecture:** Split the giant `switch (name)` in `index.ts` into one handler file per tool under `handlers/`. Each handler exports a default async `handle(args)` function. A shared `handlers/_shared.ts` provides `textResponse()`, `errorResponse()`, and an `argGuardError()` helper. Type guards move next to their handlers. `index.ts` keeps only: module loading (eager/lazy logic — unchanged), a `handlers` lookup map, and the two `setRequestHandler` registrations. The `loadModule` function stays in `index.ts` and is passed into each handler as a parameter so handlers stay testable without mocking the whole server.

**Tech Stack:** TypeScript (ESNext + bundler resolution), Bun runtime, `@modelcontextprotocol/sdk` v1.5+, ESM with `.js` import suffixes (already used in `tests/setup.ts`).

## Global Constraints

- **Module resolution:** Imports between source files MUST omit the `.js` suffix (matches `index.ts`/`tools.ts` current style under `tsconfig` bundler resolution). Imports inside `tests/` MAY keep `.js` (already the test convention).
- **Indentation:** Tabs (matches `index.ts` current style — verify with `cat -A` if unsure).
- **No new dependencies:** Do not add `zod` validation, no schema generators. Type guards remain hand-written.
- **No behavior change:** Tool responses (text, `isError`, status codes) must be byte-identical to current `index.ts` output. The `errorMessage.includes("access") ? errorMessage : \`Error accessing X: ${errorMessage}\`` pattern must be preserved per-tool.
- **Eager/lazy loading stays:** Do NOT refactor the `attemptEagerLoading`/`safeModeFallback`/timeout logic. That is out of scope for this plan.
- **Tests:** `bun run test:contacts` and `bun run test:mcp` must pass after every task. Run `bun run dev` once at the end and confirm the server starts without errors.
- **Commit cadence:** One commit per task. Conventional commit prefix: `refactor:` for handler extractions, `chore:` for cleanup, `feat:` only if new functionality (none in this plan).

## File Structure

```
apple-mcp/
├── index.ts                          (1720 → ~200 lines: keep module loading + dispatch)
├── handlers/
│   ├── _shared.ts                    (NEW: response builders + guard error)
│   ├── contacts.ts                   (NEW: handle() + isContactsArgs)
│   ├── notes.ts                      (NEW)
│   ├── messages.ts                   (NEW)
│   ├── mail.ts                       (NEW)
│   ├── reminders.ts                  (NEW)
│   ├── calendar.ts                   (NEW)
│   └── maps.ts                       (NEW)
├── tools.ts                          (unchanged)
├── utils/
│   ├── web-search.ts                 (DELETE)
│   └── (others unchanged)
├── package.json                      (MODIFY: drop test:web-search script)
└── test-runner.ts                    (MODIFY: drop web-search entry)
```

Each `handlers/<tool>.ts` owns:
1. The type-guard function for that tool's args (`isXxxArgs`)
2. The `default export` async `handle(args, loadModule)` function

`_shared.ts` owns:
1. `textResponse(text: string, isError?: boolean)` — builds `{ content: [{type:"text", text}], isError }`
2. `accessAwareError(prefix: string, err: unknown)` — builds the "errorMessage.includes('access')…" response
3. Type alias `ToolResponse = { content: {type:"text", text:string}[]; isError: boolean }`
4. Type alias `LoadModule = <K extends keyof ModuleMap>(name: K) => Promise<ModuleMap[K]>` (re-exported from a shared types file — see Task 1)

---

## Task 1: Add `_shared.ts` and lift `ModuleMap` / `LoadModule` types

**Files:**
- Create: `handlers/_shared.ts`
- Modify: `index.ts:29-50` (extract `ModuleMap` type so handlers can import it)

**Interfaces:**
- Consumes: nothing
- Produces:
  - `export type ToolResponse = { content: Array<{ type: "text"; text: string }>; isError: boolean }`
  - `export type ModuleMap = { contacts: typeof import("../utils/contacts").default; notes: ...; message: ...; mail: ...; reminders: ...; calendar: ...; maps: ...; }`
  - `export type LoadModule = <T extends keyof ModuleMap>(name: T) => Promise<ModuleMap[T]>`
  - `export function textResponse(text: string, isError = false): ToolResponse`
  - `export function accessAwareError(prefix: string, err: unknown): ToolResponse`

- [ ] **Step 1: Create `handlers/_shared.ts`**

```ts
export type ToolResponse = {
	content: Array<{ type: "text"; text: string }>;
	isError: boolean;
};

export type ModuleMap = {
	contacts: typeof import("../utils/contacts").default;
	notes: typeof import("../utils/notes").default;
	message: typeof import("../utils/message").default;
	mail: typeof import("../utils/mail").default;
	reminders: typeof import("../utils/reminders").default;
	calendar: typeof import("../utils/calendar").default;
	maps: typeof import("../utils/maps").default;
};

export type LoadModule = <T extends keyof ModuleMap>(
	name: T,
) => Promise<ModuleMap[T]>;

export function textResponse(text: string, isError = false): ToolResponse {
	return {
		content: [{ type: "text", text }],
		isError,
	};
}

export function accessAwareError(prefix: string, err: unknown): ToolResponse {
	const errorMessage = err instanceof Error ? err.message : String(err);
	return textResponse(
		errorMessage.includes("access")
			? errorMessage
			: `${prefix}: ${errorMessage}`,
		true,
	);
}
```

- [ ] **Step 2: Confirm `index.ts` still type-checks (no consumer yet — just verify no syntax issue in `_shared.ts`)**

Run: `bun run dev`
Expected: server prints `Starting apple-mcp server...` and `All modules loaded successfully…` or the safe-mode fallback message. Ctrl-C to stop.

- [ ] **Step 3: Run integration smoke test**

Run: `bun run test:contacts`
Expected: passes (or matches the pre-refactor baseline — capture the baseline output before this task if unsure).

- [ ] **Step 4: Commit**

```bash
git add handlers/_shared.ts
git commit -m "refactor: add handlers/_shared.ts with response helpers and shared types"
```

---

## Task 2: Extract `contacts` handler

**Files:**
- Create: `handlers/contacts.ts`
- Modify: `index.ts` — replace `case "contacts": { … }` block with `handlers.contacts(args)` dispatch (final wiring happens in Task 9; for now keep the switch but call `handleContacts(args, loadModule)` and verify equivalence)

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError` from `_shared.ts`
- Produces: `export default async function handleContacts(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Create `handlers/contacts.ts` with the guard + handler copied from `index.ts:208-274` and `index.ts:1180-1220` (search for `isContactsArgs`)**

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isContactsArgs(args: unknown): args is { name?: string } {
	if (typeof args !== "object" || args === null) return false;
	const { name } = args as { name?: unknown };
	if (name !== undefined && typeof name !== "string") return false;
	return true;
}

export default async function handleContacts(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isContactsArgs(args)) {
		throw new Error("Invalid arguments for contacts tool");
	}

	try {
		const contactsModule = await loadModule("contacts");

		if (args.name) {
			const numbers = await contactsModule.findNumber(args.name);
			return textResponse(
				numbers.length
					? `${args.name}: ${numbers.join(", ")}`
					: `No contact found for "${args.name}". Try a different name or use no name parameter to list all contacts.`,
			);
		}

		const allNumbers = await contactsModule.getAllNumbers();
		const contactCount = Object.keys(allNumbers).length;

		if (contactCount === 0) {
			return textResponse(
				"No contacts found in the address book. Please make sure you have granted access to Contacts.",
			);
		}

		const formattedContacts = Object.entries(allNumbers)
			.filter(([_, phones]) => phones.length > 0)
			.map(([name, phones]) => `${name}: ${phones.join(", ")}`);

		return textResponse(
			formattedContacts.length > 0
				? `Found ${contactCount} contacts:\n\n${formattedContacts.join("\n")}`
				: "Found contacts but none have phone numbers. Try searching by name to see more details.",
		);
	} catch (error) {
		return accessAwareError("Error accessing contacts", error);
	}
}
```

> ⚠️ Before pasting, run `grep -n "case \"contacts\"" index.ts` and `grep -n "isContactsArgs" index.ts` to find the exact line ranges and copy the bodies verbatim. The code above is a faithful translation — diff it against `index.ts` line-by-line before commit.

- [ ] **Step 2: Replace the `case "contacts": { … }` body in `index.ts` with a one-line dispatch**

In `index.ts`, find the `case "contacts": { … break-or-end }` block (approx lines 208–274) and replace it with:

```ts
case "contacts": {
	const { default: handleContacts } = await import("./handlers/contacts");
	return await handleContacts(args, loadModule);
}
```

(Dynamic import keeps lazy semantics. Task 9 switches to static imports.)

- [ ] **Step 3: Delete `isContactsArgs` from `index.ts` (search for its definition and remove)**

Run: `grep -n "function isContactsArgs" index.ts`
Remove the function and any blank lines it leaves behind.

- [ ] **Step 4: Run contacts integration test**

Run: `bun run test:contacts`
Expected: PASS (same result as before refactor).

- [ ] **Step 5: Manual smoke**

Run: `bun run dev`
Expected: starts without errors. Ctrl-C.

- [ ] **Step 6: Commit**

```bash
git add handlers/contacts.ts index.ts
git commit -m "refactor: extract contacts handler to handlers/contacts.ts"
```

---

## Task 3: Extract `notes` handler

**Files:**
- Create: `handlers/notes.ts`
- Modify: `index.ts` — replace `case "notes": { … }` and remove `isNotesArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleNotes(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Find the source lines**

Run: `grep -n 'case "notes"\|function isNotesArgs' index.ts`
Note the line ranges.

- [ ] **Step 2: Create `handlers/notes.ts`**

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isNotesArgs(args: unknown): args is {
	operation: "search" | "list" | "create";
	searchText?: string;
	title?: string;
	body?: string;
	folderName?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const { operation } = args as { operation?: unknown };
	if (typeof operation !== "string") return false;
	if (!["search", "list", "create"].includes(operation)) return false;
	return true;
}

export default async function handleNotes(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isNotesArgs(args)) {
		throw new Error("Invalid arguments for notes tool");
	}

	try {
		const notesModule = await loadModule("notes");
		const { operation } = args;

		switch (operation) {
			case "search": {
				if (!args.searchText) {
					throw new Error("Search text is required for search operation");
				}
				const foundNotes = await notesModule.findNote(args.searchText);
				return textResponse(
					foundNotes.length
						? foundNotes
								.map((note) => `${note.name}:\n${note.content}`)
								.join("\n\n")
						: `No notes found for "${args.searchText}"`,
				);
			}
			case "list": {
				const allNotes = await notesModule.getAllNotes();
				return textResponse(
					allNotes.length
						? allNotes
								.map((note) => `${note.name}:\n${note.content}`)
								.join("\n\n")
						: "No notes exist.",
				);
			}
			case "create": {
				if (!args.title || !args.body) {
					throw new Error("Title and body are required for create operation");
				}
				const result = await notesModule.createNote(
					args.title,
					args.body,
					args.folderName,
				);
				return textResponse(
					result.success
						? `Created note "${args.title}" in folder "${result.folderName}"${result.usedDefaultFolder ? " (created new folder)" : ""}.`
						: `Failed to create note: ${result.message}`,
					!result.success,
				);
			}
			default:
				throw new Error(`Unknown operation: ${operation}`);
		}
	} catch (error) {
		return accessAwareError("Error accessing notes", error);
	}
}
```

> ⚠️ Verify `isNotesArgs` in current `index.ts` to confirm the union exactly matches (`"search" | "list" | "create"`). The schema in `tools.ts:30-46` is the source of truth — diff before pasting.

- [ ] **Step 3: Replace `case "notes": { … }` in `index.ts`**

```ts
case "notes": {
	const { default: handleNotes } = await import("./handlers/notes");
	return await handleNotes(args, loadModule);
}
```

- [ ] **Step 4: Delete `isNotesArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:notes`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/notes.ts index.ts
git commit -m "refactor: extract notes handler to handlers/notes.ts"
```

---

## Task 4: Extract `messages` handler

**Files:**
- Create: `handlers/messages.ts`
- Modify: `index.ts` — replace `case "messages":` and remove `isMessagesArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleMessages(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Find source lines and the existing `isMessagesArgs` definition**

Run: `grep -n 'case "messages"\|function isMessagesArgs' index.ts`

- [ ] **Step 2: Create `handlers/messages.ts`**

Copy `isMessagesArgs` verbatim from `index.ts` (it's the one with the `switch (operation)` for "send"/"read"/"schedule"/"unread" — see `index.ts:1380-1425`). Then translate the case body (`index.ts:369-507`) using `textResponse()`/`accessAwareError()`:

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isMessagesArgs(args: unknown): args is {
	operation: "send" | "read" | "schedule" | "unread";
	phoneNumber?: string;
	message?: string;
	limit?: number;
	scheduledTime?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const { operation, phoneNumber, message, limit, scheduledTime } =
		args as any;
	if (!operation || !["send", "read", "schedule", "unread"].includes(operation))
		return false;
	switch (operation) {
		case "send":
		case "schedule":
			if (!phoneNumber || !message) return false;
			if (operation === "schedule" && !scheduledTime) return false;
			break;
		case "read":
			if (!phoneNumber) return false;
			break;
		case "unread":
			break;
	}
	if (phoneNumber && typeof phoneNumber !== "string") return false;
	if (message && typeof message !== "string") return false;
	if (limit && typeof limit !== "number") return false;
	if (scheduledTime && typeof scheduledTime !== "string") return false;
	return true;
}

export default async function handleMessages(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isMessagesArgs(args)) {
		throw new Error("Invalid arguments for messages tool");
	}

	try {
		const messageModule = await loadModule("message");

		switch (args.operation) {
			case "send": {
				if (!args.phoneNumber || !args.message) {
					throw new Error(
						"Phone number and message are required for send operation",
					);
				}
				await messageModule.sendMessage(args.phoneNumber, args.message);
				return textResponse(`Message sent to ${args.phoneNumber}`);
			}
			case "read": {
				if (!args.phoneNumber) {
					throw new Error("Phone number is required for read operation");
				}
				const messages = await messageModule.readMessages(
					args.phoneNumber,
					args.limit,
				);
				return textResponse(
					messages.length > 0
						? messages
								.map(
									(msg) =>
										`[${new Date(msg.date).toLocaleString()}] ${msg.is_from_me ? "Me" : msg.sender}: ${msg.content}`,
								)
								.join("\n")
						: "No messages found",
				);
			}
			case "schedule": {
				if (!args.phoneNumber || !args.message || !args.scheduledTime) {
					throw new Error(
						"Phone number, message, and scheduled time are required for schedule operation",
					);
				}
				const scheduledMsg = await messageModule.scheduleMessage(
					args.phoneNumber,
					args.message,
					new Date(args.scheduledTime),
				);
				return textResponse(
					`Message scheduled to be sent to ${args.phoneNumber} at ${scheduledMsg.scheduledTime}`,
				);
			}
			case "unread": {
				const messages = await messageModule.getUnreadMessages(args.limit);
				const contactsModule = await loadModule("contacts");
				const messagesWithNames = await Promise.all(
					messages.map(async (msg) => {
						if (!msg.is_from_me) {
							const contactName = await contactsModule.findContactByPhone(
								msg.sender,
							);
							return {
								...msg,
								displayName: contactName || msg.sender,
							};
						}
						return { ...msg, displayName: "Me" };
					}),
				);
				return textResponse(
					messagesWithNames.length > 0
						? `Found ${messagesWithNames.length} unread message(s):\n` +
								messagesWithNames
									.map(
										(msg) =>
											`[${new Date(msg.date).toLocaleString()}] From ${msg.displayName}:\n${msg.content}`,
									)
									.join("\n\n")
						: "No unread messages found",
				);
			}
			default:
				throw new Error(`Unknown operation: ${args.operation}`);
		}
	} catch (error) {
		return accessAwareError("Error with messages operation", error);
	}
}
```

- [ ] **Step 3: Replace case body in `index.ts`**

```ts
case "messages": {
	const { default: handleMessages } = await import("./handlers/messages");
	return await handleMessages(args, loadModule);
}
```

- [ ] **Step 4: Delete `isMessagesArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:messages`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/messages.ts index.ts
git commit -m "refactor: extract messages handler to handlers/messages.ts"
```

---

## Task 5: Extract `mail` handler

**Files:**
- Create: `handlers/mail.ts`
- Modify: `index.ts` — replace `case "mail":` and remove `isMailArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleMail(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

⚠️ **Heads up:** the mail case is the longest in `index.ts` (covers `unread`/`search`/`send`/`mailboxes`/`accounts`/`latest` and includes inline AppleScript for account-scoped unread). Copy the case body **verbatim**; do NOT refactor the inline AppleScript in this task.

- [ ] **Step 1: Locate source**

Run: `grep -n 'case "mail"\|function isMailArgs' index.ts`
Note the line ranges.

- [ ] **Step 2: Create `handlers/mail.ts`**

Translation rules:
- Replace each `return { content: [{type:"text", text: X}], isError: false };` with `return textResponse(X);`
- Replace `return { content: [{type:"text", text: X}], isError: true };` with `return textResponse(X, true);`
- Replace the outer catch's `return { content: [{type:"text", text: errorMessage.includes("access") ? errorMessage : \`Error with mail operation: ${errorMessage}\`}], isError: true };` with `return accessAwareError("Error with mail operation", error);`
- Keep the inline AppleScript string **byte-identical** including the `${args.account.replace(/"/g, '\\"')}` substitutions.
- Copy `isMailArgs` from `index.ts:1427-1495` verbatim.

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isMailArgs(args: unknown): args is {
	operation: "unread" | "search" | "send" | "mailboxes" | "accounts" | "latest";
	account?: string;
	mailbox?: string;
	limit?: number;
	searchTerm?: string;
	to?: string;
	subject?: string;
	body?: string;
	cc?: string;
	bcc?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const {
		operation,
		account,
		mailbox,
		limit,
		searchTerm,
		to,
		subject,
		body,
		cc,
		bcc,
	} = args as any;
	if (
		!operation ||
		!["unread", "search", "send", "mailboxes", "accounts", "latest"].includes(
			operation,
		)
	) {
		return false;
	}
	switch (operation) {
		case "search":
			if (!searchTerm || typeof searchTerm !== "string") return false;
			break;
		case "send":
			if (
				!to ||
				typeof to !== "string" ||
				!subject ||
				typeof subject !== "string" ||
				!body ||
				typeof body !== "string"
			)
				return false;
			break;
		case "unread":
		case "mailboxes":
		case "accounts":
		case "latest":
			break;
	}
	if (account && typeof account !== "string") return false;
	if (mailbox && typeof mailbox !== "string") return false;
	if (limit && typeof limit !== "number") return false;
	if (cc && typeof cc !== "string") return false;
	if (bcc && typeof bcc !== "string") return false;
	return true;
}

export default async function handleMail(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isMailArgs(args)) {
		throw new Error("Invalid arguments for mail tool");
	}

	try {
		const mailModule = await loadModule("mail");
		// COPY the entire mail switch body from index.ts here, replacing each
		// response literal with textResponse(...) per the rules above.
		// Reference: index.ts:509-<end of mail case>.
		throw new Error("PASTE BODY HERE");
	} catch (error) {
		return accessAwareError("Error with mail operation", error);
	}
}
```

> ⚠️ The skeleton above intentionally throws so a missed paste fails fast. Replace the `throw new Error("PASTE BODY HERE")` with the translated switch before running tests.

- [ ] **Step 3: Replace case body in `index.ts`**

```ts
case "mail": {
	const { default: handleMail } = await import("./handlers/mail");
	return await handleMail(args, loadModule);
}
```

- [ ] **Step 4: Delete `isMailArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:mail`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/mail.ts index.ts
git commit -m "refactor: extract mail handler to handlers/mail.ts"
```

---

## Task 6: Extract `reminders` handler

**Files:**
- Create: `handlers/reminders.ts`
- Modify: `index.ts` — replace `case "reminders":` and remove `isRemindersArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleReminders(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Locate source**

Run: `grep -n 'case "reminders"\|function isRemindersArgs' index.ts`

- [ ] **Step 2: Create `handlers/reminders.ts`**

Use this skeleton, then paste the translated case body from `index.ts`. `isRemindersArgs` lives at `index.ts:1497-1546`.

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isRemindersArgs(args: unknown): args is {
	operation: "list" | "search" | "open" | "create" | "listById";
	searchText?: string;
	name?: string;
	listName?: string;
	listId?: string;
	props?: string[];
	notes?: string;
	dueDate?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const { operation } = args as any;
	if (typeof operation !== "string") return false;
	if (!["list", "search", "open", "create", "listById"].includes(operation))
		return false;
	if (
		(operation === "search" || operation === "open") &&
		(typeof (args as any).searchText !== "string" ||
			(args as any).searchText === "")
	)
		return false;
	if (
		operation === "create" &&
		(typeof (args as any).name !== "string" || (args as any).name === "")
	)
		return false;
	if (
		operation === "listById" &&
		(typeof (args as any).listId !== "string" || (args as any).listId === "")
	)
		return false;
	return true;
}

export default async function handleReminders(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isRemindersArgs(args)) {
		throw new Error("Invalid arguments for reminders tool");
	}

	try {
		const remindersModule = await loadModule("reminders");
		// PASTE the reminders switch body from index.ts here, translating each
		// response literal to textResponse(...) per the same rules as Task 5.
		throw new Error("PASTE BODY HERE");
	} catch (error) {
		return accessAwareError("Error with reminders operation", error);
	}
}
```

- [ ] **Step 3: Replace `case "reminders":` in `index.ts`**

```ts
case "reminders": {
	const { default: handleReminders } = await import("./handlers/reminders");
	return await handleReminders(args, loadModule);
}
```

- [ ] **Step 4: Delete `isRemindersArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:reminders`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/reminders.ts index.ts
git commit -m "refactor: extract reminders handler to handlers/reminders.ts"
```

---

## Task 7: Extract `calendar` handler

**Files:**
- Create: `handlers/calendar.ts`
- Modify: `index.ts` — replace `case "calendar":` and remove `isCalendarArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleCalendar(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Locate source**

Run: `grep -n 'case "calendar"\|function isCalendarArgs' index.ts`

- [ ] **Step 2: Create `handlers/calendar.ts`**

`isCalendarArgs` lives at `index.ts:1549-1609`. Copy verbatim. Then paste the case body.

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isCalendarArgs(args: unknown): args is {
	operation: "search" | "open" | "list" | "create";
	searchText?: string;
	eventId?: string;
	limit?: number;
	fromDate?: string;
	toDate?: string;
	title?: string;
	startDate?: string;
	endDate?: string;
	location?: string;
	notes?: string;
	isAllDay?: boolean;
	calendarName?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const { operation } = args as { operation?: unknown };
	if (typeof operation !== "string") return false;
	if (!["search", "open", "list", "create"].includes(operation)) return false;
	if (operation === "search") {
		const { searchText } = args as { searchText?: unknown };
		if (typeof searchText !== "string") return false;
	}
	if (operation === "open") {
		const { eventId } = args as { eventId?: unknown };
		if (typeof eventId !== "string") return false;
	}
	if (operation === "create") {
		const { title, startDate, endDate } = args as {
			title?: unknown;
			startDate?: unknown;
			endDate?: unknown;
		};
		if (
			typeof title !== "string" ||
			typeof startDate !== "string" ||
			typeof endDate !== "string"
		)
			return false;
	}
	return true;
}

export default async function handleCalendar(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isCalendarArgs(args)) {
		throw new Error("Invalid arguments for calendar tool");
	}

	try {
		const calendarModule = await loadModule("calendar");
		// PASTE the calendar switch body from index.ts here, applying the same
		// textResponse(...) translation rules as Task 5.
		throw new Error("PASTE BODY HERE");
	} catch (error) {
		return accessAwareError("Error with calendar operation", error);
	}
}
```

- [ ] **Step 3: Replace `case "calendar":` in `index.ts`**

```ts
case "calendar": {
	const { default: handleCalendar } = await import("./handlers/calendar");
	return await handleCalendar(args, loadModule);
}
```

- [ ] **Step 4: Delete `isCalendarArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:calendar`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/calendar.ts index.ts
git commit -m "refactor: extract calendar handler to handlers/calendar.ts"
```

---

## Task 8: Extract `maps` handler

**Files:**
- Create: `handlers/maps.ts`
- Modify: `index.ts` — replace `case "maps":` and remove `isMapsArgs`

**Interfaces:**
- Consumes: `LoadModule`, `textResponse`, `accessAwareError`
- Produces: `export default async function handleMaps(args: unknown, loadModule: LoadModule): Promise<ToolResponse>`

- [ ] **Step 1: Locate source**

Run: `grep -n 'case "maps"\|function isMapsArgs' index.ts`

- [ ] **Step 2: Create `handlers/maps.ts`**

`isMapsArgs` lives at `index.ts:1611-1720`. Copy verbatim.

```ts
import {
	type LoadModule,
	type ToolResponse,
	accessAwareError,
	textResponse,
} from "./_shared";

function isMapsArgs(args: unknown): args is {
	operation:
		| "search"
		| "save"
		| "directions"
		| "pin"
		| "listGuides"
		| "addToGuide"
		| "createGuide";
	query?: string;
	limit?: number;
	name?: string;
	address?: string;
	fromAddress?: string;
	toAddress?: string;
	transportType?: string;
	guideName?: string;
} {
	if (typeof args !== "object" || args === null) return false;
	const { operation } = args as { operation?: unknown };
	if (typeof operation !== "string") return false;
	if (
		![
			"search",
			"save",
			"directions",
			"pin",
			"listGuides",
			"addToGuide",
			"createGuide",
		].includes(operation)
	)
		return false;
	if (operation === "search") {
		const { query } = args as { query?: unknown };
		if (typeof query !== "string" || query === "") return false;
	}
	if (operation === "save" || operation === "pin") {
		const { name, address } = args as { name?: unknown; address?: unknown };
		if (
			typeof name !== "string" ||
			name === "" ||
			typeof address !== "string" ||
			address === ""
		)
			return false;
	}
	if (operation === "directions") {
		const { fromAddress, toAddress } = args as {
			fromAddress?: unknown;
			toAddress?: unknown;
		};
		if (
			typeof fromAddress !== "string" ||
			fromAddress === "" ||
			typeof toAddress !== "string" ||
			toAddress === ""
		)
			return false;
		const { transportType } = args as { transportType?: unknown };
		if (
			transportType !== undefined &&
			(typeof transportType !== "string" ||
				!["driving", "walking", "transit"].includes(transportType))
		)
			return false;
	}
	if (operation === "createGuide") {
		const { guideName } = args as { guideName?: unknown };
		if (typeof guideName !== "string" || guideName === "") return false;
	}
	if (operation === "addToGuide") {
		const { address, guideName } = args as {
			address?: unknown;
			guideName?: unknown;
		};
		if (
			typeof address !== "string" ||
			address === "" ||
			typeof guideName !== "string" ||
			guideName === ""
		)
			return false;
	}
	return true;
}

export default async function handleMaps(
	args: unknown,
	loadModule: LoadModule,
): Promise<ToolResponse> {
	if (!isMapsArgs(args)) {
		throw new Error("Invalid arguments for maps tool");
	}

	try {
		const mapsModule = await loadModule("maps");
		// PASTE the maps switch body from index.ts here, applying textResponse(...)
		// translation rules. Same as Task 5.
		throw new Error("PASTE BODY HERE");
	} catch (error) {
		return accessAwareError("Error with maps operation", error);
	}
}
```

- [ ] **Step 3: Replace `case "maps":` in `index.ts`**

```ts
case "maps": {
	const { default: handleMaps } = await import("./handlers/maps");
	return await handleMaps(args, loadModule);
}
```

- [ ] **Step 4: Delete `isMapsArgs` from `index.ts`**

- [ ] **Step 5: Test**

Run: `bun run test:maps`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add handlers/maps.ts index.ts
git commit -m "refactor: extract maps handler to handlers/maps.ts"
```

---

## Task 9: Swap dynamic imports for static imports + a dispatch map

**Files:**
- Modify: `index.ts` — replace the `switch (name)` block with a lookup table

**Interfaces:**
- Consumes: all 7 `handlers/*.ts` defaults
- Produces: nothing new

- [ ] **Step 1: Add static imports near the top of `index.ts` (below the SDK imports)**

```ts
import handleContacts from "./handlers/contacts";
import handleNotes from "./handlers/notes";
import handleMessages from "./handlers/messages";
import handleMail from "./handlers/mail";
import handleReminders from "./handlers/reminders";
import handleCalendar from "./handlers/calendar";
import handleMaps from "./handlers/maps";
import type { LoadModule, ToolResponse } from "./handlers/_shared";
```

- [ ] **Step 2: Replace the `switch (name)` block inside `setRequestHandler(CallToolRequestSchema, …)` with a dispatch map**

Find the existing `switch (name) { case "contacts": … case "maps": … default: throw … }`. Replace its body with:

```ts
const handlers: Record<
	string,
	(args: unknown, loadModule: LoadModule) => Promise<ToolResponse>
> = {
	contacts: handleContacts,
	notes: handleNotes,
	messages: handleMessages,
	mail: handleMail,
	reminders: handleReminders,
	calendar: handleCalendar,
	maps: handleMaps,
};

const handler = handlers[name];
if (!handler) {
	return {
		content: [{ type: "text", text: `Unknown tool: ${name}` }],
		isError: true,
	};
}
return await handler(args, loadModule);
```

The outer `try { … } catch (error) { return { … isError: true } }` already in `setRequestHandler` STAYS — handlers may still throw on guard failure.

- [ ] **Step 3: Verify line count**

Run: `wc -l index.ts`
Expected: ≤ 220 lines (currently 1720; eager-load logic + handler imports + dispatch should fit easily).

- [ ] **Step 4: Run all integration tests**

Run: `bun run test`
Expected: same results as the pre-refactor baseline.

- [ ] **Step 5: Manual smoke**

Run: `bun run dev`
Expected: starts, prints `Initializing server in standard mode...`, no errors. Ctrl-C.

- [ ] **Step 6: Commit**

```bash
git add index.ts
git commit -m "refactor: replace switch-dispatch in index.ts with handler map"
```

---

## Task 10: Delete `utils/web-search.ts` and remove orphan references

**Files:**
- Delete: `utils/web-search.ts`
- Modify: `package.json` — remove `"test:web-search"` line
- Modify: `test-runner.ts` — remove `"web-search":` entry from `testCommands`

**Interfaces:**
- Consumes: nothing
- Produces: nothing

Rationale: `utils/web-search.ts` is not imported by `index.ts`, `tools.ts`, or `manifest.json`. The two test-runner references point to `tests/integration/web-search.test.ts`, which **does not exist**. The 287-line Safari-UI-scraping implementation is dead code.

- [ ] **Step 1: Confirm zero runtime references**

Run: `grep -rn "web-search\|webSearch\|performSearch" --include="*.ts" --include="*.json" .`
Expected: matches ONLY in `utils/web-search.ts`, `package.json`, `test-runner.ts`. No matches in `index.ts`, `tools.ts`, `manifest.json`, `handlers/*`, or anywhere in `tests/`.

If there are unexpected matches: stop and investigate before deleting.

- [ ] **Step 2: Delete the file**

```bash
git rm utils/web-search.ts
```

- [ ] **Step 3: Edit `package.json`**

Remove this line (currently around line 40):

```json
		"test:web-search": "bun test tests/integration/web-search.test.ts --preload ./tests/setup.ts",
```

Make sure the preceding line still ends with a comma if needed (JSON) and the following line is well-formed.

- [ ] **Step 4: Edit `test-runner.ts`**

Remove this line (currently line 13):

```ts
  "web-search": "bun test tests/integration/web-search.test.ts --preload ./tests/setup.ts",
```

- [ ] **Step 5: Verify nothing breaks**

Run: `bun run test:contacts`
Expected: PASS (web-search wasn't used anywhere — sanity check).

Run: `bun run dev`
Expected: starts successfully. Ctrl-C.

- [ ] **Step 6: Commit**

```bash
git add utils/web-search.ts package.json test-runner.ts
git commit -m "chore: remove unused web-search code and orphan test-runner entries"
```

---

## Task 11: Final verification

**Files:** none modified

- [ ] **Step 1: Full test sweep**

Run: `bun run test`
Expected: same pass/fail signature as baseline captured at the start of Task 1. No regressions.

- [ ] **Step 2: Line-count audit**

Run: `wc -l index.ts handlers/*.ts utils/*.ts`
Expected:
- `index.ts` ~200 lines (down from 1720)
- `handlers/contacts.ts` ~60
- `handlers/notes.ts` ~80
- `handlers/messages.ts` ~140
- `handlers/mail.ts` ~250 (largest — has inline AppleScript)
- `handlers/reminders.ts` ~120
- `handlers/calendar.ts` ~120
- `handlers/maps.ts` ~150
- `utils/web-search.ts` does not exist

- [ ] **Step 3: Build the bundle**

Run: `bun run build`
Expected: `dist/index.js` created. No errors.

- [ ] **Step 4: Run the built bundle**

Run: `node dist/index.js`
Expected: prints `Starting apple-mcp server...` and either eager-mode success or safe-mode fallback. Ctrl-C.

- [ ] **Step 5: Verify no orphan symbols left in `index.ts`**

Run: `grep -n "function is\(Contacts\|Notes\|Messages\|Mail\|Reminders\|Calendar\|Maps\)Args" index.ts`
Expected: zero matches.

- [ ] **Step 6: Verify dispatch covers all tools declared in `tools.ts`**

Run: `grep -o 'name: "[a-z]*"' tools.ts | sort -u`
Expected output:

```
name: "calendar"
name: "contacts"
name: "mail"
name: "maps"
name: "messages"
name: "notes"
name: "reminders"
```

Run: `grep -E 'contacts|notes|messages|mail|reminders|calendar|maps' index.ts | grep -E ":\s*handle"`
Expected: 7 lines matching the dispatch map entries.

- [ ] **Step 7: Commit any final touch-ups (if needed)**

If verification turned up nothing, no commit needed. If it did, fix and commit:

```bash
git add <files>
git commit -m "chore: post-refactor cleanup"
```

---

## Self-Review Notes

- **Spec coverage:** 3 user goals → Tasks 1-9 (extract handlers + shared helpers), Task 10 (delete web-search), Task 11 (verify). ✅
- **Placeholders:** Tasks 5/6/7/8 each have an intentional `throw new Error("PASTE BODY HERE")` in their skeletons. This is **not** a plan placeholder — it's a runtime fail-fast guard with an explicit instruction (the surrounding text says exactly what to paste from `index.ts` and how to translate response literals). The Step right after each "Create" step requires Test to pass, which forces the paste to happen.
- **Type consistency:** `LoadModule`, `ToolResponse`, `ModuleMap` defined in Task 1, used identically in Tasks 2-9. `textResponse(text, isError?)` and `accessAwareError(prefix, err)` signatures consistent across all tasks.
- **Order rationale:** Task 1 (shared) before any handler; Tasks 2-8 in order of complexity (contacts simplest → maps most complex by arg variety); Task 9 swaps dynamic→static imports after all handlers exist; Task 10 (web-search delete) is independent and last among code changes; Task 11 verifies.

---

## Out of Scope (Explicitly NOT in this plan)

These were considered and deferred:
- Refactoring the eager/lazy `attemptEagerLoading` logic
- Replacing hand-written type guards with `zod` schemas
- Fixing reminders' fake `searchReminders`/`getAllReminders` implementations
- Adding unit tests for handlers (only integration tests gate)
- AppleScript injection-escape audit
- Adding the missing `tests/integration/web-search.test.ts` (Task 10 just removes the orphan reference)

Pick these up in a follow-up plan once this lands.
