import { Button, Tooltip } from "@fluentui/react-components";
import { AddRegular } from "@fluentui/react-icons";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import {
	emptyModernDraft,
	nextModernSequence,
	writableLocationsFor,
} from "@/services/modernCommandDraft";

/** Why a modern command can't be created here, or null when it can (#208). */
function useModernCreateBlocker(): string | null {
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

/** "New modern command" in the location row (#208): a JavaScript command in the working solution. */
export function NewModernCommandButton() {
	const blocker = useModernCreateBlocker();
	const status = useModernCommandStore((s) => s.status);
	const entity = useSessionStore((s) => s.activeEntity);
	if (status === "idle" || !entity) return null;
	const open = () => {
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
	};
	return (
		<Tooltip
			content={blocker ?? "New modern command, with a JavaScript action"}
			relationship="description"
		>
			<Button
				appearance="subtle"
				size="small"
				icon={<AddRegular />}
				aria-label="New modern command"
				disabledFocusable={!!blocker}
				onClick={blocker ? undefined : open}
			>
				Modern command
			</Button>
		</Tooltip>
	);
}
