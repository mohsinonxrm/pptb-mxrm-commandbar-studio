import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore } from "@/store/uiStore";
import { useDisplayText } from "@/hooks/useDisplayText";
import { planPlacement, type BarInput, type SimulatedEntry } from "@/services/uciPreview/bar";
import { modernLabel, uciLabel } from "@/services/uciPreview/labels";
import { moveGap, placementGoal } from "@/utils/simulation";
import { GLOBAL_NEW_GROUP_ID, GLOBAL_TAB_ID } from "@/utils/globalTab";
import { isMenuKind } from "@/utils/ribbonMenu";
import { resolveDisplayLabel } from "@/utils/displayLabel";
import type { RibbonButton, RibbonLocation } from "@/types/ribbon";
import { COPY_DRAG_TYPE, type BarEditing } from "./barEditing";
import { loadedLabelIdsOf } from "@/store/ribbonStore";
import { reusedButton } from "@/utils/reuseButton";
import { newButtonBlockedReason } from "@/utils/globalTab";

/**
 * A bar's commands as Simulate (#191) and the command designer (#303) draw them: their text,
 * which one is selected, and adding and moving on the bar (#191 C5).
 */

/** A command's text as Unified Interface draws it. */
export function useEntryText(location: RibbonLocation): (e: SimulatedEntry) => string {
	const ribbon = useRibbonStore((s) => s.ribbons[location]);
	const locLabels = useRibbonStore((s) => s.locLabels);
	const entityLabel = useSessionStore((s) => s.activeEntity?.displayName) ?? "";
	const entityPlural = useSessionStore((s) => s.activeEntity?.collectionName);
	const captionOf = useDisplayText();
	const entityName = entityLabel || ribbon?.entityLogicalName || "";
	const names = { name: entityName, plural: entityPlural };
	// A modern command's label with the entity's names in its placeholders, as Unified Interface draws it.
	const modernText = (c: { label?: string; uniqueName: string }) =>
		(c.label && modernLabel(c.label, names)) || c.uniqueName;
	const unchangedLabel = (b: RibbonButton) =>
		!!b.source?.labelToken && resolveDisplayLabel(b.source.labelToken, locLabels) === b.label;
	return (e) =>
		e.kind === "system"
			? e.label
			: e.kind === "modern"
				? modernText(e.command)
				: e.replacedBy
					? modernText(e.replacedBy)
					: // Unified Interface's own text for a platform label, where it was recorded and the
						// label isn't edited.
						(unchangedLabel(e.button) &&
							uciLabel(e.button.source?.labelToken, names)) ||
						// A label naming the entity ("New ‹entity name›") names this one.
						captionOf(
							e.button.label,
							locLabels,
							undefined,
							e.button.source?.labelToken,
						).replace(/‹entity name›/g, entityName) ||
						e.button.id;
}

/** Whether an entry is the classic button or modern command selected in CBS. */
export function useIsSelectedEntry(): (e: SimulatedEntry) => boolean {
	const selectedButtonId = useSelectionStore((s) => s.selectedButtonId);
	const selectedModernId = useModernCommandStore((s) => s.selectedCommandId);
	return (e) =>
		e.kind === "classic"
			? e.id === selectedButtonId
			: e.kind === "modern" && !selectedButtonId && e.command.id === selectedModernId;
}

/** Yours: an unmanaged classic button or modern command. */
export function isMine(e: SimulatedEntry): boolean {
	return (
		(e.kind === "classic" && e.button.origin === "unmanaged") ||
		(e.kind === "modern" && !e.command.managed)
	);
}

/** Selects the entry's classic button or modern command, as Edit does. */
export function chooseEntry(location: RibbonLocation, e: SimulatedEntry): void {
	if (e.kind === "classic")
		useSelectionStore
			.getState()
			.selectButtonInContext(location, e.tabId, e.groupId, e.button.id);
	else if (e.kind === "modern") useModernCommandStore.getState().selectCommand(e.command.id);
}

/**
 * Adding and moving on the bar (#191 C5). A gap asks for a place between two entries
 * (`placementGoal`); `planPlacement` finds the group and Sequence the platform's merge draws
 * there, checked against the bar itself; the store puts the button there (your copy of a
 * button that isn't yours, the original hidden). Where no Sequence can, it says so.
 */
export function barEditing({
	location,
	listed,
	input,
	textOf,
	copies,
}: {
	location: RibbonLocation;
	/** The entries as drawn: gap `i` is before the `i`th. */
	listed: readonly SimulatedEntry[];
	input: BarInput;
	textOf: (e: SimulatedEntry) => string;
	/** Take buttons dragged from Solution elements, as copies (the command designer, #303). */
	copies?: boolean;
}): BarEditing {
	const announce = (message: string) => useUIStore.getState().announce(message);
	const tabOf = (groupId: string) =>
		useRibbonStore
			.getState()
			.ribbons[location]?.tabs.find((t) => t.groups.some((g) => g.id === groupId))?.id;
	// The commands either side of where it lands, in words: Unified Interface's own items aren't
	// ribbon controls (on the global command bar a button goes after Help, whichever of them the
	// marker was beside), and the moving command isn't its own neighbour.
	const between = (gap: number, moving?: string) => {
		const goal = placementGoal(listed, gap, tabOf, moving);
		const named = (id: string | undefined) => {
			const e = id ? listed.find((x) => x.id === id) : undefined;
			return e ? textOf(e) : undefined;
		};
		return { left: named(goal.after), right: named(goal.before) };
	};
	const place = ({ left, right }: { left?: string; right?: string }) =>
		right ? `before “${right}”` : left ? `after “${left}”` : "on the bar";
	const global = location === "Application";
	const cantPlace = (what: string, gap: number) => {
		const { left, right } = between(gap);
		announce(
			`Can't ${what} ${left && right ? `between ${left} and ${right}` : right ? `before ${right}` : left ? `after ${left}` : "there"}: ` +
				(global
					? "the global command bar takes your buttons only in its New group, which comes before Microsoft's Tools buttons."
					: "no Sequence puts it there, as the group's controls aren't in Sequence order in the ribbon."),
		);
	};
	// The global command bar takes your buttons only in GlobalTab's New group (#166, #191 C3).
	const goalFor = (gap: number, moving?: string) => {
		const goal = placementGoal(listed, gap, tabOf, moving);
		return global
			? { ...goal, groups: [{ tabId: GLOBAL_TAB_ID, groupId: GLOBAL_NEW_GROUP_ID }] }
			: goal;
	};
	const moveTo = (id: string, gap: number) => {
		const at = listed.findIndex((e) => e.id === id);
		const entry = listed[at];
		if (entry?.kind !== "classic" || gap === at || gap === at + 1) return;
		const plan = planPlacement(input, goalFor(gap, id));
		if (!plan) {
			cantPlace(`move ${textOf(entry)}`, gap);
			return;
		}
		const movedId = useRibbonStore
			.getState()
			.placeButton(
				{ location, tabId: entry.tabId, groupId: entry.groupId, buttonId: entry.button.id },
				{ location, ...plan },
			);
		if (!movedId) return;
		useSelectionStore
			.getState()
			.selectButtonInContext(location, plan.tabId, plan.groupId, movedId);
		announce(
			`Moved ${textOf(entry)} ${place(between(gap, id)).replace(/[“”]/g, "")}${movedId === entry.button.id ? "" : ", as your copy"}.`,
		);
		// Keep the keyboard on it: a copy is a new button on the bar.
		requestAnimationFrame(() =>
			[...document.querySelectorAll<HTMLElement>("[data-simulated]")]
				.find((el) => el.dataset.simulated === movedId)
				?.focus(),
		);
	};
	return {
		insertAt(gap, options) {
			const plan = planPlacement(input, goalFor(gap));
			if (!plan) {
				if (!options?.quiet) cantPlace("add a button", gap);
				return false;
			}
			useUIStore.getState().openNewButton(plan.groupId, {
				sequence: plan.sequence,
				where: place(between(gap)),
			});
			return true;
		},
		moveTo,
		moveBy(id, direction) {
			const gap = moveGap(listed, id, direction);
			if (gap !== null) moveTo(id, gap);
		},
		canMove: (e) =>
			e.kind === "classic" &&
			// One that isn't yours and isn't on the bar (the command designer lists them, #303):
			// your copy would put it back on the bar.
			(!e.offBar || e.button.origin === "unmanaged") &&
			// Microsoft's global command bar buttons are read-only; yours there move within New.
			(!global || (e.groupId === GLOBAL_NEW_GROUP_ID && e.button.origin === "unmanaged")) &&
			// A button that isn't yours moves as your copy; one with a menu can't (publish doesn't
			// move Microsoft's menus), nor one a migrated modern command stands in for (the copy
			// wouldn't be it).
			(e.button.origin === "unmanaged" ||
				(!e.button.menu && !isMenuKind(e.button.kind) && !e.replacedBy)),
		canMoveBy: (id, direction) => moveGap(listed, id, direction) !== null,
		...(copies
			? {
					dropCopy(gap: number, data: DataTransfer) {
						let source: RibbonButton | undefined;
						try {
							source = (
								JSON.parse(data.getData(COPY_DRAG_TYPE)) as {
									button?: RibbonButton;
								}
							).button;
						} catch {
							return;
						}
						if (!source) return;
						// Where it was dropped, else the nearest place before it a Sequence can
						// reach (the bar can end in modern commands that name no group).
						let at = gap;
						let plan = planPlacement(input, goalFor(at));
						while (!plan && at > 0) plan = planPlacement(input, goalFor(--at));
						if (!plan) {
							cantPlace("add a copy", gap);
							return;
						}
						// Not into a global command bar group that wouldn't show it (#166).
						const blocked = newButtonBlockedReason(location, plan.tabId, plan.groupId);
						if (blocked) {
							announce(blocked);
							return;
						}
						const store = useRibbonStore.getState();
						// A copy of the whole button with an id of its own (#60).
						const copy = {
							...reusedButton(source, loadedLabelIdsOf(store)),
							sequence: plan.sequence,
						};
						store.createButton({
							location,
							tabId: plan.tabId,
							groupId: plan.groupId,
							button: copy,
						});
						useSelectionStore
							.getState()
							.selectButtonInContext(location, plan.tabId, plan.groupId, copy.id);
						announce(`Added a copy ${place(between(at)).replace(/[“”]/g, "")}.`);
					},
				}
			: {}),
	};
}
