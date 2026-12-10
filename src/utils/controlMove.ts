import {
	controlMoveInPlace,
	controlMovePlan,
	useRibbonStore,
	type ControlDest,
} from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useUIStore } from "@/store/uiStore";
import type { RibbonLocation } from "@/types/ribbon";

/** A control where it is now. */
export interface ControlAt {
	location: RibbonLocation;
	tabId: string;
	groupId: string;
	buttonId: string;
}

/** What Menu items drag: the control and where it is (#350). */
export const CONTROL_DRAG_TYPE = "application/x-cbs-control";

/**
 * Moves a control into, out of or within a menu (#350), from a drag, the keyboard or Move to:
 * says why when it can't, says when your copy moved instead, and selects what moved. Returns
 * the id moved, or null.
 */
export function moveControlTo(src: ControlAt, dst: ControlDest, what: string): string | null {
	const store = useRibbonStore.getState();
	const announce = useUIStore.getState().announce;
	// Dropped where it already is: nothing to do, nothing to say.
	if (controlMoveInPlace(store, src, dst)) return null;
	const plan = controlMovePlan(store, src, dst);
	if ("blocked" in plan) {
		announce(`Can't move ${what}: ${plan.blocked}`);
		return null;
	}
	const moved = store.moveControl(src, dst);
	if (!moved) {
		announce(`Can't move ${what} there.`);
		return null;
	}
	useSelectionStore.getState().selectButtonInContext(dst.location, dst.tabId, dst.groupId, moved);
	announce(
		plan.how === "copy"
			? `${what} isn't yours: moved your copy, and hid the original.`
			: `Moved ${what}.`,
	);
	return moved;
}

/** Reads a dragged control (`CONTROL_DRAG_TYPE`), or null. */
export function draggedControl(data: DataTransfer): ControlAt | null {
	try {
		const v = JSON.parse(data.getData(CONTROL_DRAG_TYPE)) as Partial<ControlAt>;
		return v.location && v.tabId && v.groupId && v.buttonId ? (v as ControlAt) : null;
	} catch {
		return null;
	}
}
