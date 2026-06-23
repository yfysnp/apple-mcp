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
	if (typeof args !== "object" || args === null) {
		return false;
	}

	const { operation } = args as any;
	if (typeof operation !== "string") {
		return false;
	}

	if (!["list", "search", "open", "create", "listById"].includes(operation)) {
		return false;
	}

	// For search and open operations, searchText is required
	if (
		(operation === "search" || operation === "open") &&
		(typeof (args as any).searchText !== "string" ||
			(args as any).searchText === "")
	) {
		return false;
	}

	// For create operation, name is required
	if (
		operation === "create" &&
		(typeof (args as any).name !== "string" || (args as any).name === "")
	) {
		return false;
	}

	// For listById operation, listId is required
	if (
		operation === "listById" &&
		(typeof (args as any).listId !== "string" || (args as any).listId === "")
	) {
		return false;
	}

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

		const { operation } = args;

		if (operation === "list") {
			// List all reminders
			const lists = await remindersModule.getAllLists();
			const allReminders = await remindersModule.getAllReminders();
			return textResponse(
				`Found ${lists.length} lists and ${allReminders.length} reminders.`,
			);
		} else if (operation === "search") {
			// Search for reminders
			const { searchText } = args;
			const results = await remindersModule.searchReminders(
				searchText!,
			);
			return textResponse(
				results.length > 0
					? `Found ${results.length} reminders matching "${searchText}".`
					: `No reminders found matching "${searchText}".`,
			);
		} else if (operation === "open") {
			// Open a reminder
			const { searchText } = args;
			const result = await remindersModule.openReminder(searchText!);
			return textResponse(
				result.success
					? `Opened Reminders app. Found reminder: ${result.reminder?.name}`
					: result.message,
				!result.success,
			);
		} else if (operation === "create") {
			// Create a reminder
			const { name, listName, notes, dueDate } = args;
			const result = await remindersModule.createReminder(
				name!,
				listName,
				notes,
				dueDate,
			);
			return textResponse(
				`Created reminder "${result.name}" ${listName ? `in list "${listName}"` : ""}.`,
			);
		} else if (operation === "listById") {
			// Get reminders from a specific list by ID
			const { listId, props } = args;
			const results = await remindersModule.getRemindersFromListById(
				listId!,
				props,
			);
			return textResponse(
				results.length > 0
					? `Found ${results.length} reminders in list with ID "${listId}".`
					: `No reminders found in list with ID "${listId}".`,
			);
		}

		return textResponse("Unknown operation", true);
	} catch (error) {
		console.error("Error in reminders tool:", error);
		return accessAwareError("Error with reminders operation", error);
	}
}
