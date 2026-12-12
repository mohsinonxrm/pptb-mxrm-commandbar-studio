import React, { useState, useMemo } from "react";
import { useDisplayText } from "@/hooks/useDisplayText";
import { tokens, Text, Badge, Tooltip } from "@fluentui/react-components";
import {
	AddRegular,
	EyeOffRegular,
	LockClosedRegular,
	DocumentRegular,
	ChevronDownRegular,
} from "@fluentui/react-icons";
import {
	DndContext,
	DragOverlay,
	useDraggable,
	useDroppable,
	useSensor,
	useSensors,
	PointerSensor,
	KeyboardSensor,
	type DragStartEvent,
	type DragEndEvent,
	type DragOverEvent,
	closestCenter,
} from "@dnd-kit/core";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useUIStore } from "@/store/uiStore";
import { ButtonContextMenu, type ButtonMenuTarget } from "@/components/shared/ButtonContextMenu";
import { GroupContextMenu, type GroupMenuTarget } from "@/components/shared/GroupContextMenu";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import {
	CONTROL_KIND_LABELS,
	isReadOnlyControlKind,
	isUnrenderedInUci,
} from "@/utils/controlKinds";
import type { RibbonButton, RibbonGroup, RibbonTab, RibbonLocation } from "@/types/ribbon";
import { idCaption } from "@/utils/displayText";
import { isMenuNotYours } from "@/utils/ribbonMenu";
import { newButtonBlockedReason, newGroupBlockedReason } from "@/utils/globalTab";

// ---------------------------------------------------------------------------
// Drag ID encoding helpers
// ---------------------------------------------------------------------------
// Drop slots are encoded as `slot::{groupId}::{buttonId | __end__}`
// Group containers are `group::{groupId}`

const SLOT_END = "__end__";

function makeSlotId(groupId: string, beforeButtonId: string | null): string {
	return `slot::${groupId}::${beforeButtonId ?? SLOT_END}`;
}

function makeGroupId(groupId: string): string {
	return `group::${groupId}`;
}

type ParsedDrop =
	| { kind: "slot"; groupId: string; beforeButtonId: string | null }
	| { kind: "group"; groupId: string }
	| null;

function parseDrop(id: string): ParsedDrop {
	if (id.startsWith("slot::")) {
		const [, groupId, beforeRaw] = id.split("::");
		return { kind: "slot", groupId, beforeButtonId: beforeRaw === SLOT_END ? null : beforeRaw };
	}
	if (id.startsWith("group::")) {
		return { kind: "group", groupId: id.slice("group::".length) };
	}
	return null;
}

const useStyles = {
	root: {
		display: "flex",
		gap: tokens.spacingHorizontalM,
		flexWrap: "wrap" as const,
		alignItems: "flex-start" as const,
		minHeight: "120px",
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
	},
	group: (isDropTarget: boolean): React.CSSProperties => ({
		display: "flex",
		flexDirection: "column",
		minWidth: "80px",
		border: `1px solid ${isDropTarget ? tokens.colorBrandStroke1 : tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		backgroundColor: isDropTarget
			? tokens.colorBrandBackground2
			: tokens.colorNeutralBackground2,
		padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalXS}`,
		transition: "border-color 0.1s, background-color 0.1s",
	}),
	groupButtons: {
		display: "flex",
		gap: tokens.spacingHorizontalXS,
		flexWrap: "wrap" as const,
		minHeight: "72px",
		alignItems: "flex-start" as const,
		padding: tokens.spacingHorizontalXS,
	},
	groupLabel: {
		textAlign: "center" as const,
		fontSize: tokens.fontSizeBase100,
		color: tokens.colorNeutralForeground3,
		borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
		paddingTop: tokens.spacingVerticalXS,
		paddingBottom: tokens.spacingVerticalXS,
		marginTop: "auto",
	},
	/** 2px vertical drop indicator between buttons during drag — matches prototype */
	dropLine: {
		width: "2px",
		minHeight: "72px",
		backgroundColor: tokens.colorBrandStroke1,
		borderRadius: "2px",
		flexShrink: 0,
	},
	emptyTab: {
		display: "flex",
		flexDirection: "column" as const,
		alignItems: "center" as const,
		justifyContent: "center" as const,
		gap: tokens.spacingVerticalM,
		minHeight: "160px",
		color: tokens.colorNeutralForeground3,
		flex: 1,
		padding: "48px",
		textAlign: "center" as const,
	},
	addGroupBtn: {
		minHeight: "96px",
		width: "40px",
		display: "flex",
		alignItems: "center" as const,
		justifyContent: "center" as const,
		border: `1px dashed ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		cursor: "pointer",
		color: tokens.colorNeutralForeground3,
		backgroundColor: "transparent",
	},
	addButtonGhost: {
		display: "flex",
		flexDirection: "column" as const,
		alignItems: "center" as const,
		justifyContent: "center" as const,
		width: "60px",
		minHeight: "72px",
		borderRadius: tokens.borderRadiusMedium,
		border: `1px dashed ${tokens.colorNeutralStroke2}`,
		backgroundColor: "transparent",
		cursor: "pointer",
		color: tokens.colorNeutralForeground3,
	},
};

// Legacy makeStyles shell kept so nothing else breaks during migration

interface ClassicRibbonProps {
	tab: RibbonTab;
	location: RibbonLocation;
}

// Context menu state types
// ---------------------------------------------------------------------------
// DragGhostTile — rendered inside DragOverlay as the drag ghost
// ---------------------------------------------------------------------------

function DragGhostTile({ button }: { button: RibbonButton }) {
	const locLabels = useRibbonStore((s) => s.locLabels);
	const captionOf = useDisplayText();
	const displayLabel = captionOf(button.label, locLabels, undefined, button.source?.labelToken);
	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				gap: "4px",
				width: "60px",
				minHeight: "72px",
				padding: "4px",
				borderRadius: tokens.borderRadiusMedium,
				border: `1px solid ${tokens.colorBrandStroke1}`,
				backgroundColor: tokens.colorNeutralBackground1,
				boxShadow: tokens.shadow16,
				opacity: 0.9,
				cursor: "grabbing",
				pointerEvents: "none",
				color: button.custom
					? tokens.colorBrandForeground1
					: tokens.colorNeutralForeground1,
			}}
		>
			<RibbonButtonIcon button={button} size={24} />
			<span
				style={{
					fontSize: tokens.fontSizeBase100,
					textAlign: "center",
					lineHeight: "1.2",
					maxWidth: "56px",
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap",
					color: tokens.colorNeutralForeground1,
				}}
			>
				{displayLabel}
			</span>
		</div>
	);
}

// ---------------------------------------------------------------------------
// DroppableGroupContainer — wraps each group so it acts as a drop zone
// ---------------------------------------------------------------------------

function DroppableGroupContainer({
	group,
	isDropTarget,
	children,
	...rest
}: React.HTMLAttributes<HTMLDivElement> & {
	group: RibbonGroup;
	isDropTarget: boolean;
}) {
	const { setNodeRef, isOver } = useDroppable({
		id: makeGroupId(group.id),
		data: { type: "group", groupId: group.id },
	});
	return (
		<div
			ref={setNodeRef}
			style={{
				display: "flex",
				flexDirection: "column",
				minWidth: "80px",
				border: `1px solid ${
					isOver || isDropTarget ? tokens.colorBrandStroke1 : tokens.colorNeutralStroke2
				}`,
				borderRadius: tokens.borderRadiusMedium,
				backgroundColor:
					isOver || isDropTarget
						? tokens.colorBrandBackground2
						: tokens.colorNeutralBackground2,
				padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalXS}`,
				transition: "border-color 0.1s, background-color 0.1s",
			}}
			{...rest}
		>
			{children}
		</div>
	);
}

// ---------------------------------------------------------------------------
// DroppableSlot — a thin drop zone between buttons (shows 2 px blue line)
// ---------------------------------------------------------------------------

function DroppableSlot({
	groupId,
	beforeButtonId,
}: {
	groupId: string;
	beforeButtonId: string | null;
}) {
	const slotId = makeSlotId(groupId, beforeButtonId);
	const { setNodeRef, isOver } = useDroppable({
		id: slotId,
		data: { type: "slot", groupId, beforeButtonId },
	});
	return (
		<div
			ref={setNodeRef}
			style={{
				width: isOver ? "2px" : "0px",
				minHeight: "72px",
				backgroundColor: tokens.colorBrandStroke1,
				borderRadius: "2px",
				flexShrink: 0,
				transition: "width 0.1s",
			}}
			aria-hidden
		/>
	);
}

export function ClassicRibbon({ tab, location }: ClassicRibbonProps) {
	const locLabels = useRibbonStore((s) => s.locLabels);
	const captionOf = useDisplayText();
	// Group titles in the organisation's base language (a rename replaces it — #66 review m3).
	const lang = useRibbonStore((s) => s.baseLanguageCode);
	// Accessible names and tooltips use the same resolved text as the canvas (#75);
	// a group without a title reads as its id.
	// An imported group keeps its Title token in source (#30): it's the reference to caption.
	const groupText = (group: RibbonGroup) =>
		idCaption(group.id, captionOf(group.label, locLabels, lang, group.source?.titleToken));
	const moveButton = useRibbonStore((s) => s.moveButton);
	const createGroup = useRibbonStore((s) => s.createGroup);
	const openNewButton = useUIStore((s) => s.openNewButton);
	const openNewGroup = useUIStore((s) => s.openNewGroup);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const selectGroup = useSelectionStore((s) => s.selectGroup);

	// Context menu state
	const [btnMenu, setBtnMenu] = useState<ButtonMenuTarget | null>(null);
	const [grpMenu, setGrpMenu] = useState<GroupMenuTarget | null>(null);

	// @dnd-kit drag state
	const [activeId, setActiveId] = useState<string | null>(null);
	const [overGroupId, setOverGroupId] = useState<string | null>(null);

	// The button + its group that is currently being dragged
	const activeInfo = useMemo(() => {
		if (!activeId) return null;
		for (const group of tab.groups) {
			const button = group.buttons.find((b) => b.id === activeId);
			if (button) return { button, groupId: group.id };
		}
		return null;
	}, [activeId, tab.groups]);

	const sensors = useSensors(
		useSensor(PointerSensor, {
			// Require 5px movement before recognising a drag — prevents accidental
			// drags when the user clicks to select.
			activationConstraint: { distance: 5 },
		}),
		useSensor(KeyboardSensor),
	);

	function handleDragStart(event: DragStartEvent) {
		setActiveId(String(event.active.id));
	}

	function handleDragOver(event: DragOverEvent) {
		const over = event.over;
		if (!over) {
			setOverGroupId(null);
			return;
		}
		const parsed = parseDrop(String(over.id));
		setOverGroupId(parsed ? parsed.groupId : null);
	}

	// Escape (or losing the pointer) cancels a drag without onDragEnd: without this the canvas
	// stayed in drag mode, with its drop slots shown and the arrow keys ignored (#23)
	function handleDragCancel() {
		setActiveId(null);
		setOverGroupId(null);
	}

	function handleDragEnd(event: DragEndEvent) {
		const { active, over } = event;
		setActiveId(null);
		setOverGroupId(null);
		if (!over || !active) return;

		// Find source group
		let srcGroupId: string | null = null;
		for (const group of tab.groups) {
			if (group.buttons.some((b) => b.id === active.id)) {
				srcGroupId = group.id;
				break;
			}
		}
		if (!srcGroupId) return;

		const parsed = parseDrop(String(over.id));
		if (!parsed) return;

		let movedId: string | null = null;
		if (parsed.kind === "slot") {
			movedId = moveButton(
				{ groupId: srcGroupId, buttonId: String(active.id), tabId: tab.id, location },
				{
					groupId: parsed.groupId,
					beforeButtonId: parsed.beforeButtonId ?? undefined,
					tabId: tab.id,
					location,
				},
			);
		} else if (parsed.kind === "group" && parsed.groupId !== srcGroupId) {
			// Dropped on group container (empty group or outside all slots)
			movedId = moveButton(
				{ groupId: srcGroupId, buttonId: String(active.id), tabId: tab.id, location },
				{ groupId: parsed.groupId, tabId: tab.id, location },
			);
		}
		// A button that isn't yours moves as a copy with a new id (#26): select the copy.
		if (movedId && movedId !== String(active.id))
			selectButtonInContext(location, tab.id, parsed.groupId, movedId);
	}

	// Empty tab state
	if (tab.groups.length === 0) {
		return (
			<div style={useStyles.emptyTab}>
				<DocumentRegular fontSize={36} aria-hidden />
				<Text>This tab has no groups yet</Text>
				<button
					type="button"
					style={{
						display: "inline-flex",
						alignItems: "center",
						gap: "6px",
						padding: "6px 16px",
						background: tokens.colorBrandBackground,
						color: tokens.colorNeutralForegroundInverted,
						border: "none",
						borderRadius: tokens.borderRadiusMedium,
						cursor: "pointer",
						fontSize: tokens.fontSizeBase300,
					}}
					onClick={() => openNewGroup()}
				>
					<AddRegular fontSize={12} /> Add first group
				</button>
			</div>
		);
	}

	return (
		<>
			{/* No location banners: About this location explains each location (#181). The
			    sub-grid one said only Add, Show List and Delete exist, which isn't so in
			    Unified Interface (#167). */}
			{/* Form-ribbon Unified-Interface note rendered at RibbonCanvas level — not duplicated here. */}

			<DndContext
				sensors={sensors}
				collisionDetection={closestCenter}
				onDragStart={handleDragStart}
				onDragOver={handleDragOver}
				onDragEnd={handleDragEnd}
				onDragCancel={handleDragCancel}
			>
				<div
					style={useStyles.root}
					role="group"
					aria-label="Groups"
					data-ribbon-canvas-root="1"
				>
					{tab.groups.map((group) => (
						<DroppableGroupContainer
							key={group.id}
							group={group}
							isDropTarget={overGroupId === group.id}
							role="group"
							aria-label={groupText(group)}
							tabIndex={0}
							data-ribbon-group-id={group.id}
							onContextMenu={(e) => {
								if ((e.target as HTMLElement).closest("[data-btn]")) return;
								e.preventDefault();
								setGrpMenu({ group, anchor: { x: e.clientX, y: e.clientY } });
							}}
							// Only the group's own focus: a button's focus bubbles here, and selecting
							// the group cleared the button just selected (#23)
							onFocus={(e) => {
								if (e.target === e.currentTarget) selectGroup(group.id);
							}}
							onKeyDown={(e) => {
								// A button's Enter / Space bubbles here: it's the button's (#23 review)
								if (e.target !== e.currentTarget) return;
								if (
									(e.key === "Enter" || e.key === " ") &&
									group.buttons.length > 0
								) {
									e.preventDefault();
									const first = group.buttons[0];
									if (!first) return;
									selectButtonInContext(location, tab.id, group.id, first.id);
									const target = document.querySelector<HTMLButtonElement>(
										`[data-ribbon-btn-id="${first.id}"]`,
									);
									target?.focus();
								}
							}}
						>
							<div
								style={{
									...useStyles.groupButtons,
									// A hidden group or tab (#323): its buttons don't show either.
									...(group.hidden || tab.hidden ? { opacity: 0.5 } : {}),
								}}
							>
								{group.buttons.map((button) => (
									<React.Fragment key={button.id}>
										{/* Drop slot BEFORE this button — visible only when drag is active */}
										{activeId && (
											<DroppableSlot
												groupId={group.id}
												beforeButtonId={button.id}
											/>
										)}
										<RibbonButtonTile
											button={button}
											groupId={group.id}
											tabId={tab.id}
											location={location}
											activeId={activeId}
											onContextMenu={(e) =>
												setBtnMenu({
													groupId: group.id,
													button,
													anchor: e.currentTarget as HTMLElement,
												})
											}
										/>
									</React.Fragment>
								))}
								{/* Append slot — at end of group */}
								{activeId && (
									<DroppableSlot groupId={group.id} beforeButtonId={null} />
								)}
								<button
									type="button"
									style={useStyles.addButtonGhost}
									data-add-btn-group-id={group.id}
									// Not where the button wouldn't show (#166)
									disabled={!!newButtonBlockedReason(location, tab.id, group.id)}
									onClick={() => openNewButton(group.id)}
									title={
										newButtonBlockedReason(location, tab.id, group.id) ??
										`Add button to ${groupText(group)}`
									}
									aria-label={`Add button to ${groupText(group)}`}
								>
									<AddRegular fontSize={16} />
									<Text size={100} style={{ color: "inherit" }}>
										Add
									</Text>
								</button>
							</div>
							<Tooltip
								content={`Template: ${group.template || "Flexible2"}`}
								relationship="description"
							>
								<div style={useStyles.groupLabel}>
									{groupText(group)}
									{(group.hidden || tab.hidden) && " (hidden)"}
								</div>
							</Tooltip>
						</DroppableGroupContainer>
					))}
					<button
						type="button"
						style={useStyles.addGroupBtn}
						disabled={!!newGroupBlockedReason(location, tab.id)}
						onClick={() =>
							createGroup({
								tabId: tab.id,
								location,
								group: {
									label: "New group",
									sequence: (tab.groups.length + 1) * 10,
									template: "Flexible2",
									buttons: [],
								},
							})
						}
						title={newGroupBlockedReason(location, tab.id) ?? "Add group"}
						aria-label="Add group"
					>
						<AddRegular fontSize={16} />
					</button>
				</div>

				{/* @dnd-kit DragOverlay — renders the ghost tile at the cursor */}
				<DragOverlay dropAnimation={null}>
					{activeInfo ? <DragGhostTile button={activeInfo.button} /> : null}
				</DragOverlay>
			</DndContext>

			{/* ── Button context menu (#182) ── */}
			<ButtonContextMenu
				location={location}
				tab={tab}
				target={btnMenu}
				onClose={() => setBtnMenu(null)}
			/>

			{/* ── Group menu (#194: shared with the Structure tree) ── */}
			<GroupContextMenu
				location={location}
				tab={tab}
				target={grpMenu}
				onClose={() => setGrpMenu(null)}
			/>
		</>
	);
}

// ── RibbonButtonTile ─────────────────────────────────────────────────────────
// @dnd-kit draggable button tile with FluentIcon rendering.
// Drag behaviour is entirely managed via useDraggable — no HTML5 drag events.

interface RibbonButtonTileProps {
	button: RibbonButton;
	groupId: string;
	tabId: string;
	location: RibbonLocation;
	/** ID of the button currently being dragged (from DndContext) */
	activeId: string | null;
	onContextMenu: (event: React.MouseEvent) => void;
}

const RibbonButtonTile = React.memo(function RibbonButtonTile({
	button,
	groupId,
	tabId,
	location,
	activeId,
	onContextMenu,
}: RibbonButtonTileProps) {
	const selectedButtonId = useSelectionStore((s) => s.selectedButtonId);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const locLabels = useRibbonStore((s) => s.locLabels);
	const captionOf = useDisplayText();
	const isSelected = selectedButtonId === button.id;
	const isGlobalOobReadOnly =
		location === "Application" && tabId === "Mscrm.GlobalTab" && button.oob && !button.custom;
	const displayLabel = captionOf(button.label, locLabels, undefined, button.source?.labelToken);
	// A kind CBS shows read-only (#42) says what it is: "Toggle button", "Spinner", …
	const readOnlyKind = isReadOnlyControlKind(button.kind)
		? CONTROL_KIND_LABELS[button.kind]
		: undefined;
	const kindNote = readOnlyKind
		? ` (${readOnlyKind}, read-only${isUnrenderedInUci(button.kind) ? ", not rendered in Unified Interface" : ""})`
		: "";

	const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
		id: button.id,
		data: { type: "button", button, groupId },
		disabled: button.managed || isGlobalOobReadOnly || isMenuNotYours(button),
	});

	const isBeingDragged = isDragging || activeId === button.id;
	// dnd-kit's key handler starts a keyboard drag (Space or Enter). Spread after onKeyDown, it
	// replaced the tile's own, so the arrow keys didn't move between buttons (#23).
	const { onKeyDown: startKeyboardDrag, ...pointerListeners } = listeners ?? {};

	const tileStyle: React.CSSProperties = {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: "4px",
		width: "60px",
		minHeight: "72px",
		padding: "4px",
		borderRadius: tokens.borderRadiusMedium,
		cursor: "grab",
		border: isSelected
			? `1px solid ${tokens.colorBrandStroke1}`
			: button.custom
				? `1px solid ${tokens.colorBrandStroke2}`
				: "1px solid transparent",
		backgroundColor: isSelected
			? tokens.colorBrandBackground2
			: button.managed
				? tokens.colorNeutralBackground3
				: "transparent",
		opacity: isBeingDragged ? 0.3 : button.hidden ? 0.4 : 1,
		position: "relative",
		userSelect: "none",
		color: button.custom ? tokens.colorBrandForeground1 : tokens.colorNeutralForeground1,
		transition: "opacity 0.15s, border-color 0.1s, background-color 0.1s",
	};

	const handleArrowNavigation = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
		event.preventDefault();
		const root = event.currentTarget.closest("[data-ribbon-canvas-root='1']");
		if (!root) return;
		const tiles = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				`[data-ribbon-tab-id="${tabId}"][data-btn="1"]`,
			),
		);
		const index = tiles.findIndex((tile) => tile.dataset.ribbonBtnId === button.id);
		if (index < 0 || tiles.length === 0) return;
		const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
		const nextIndex = Math.max(0, Math.min(tiles.length - 1, index + delta));
		const nextTile = tiles[nextIndex];
		const nextGroupId = nextTile?.dataset.ribbonGroupId;
		const nextButtonId = nextTile?.dataset.ribbonBtnId;
		if (!nextTile || !nextGroupId || !nextButtonId) return;
		selectButtonInContext(location, tabId, nextGroupId, nextButtonId);
		nextTile.focus();
	};

	return (
		<Tooltip
			content={
				isGlobalOobReadOnly
					? "OOB global command bar buttons cannot be customized."
					: `${displayLabel}${kindNote}${button.hidden ? " — hidden" : ""}`
			}
			relationship="label"
		>
			<button
				ref={setNodeRef}
				type="button"
				data-btn="1"
				data-ribbon-tab-id={tabId}
				data-ribbon-group-id={groupId}
				data-ribbon-btn-id={button.id}
				style={tileStyle}
				aria-current={isSelected ? "true" : undefined}
				aria-label={`${displayLabel}${kindNote}${button.hidden ? " — hidden" : ""}${button.custom ? " (custom)" : ""}${button.managed ? " (read-only)" : ""}`}
				onClick={() => selectButtonInContext(location, tabId, groupId, button.id)}
				onFocus={() => selectButtonInContext(location, tabId, groupId, button.id)}
				onKeyDown={(event) => {
					// During a keyboard drag, dnd-kit moves the button with the arrow keys
					if (activeId) return;
					if (event.key === "Enter" || event.key === " ") {
						selectButtonInContext(location, tabId, groupId, button.id);
						if (startKeyboardDrag) startKeyboardDrag(event);
						else event.preventDefault();
						return;
					}
					handleArrowNavigation(event);
				}}
				onContextMenu={(e) => {
					e.preventDefault();
					e.stopPropagation();
					selectButtonInContext(location, tabId, groupId, button.id);
					onContextMenu(e);
				}}
				// @dnd-kit spreads role="button", tabIndex, aria-roledescription and
				// aria-pressed (while dragging), so the selection is aria-current (#23).
				{...attributes}
				{...pointerListeners}
			>
				{/* Icon */}
				<RibbonButtonIcon
					button={button}
					size={24}
					style={{ filter: button.custom ? "none" : "grayscale(40%) opacity(0.85)" }}
				/>
				{/* Label */}
				<span
					style={{
						fontSize: tokens.fontSizeBase100,
						textAlign: "center",
						lineHeight: "1.2",
						maxWidth: "56px",
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
						color: tokens.colorNeutralForeground1,
					}}
				>
					{displayLabel}
				</span>
				{readOnlyKind && (
					<span
						style={{
							fontSize: tokens.fontSizeBase100,
							lineHeight: "1",
							maxWidth: "56px",
							overflow: "hidden",
							textOverflow: "ellipsis",
							whiteSpace: "nowrap",
							color: tokens.colorNeutralForeground3,
						}}
					>
						{readOnlyKind}
					</span>
				)}
				{/* Flyout / split button: its menu opens under the canvas when selected (#27). */}
				{button.menu && <ChevronDownRegular fontSize={10} aria-label="Has a menu" />}
				{/* Badges */}
				{button.hidden && (
					<span style={{ position: "absolute", top: 2, right: 2 }} aria-hidden>
						<EyeOffRegular
							fontSize={10}
							style={{ color: tokens.colorNeutralForeground3 }}
						/>
					</span>
				)}
				{/* A dot, not text: the tile is 60 px wide and its label sits at the
				    bottom, so a text badge in the corner would cover it (#182). */}
				{button.custom && !button.managed && (
					<Tooltip content="Yours: added by your customizations" relationship="label">
						<Badge
							size="extra-small"
							color="brand"
							style={{ position: "absolute", bottom: 4, right: 4 }}
						/>
					</Tooltip>
				)}
				{(button.managed || isGlobalOobReadOnly) && (
					<span
						style={{ position: "absolute", top: 2, left: 2 }}
						title={
							isGlobalOobReadOnly
								? "OOB global command bar buttons cannot be customized."
								: "Read-only (managed)"
						}
					>
						<LockClosedRegular
							fontSize={10}
							style={{ color: tokens.colorNeutralForeground3 }}
						/>
					</span>
				)}
			</button>
		</Tooltip>
	);
});
