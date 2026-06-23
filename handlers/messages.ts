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

	const { operation, phoneNumber, message, limit, scheduledTime } = args as any;

	if (
		!operation ||
		!["send", "read", "schedule", "unread"].includes(operation)
	) {
		return false;
	}

	// Validate required fields based on operation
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
			// No additional required fields
			break;
	}

	// Validate field types if present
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

				// Look up contact names for all messages
				const contactsModule = await loadModule("contacts");
				const messagesWithNames = await Promise.all(
					messages.map(async (msg) => {
						// Only look up names for messages not from me
						if (!msg.is_from_me) {
							const contactName =
								await contactsModule.findContactByPhone(msg.sender);
							return {
								...msg,
								displayName: contactName || msg.sender, // Use contact name if found, otherwise use phone/email
							};
						}
						return {
							...msg,
							displayName: "Me",
						};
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
