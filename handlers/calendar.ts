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
	if (typeof args !== "object" || args === null) {
		return false;
	}

	const { operation } = args as { operation?: unknown };
	if (typeof operation !== "string") {
		return false;
	}

	if (!["search", "open", "list", "create"].includes(operation)) {
		return false;
	}

	// Check that required parameters are present for each operation
	if (operation === "search") {
		const { searchText } = args as { searchText?: unknown };
		if (typeof searchText !== "string") {
			return false;
		}
	}

	if (operation === "open") {
		const { eventId } = args as { eventId?: unknown };
		if (typeof eventId !== "string") {
			return false;
		}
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
		) {
			return false;
		}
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
		const { operation } = args;

		switch (operation) {
			case "search": {
				const { searchText, limit, fromDate, toDate } = args;
				const events = await calendarModule.searchEvents(
					searchText!,
					limit,
					fromDate,
					toDate,
				);

				return textResponse(
					events.length > 0
						? `Found ${events.length} events matching "${searchText}":\n\n${events
								.map(
									(event) =>
										`${event.title} (${new Date(event.startDate!).toLocaleString()} - ${new Date(event.endDate!).toLocaleString()})\n` +
										`Location: ${event.location || "Not specified"}\n` +
										`Calendar: ${event.calendarName}\n` +
										`ID: ${event.id}\n` +
										`${event.notes ? `Notes: ${event.notes}\n` : ""}`,
								)
								.join("\n\n")}`
						: `No events found matching "${searchText}".`,
				);
			}

			case "open": {
				const { eventId } = args;
				const result = await calendarModule.openEvent(eventId!);

				return textResponse(
					result.success
						? result.message
						: `Error opening event: ${result.message}`,
					!result.success,
				);
			}

			case "list": {
				const { limit, fromDate, toDate } = args;
				const events = await calendarModule.getEvents(
					limit,
					fromDate,
					toDate,
				);

				const startDateText = fromDate
					? new Date(fromDate).toLocaleDateString()
					: "today";
				const endDateText = toDate
					? new Date(toDate).toLocaleDateString()
					: "next 7 days";

				return textResponse(
					events.length > 0
						? `Found ${events.length} events from ${startDateText} to ${endDateText}:\n\n${events
								.map(
									(event) =>
										`${event.title} (${new Date(event.startDate!).toLocaleString()} - ${new Date(event.endDate!).toLocaleString()})\n` +
										`Location: ${event.location || "Not specified"}\n` +
										`Calendar: ${event.calendarName}\n` +
										`ID: ${event.id}`,
								)
								.join("\n\n")}`
						: `No events found from ${startDateText} to ${endDateText}.`,
				);
			}

			case "create": {
				const {
					title,
					startDate,
					endDate,
					location,
					notes,
					isAllDay,
					calendarName,
				} = args;
				const result = await calendarModule.createEvent(
					title!,
					startDate!,
					endDate!,
					location,
					notes,
					isAllDay,
					calendarName,
				);
				return textResponse(
					result.success
						? `${result.message} Event scheduled from ${new Date(startDate!).toLocaleString()} to ${new Date(endDate!).toLocaleString()}${result.eventId ? `\nEvent ID: ${result.eventId}` : ""}`
						: `Error creating event: ${result.message}`,
					!result.success,
				);
			}

			default:
				throw new Error(`Unknown calendar operation: ${operation}`);
		}
	} catch (error) {
		return accessAwareError("Error with calendar operation", error);
	}
}
