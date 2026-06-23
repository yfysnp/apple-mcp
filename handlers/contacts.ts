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
