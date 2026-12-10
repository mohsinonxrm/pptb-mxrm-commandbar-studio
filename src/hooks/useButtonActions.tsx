import { useState } from "react";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { HideOobWarningModal } from "@/components/modals/HideOobWarningModal";
import { useDisplayText } from "@/hooks/useDisplayText";
import { useRibbonStore } from "@/store/ribbonStore";
import type { RibbonButton, RibbonLocation } from "@/types/ribbon";

/** A button, where it is: its tab and group. */
export interface ButtonRef {
	tabId: string;
	groupId: string;
	button: RibbonButton;
}

/**
 * Hide, show and delete a button as its menu does (#182), for any surface that offers them (the
 * command designer's toolbar too, #303): Microsoft's buttons hide through the warning that offers
 * display rules instead, and Delete asks first. Render `dialogs`.
 */
export function useButtonActions(location: RibbonLocation) {
	const captionOf = useDisplayText();
	const locLabels = useRibbonStore((s) => s.locLabels);
	const setButtonProp = useRibbonStore((s) => s.setButtonProp);
	const deleteButton = useRibbonStore((s) => s.deleteButton);
	const hideOobButton = useRibbonStore((s) => s.hideOobButton);
	const [hiding, setHiding] = useState<ButtonRef | null>(null);
	const [deleting, setDeleting] = useState<ButtonRef | null>(null);
	const textOf = (b: RibbonButton) =>
		captionOf(b.label, locLabels, undefined, b.source?.labelToken);
	const dialogs = (
		<>
			{deleting && (
				<ConfirmDialog
					open
					title="Delete button"
					confirmLabel="Delete button"
					destructive
					onConfirm={() => {
						deleteButton(
							location,
							deleting.tabId,
							deleting.groupId,
							deleting.button.id,
						);
						setDeleting(null);
					}}
					onCancel={() => setDeleting(null)}
				>
					Delete &ldquo;{textOf(deleting.button)}&rdquo;? You can undo this until you
					publish.
				</ConfirmDialog>
			)}
			{hiding && (
				<HideOobWarningModal
					open
					buttonLabel={textOf(hiding.button)}
					buttonId={hiding.button.id}
					commandId={hiding.button.commandId}
					onConfirmHide={() => {
						hideOobButton(location, hiding.tabId, hiding.groupId, hiding.button.id);
						setHiding(null);
					}}
					onConfirmDisplayRule={() => {
						// Reversible hide: display rules on the button's command (not the hidden
						// flag, which publishes a HideCustomAction).
						useRibbonStore.getState().hideWithDisplayRules(hiding.button.commandId);
						setHiding(null);
					}}
					onCancel={() => setHiding(null)}
				/>
			)}
		</>
	);
	return {
		show: (t: ButtonRef) =>
			setButtonProp(location, t.tabId, t.groupId, t.button.id, { hidden: false }),
		hide: (t: ButtonRef) =>
			t.button.oob
				? setHiding(t)
				: setButtonProp(location, t.tabId, t.groupId, t.button.id, { hidden: true }),
		requestDelete: (t: ButtonRef) => setDeleting(t),
		dialogs,
	};
}
