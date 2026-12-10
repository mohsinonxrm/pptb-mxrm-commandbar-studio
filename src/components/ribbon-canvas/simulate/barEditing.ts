import { createContext } from "react";
import type { SimulatedEntry } from "@/services/uciPreview/bar";

/**
 * Editing on the bar (#191 C5), given by Simulate: add a button at a gap (an insert marker, or a
 * command's context menu), and move a classic command (drag it to a gap, its context menu, or
 * Alt+←/→). Gap `i` is before the `i`th command listed, `commands.length` after the last.
 */
export interface BarEditing {
	/** Opens New button for the gap; false (and said, unless `quiet`) when nothing can go there. */
	insertAt(gap: number, options?: { quiet?: boolean }): boolean;
	moveTo(entryId: string, gap: number): void;
	moveBy(entryId: string, direction: "earlier" | "later"): void;
	/** Whether a command can be moved: a classic one, not a read-only global one. */
	canMove(entry: SimulatedEntry): boolean;
	/** Whether there's a place to move it to, earlier or later. */
	canMoveBy(entryId: string, direction: "earlier" | "later"): boolean;
	/**
	 * A button dragged from Solution elements (`COPY_DRAG_TYPE`) and dropped at a gap: your copy
	 * of it goes there (the command designer, #303). Absent where the bar doesn't take them.
	 */
	dropCopy?(gap: number, data: DataTransfer): void;
	/**
	 * A classic command's context menu, opened at it, instead of the bar's own add / move menu
	 * (the command designer gives the button's full menu with those items in it, #303 review).
	 */
	contextMenu?(entry: SimulatedEntry, index: number, anchor: HTMLElement): void;
}

/** What Solution elements drags: a button to copy (SolutionElementsPane). */
export const COPY_DRAG_TYPE = "application/x-rw-se";

/** Simulate's editing; none on a bar drawn elsewhere. */
export const BarEditingContext = createContext<BarEditing | null>(null);
