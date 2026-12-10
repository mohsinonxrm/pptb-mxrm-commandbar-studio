import { Button, Tooltip } from "@fluentui/react-components";
import { AddRegular } from "@fluentui/react-icons";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { openNewModernCommand, useModernCreateBlocker } from "@/hooks/useNewModernCommand";

/** "New modern command" in the location row (#208): a JavaScript command in the working solution. */
export function NewModernCommandButton() {
	const blocker = useModernCreateBlocker();
	const status = useModernCommandStore((s) => s.status);
	const entity = useSessionStore((s) => s.activeEntity);
	if (status === "idle" || !entity) return null;
	const open = openNewModernCommand;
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
