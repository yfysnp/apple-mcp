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
