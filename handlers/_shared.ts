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
