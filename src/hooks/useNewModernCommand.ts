import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import {
	emptyModernDraft,
	nextModernSequence,
	writableLocationsFor,
} from "@/services/modernCommandDraft";

/** Why a modern command can't be created here, or null when it can (#208). */
export function useModernCreateBlocker(): string | null {
	const status = useModernCommandStore((s) => s.status);
	const location = useSelectionStore((s) => s.location);
	const solution = useSessionStore((s) => s.activeSolution);
	if (status !== "loaded") return "Modern commands aren't loaded.";
	if (!solution) return "Choose a solution first.";
	if (solution.isManaged) return "Choose an unmanaged solution to add commands to.";
	if (writableLocationsFor(location).length === 0)
		return "Command Bar Studio adds modern commands to grids and forms only.";
	return null;
}

/** Opens the dialog for a new JavaScript modern command at the current location (#208). */
export function openNewModernCommand(): void {
	const store = useModernCommandStore.getState();
	const session = useSessionStore.getState();
	const locations = writableLocationsFor(useSelectionStore.getState().location);
	store.openDialog({
		kind: "create",
		locations,
		draft: emptyModernDraft({
			prefix: session.activeSolution?.publisherPrefix ?? session.publisherPrefix,
			location: locations[0],
			sequence: nextModernSequence(store.commands, locations[0]),
			appModuleId: store.appFilter === "all" ? null : store.appFilter,
		}),
	});
}
