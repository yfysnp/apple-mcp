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
	if (typeof args !== "object" || args === null) {
		return false;
	}

	const { operation } = args as { operation?: unknown };
	if (typeof operation !== "string") {
		return false;
	}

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
	) {
		return false;
	}

	// Check that required parameters are present for each operation
	if (operation === "search") {
		const { query } = args as { query?: unknown };
		if (typeof query !== "string" || query === "") {
			return false;
		}
	}

	if (operation === "save" || operation === "pin") {
		const { name, address } = args as { name?: unknown; address?: unknown };
		if (
			typeof name !== "string" ||
			name === "" ||
			typeof address !== "string" ||
			address === ""
		) {
			return false;
		}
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
		) {
			return false;
		}

		// Check transportType if provided
		const { transportType } = args as { transportType?: unknown };
		if (
			transportType !== undefined &&
			(typeof transportType !== "string" ||
				!["driving", "walking", "transit"].includes(transportType))
		) {
			return false;
		}
	}

	if (operation === "createGuide") {
		const { guideName } = args as { guideName?: unknown };
		if (typeof guideName !== "string" || guideName === "") {
			return false;
		}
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
		) {
			return false;
		}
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
		const { operation } = args;

		switch (operation) {
			case "search": {
				const { query, limit } = args;
				if (!query) {
					throw new Error(
						"Search query is required for search operation",
					);
				}

				const result = await mapsModule.searchLocations(query, limit);

				return textResponse(
					result.success
						? `${result.message}\n\n${result.locations
								.map(
									(location) =>
										`Name: ${location.name}\n` +
										`Address: ${location.address}\n` +
										`${location.latitude && location.longitude ? `Coordinates: ${location.latitude}, ${location.longitude}\n` : ""}`,
								)
								.join("\n\n")}`
						: `${result.message}`,
					!result.success,
				);
			}

			case "save": {
				const { name, address } = args;
				if (!name || !address) {
					throw new Error(
						"Name and address are required for save operation",
					);
				}

				const result = await mapsModule.saveLocation(name, address);

				return textResponse(result.message, !result.success);
			}

			case "pin": {
				const { name, address } = args;
				if (!name || !address) {
					throw new Error(
						"Name and address are required for pin operation",
					);
				}

				const result = await mapsModule.dropPin(name, address);

				return textResponse(result.message, !result.success);
			}

			case "directions": {
				const { fromAddress, toAddress, transportType } = args;
				if (!fromAddress || !toAddress) {
					throw new Error(
						"From and to addresses are required for directions operation",
					);
				}

				const result = await mapsModule.getDirections(
					fromAddress,
					toAddress,
					transportType as "driving" | "walking" | "transit",
				);

				return textResponse(result.message, !result.success);
			}

			case "listGuides": {
				const result = await mapsModule.listGuides();

				return textResponse(result.message, !result.success);
			}

			case "addToGuide": {
				const { address, guideName } = args;
				if (!address || !guideName) {
					throw new Error(
						"Address and guideName are required for addToGuide operation",
					);
				}

				const result = await mapsModule.addToGuide(address, guideName);

				return textResponse(result.message, !result.success);
			}

			case "createGuide": {
				const { guideName } = args;
				if (!guideName) {
					throw new Error(
						"Guide name is required for createGuide operation",
					);
				}

				const result = await mapsModule.createGuide(guideName);

				return textResponse(result.message, !result.success);
			}

			default:
				throw new Error(`Unknown maps operation: ${operation}`);
		}
	} catch (error) {
		return accessAwareError("Error with maps operation", error);
	}
}
