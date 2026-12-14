import { forwardRef, useContext, useState } from "react";
import {
	Menu,
	MenuItem,
	MenuList,
	MenuPopover,
	MenuTrigger,
	Overflow,
	OverflowItem,
	makeStyles,
	mergeClasses,
	useArrowNavigationGroup,
	useIsOverflowItemVisible,
	useOverflowMenu,
} from "@fluentui/react-components";
import {
	AddRegular,
	BugRegular,
	ChevronDownRegular,
	LightbulbRegular,
	MoreVerticalRegular,
	QuestionRegular,
	SettingsRegular,
} from "@fluentui/react-icons";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import { ModernCommandIcon } from "@/components/shared/ModernCommandIcon";
import type { SimulatedEntry } from "@/services/uciPreview/bar";
import { D365 } from "./d365Theme";
import { BarEditingContext, COPY_DRAG_TYPE, type BarEditing } from "./barEditing";

/**
 * A Dynamics 365 command bar (#191): a white card 44 px high with 8 px corners, 32 px commands
 * (12 px side padding, 16 px icons, 14 px Segoe UI), and the commands that don't fit under a
 * ⋮ button as wide as the bar is high, as Unified Interface draws it (measured on CRM279420,
 * 2026-11-15). Commands keep the bar's order; the last ones go into ⋮ first.
 */

const useStyles = makeStyles({
	card: {
		display: "flex",
		alignItems: "center",
		minWidth: 0,
		height: "44px",
		padding: "0 6px",
		backgroundColor: D365.surface,
		borderRadius: "8px",
		boxShadow: D365.cardShadow,
		fontFamily: D365.font,
		fontSize: "14px",
		color: D365.text,
	},
	compact: {
		height: "32px",
		padding: 0,
		boxShadow: "none",
		backgroundColor: "transparent",
	},
	command: {
		display: "inline-flex",
		alignItems: "center",
		flexShrink: 0,
		gap: "8px",
		height: "32px",
		maxWidth: "240px",
		padding: "1px 12px",
		border: "1px solid transparent",
		borderRadius: "4px",
		backgroundColor: "transparent",
		color: D365.text,
		font: "inherit",
		lineHeight: "14px",
		whiteSpace: "nowrap",
		cursor: "pointer",
		position: "relative",
		":hover": { backgroundColor: D365.hover },
		":focus-visible": { outline: `2px solid ${D365.text}`, outlineOffset: "-2px" },
	},
	compactCommand: { height: "28px", padding: "0 8px", fontSize: "12px" },
	label: { overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 },
	icon: { display: "inline-flex", color: D365.icon, flexShrink: 0 },
	chevron: { color: D365.icon, flexShrink: 0, marginLeft: "-2px" },
	splitDivider: {
		alignSelf: "stretch",
		width: "1px",
		margin: "6px 0",
		backgroundColor: D365.divider,
	},
	/** The command chosen in CBS (Properties shows it). */
	selected: { backgroundColor: D365.selectedBg, border: `1px solid ${D365.brand}` },
	/** Yours: a dot in the corner, as on the artboard. */
	mine: {
		"::after": {
			content: '""',
			position: "absolute",
			top: "3px",
			right: "3px",
			width: "6px",
			height: "6px",
			borderRadius: "50%",
			backgroundColor: D365.brand,
		},
	},
	unknown: { border: `1px dashed ${D365.dashed}` },
	hidden: {
		color: D365.disabledText,
		textDecorationLine: "line-through",
		border: `1px dashed ${D365.dashed}`,
	},
	system: { cursor: "default" },
	/** A hidden command under ⋮ (Show hidden commands): struck through, as on the bar. */
	hiddenItem: { color: D365.disabledText, textDecorationLine: "line-through" },
	more: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: "44px",
		height: "32px",
		border: "none",
		borderRadius: "4px",
		backgroundColor: "transparent",
		color: D365.text,
		cursor: "pointer",
		":hover": { backgroundColor: D365.hover },
		":focus-visible": { outline: `2px solid ${D365.text}`, outlineOffset: "-2px" },
	},
	compactMore: { width: "28px", height: "28px" },
	/** The global command bar in the app header (#191 C3): 48 px icon buttons on the dark header. */
	headerCard: {
		height: "48px",
		padding: 0,
		boxShadow: "none",
		backgroundColor: "transparent",
		color: D365.headerText,
		// It takes the header's free room, icons to the right: sized to its content, Fluent's
		// Overflow would measure only the room the icons already take and fold them away (review).
		flex: "1 1 auto",
		minWidth: "48px",
	},
	headerFill: { justifyContent: "flex-end" },
	headerCommand: {
		width: "48px",
		height: "48px",
		maxWidth: "48px",
		padding: 0,
		justifyContent: "center",
		borderRadius: 0,
		color: D365.headerText,
		":hover": { backgroundColor: "rgba(255,255,255,.12)" },
		":focus-visible": { outline: `2px solid ${D365.headerText}`, outlineOffset: "-2px" },
	},
	headerIcon: { display: "inline-flex", color: D365.headerText },
	headerHidden: { opacity: 0.45, border: "1px dashed rgba(255,255,255,.6)" },
	headerUnknown: { border: "1px dashed rgba(255,255,255,.6)" },
	headerSelected: {
		backgroundColor: "rgba(255,255,255,.2)",
		border: `1px solid ${D365.headerText}`,
	},
	headerMore: { width: "48px", height: "48px", color: D365.headerText, borderRadius: 0 },
	srOnly: {
		position: "absolute",
		width: "1px",
		height: "1px",
		overflow: "hidden",
		clipPath: "inset(50%)",
		whiteSpace: "nowrap",
	},
	fill: { display: "flex", alignItems: "center", flex: "1 1 0", minWidth: 0, overflow: "hidden" },
	/** The command designer's bar (#303): every command, on as many rows as they take. */
	wrapCard: { height: "auto", minHeight: "44px", padding: "6px" },
	wrapFill: { flexWrap: "wrap", rowGap: "4px", overflow: "visible" },
	/** A command's place on the bar: the insert marker and drop line sit on its edges. */
	slot: { position: "relative", display: "inline-flex", flexShrink: 0 },
	marker: {
		position: "absolute",
		top: 0,
		bottom: 0,
		// Narrow, so a click near a command's edge still chooses the command.
		left: "-4px",
		width: "8px",
		zIndex: 2,
		display: "flex",
		justifyContent: "center",
		cursor: "pointer",
		":hover > span": { opacity: 1 },
	},
	markerStart: { left: 0 },
	markerEnd: { left: "auto", right: "-4px" },
	markerLine: {
		width: "2px",
		height: "100%",
		backgroundColor: D365.brand,
		opacity: 0,
	},
	// On the line's middle: the bar clips anything above or below its commands.
	markerPlus: {
		position: "absolute",
		top: "50%",
		transform: "translateY(-50%)",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: "14px",
		height: "14px",
		borderRadius: "50%",
		backgroundColor: D365.brand,
		color: D365.surface,
		opacity: 0,
	},
	/** Where a dragged command will go. */
	dropLine: {
		position: "absolute",
		top: "2px",
		bottom: "2px",
		left: "-1px",
		width: "2px",
		backgroundColor: D365.brand,
		zIndex: 2,
		pointerEvents: "none",
	},
	dropLineEnd: { left: "auto", right: "-1px" },
});

export interface BarCommandProps {
	entry: SimulatedEntry;
	text: string;
	/** Why it isn't shown, or can't be told (its accessible description). */
	reason?: string;
	selected: boolean;
	mine: boolean;
	onChoose: () => void;
}

const DRAG_TYPE = "application/x-cbs-simulated";

interface DragState {
	dragId: string | null;
	setDragId(id: string | null): void;
	dropGap: number | null;
	setDropGap(gap: number | null): void;
}

export function D365CommandBar({
	label,
	commands,
	compact,
	header,
	wrap,
}: {
	label: string;
	commands: BarCommandProps[];
	/** A sub-grid's bar: no card, smaller commands. */
	compact?: boolean;
	/** The global command bar in the app header: icons only, on the dark header (#191 C3). */
	header?: boolean;
	/** Every command, wrapped onto rows, none under ⋮ (the command designer, #303). */
	wrap?: boolean;
}) {
	const styles = useStyles();
	const arrowKeys = useArrowNavigationGroup({ axis: "horizontal", memorizeCurrent: true });
	const editing = useContext(BarEditingContext);
	const [dragId, setDragId] = useState<string | null>(null);
	const [dropGap, setDropGap] = useState<number | null>(null);
	const drag: DragState = { dragId, setDragId, dropGap, setDropGap };
	const onDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
		// Left the bar (not just moved between its commands): no drop place.
		if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropGap(null);
	};
	const slots = commands.map((c, i) => (
		<BarSlot
			key={c.entry.id}
			command={c}
			index={i}
			last={i === commands.length - 1}
			compact={compact}
			header={header}
			editing={editing}
			drag={drag}
		/>
	));
	if (wrap) {
		// A button from Solution elements dropped on the bar's blank space (an empty bar, the end
		// of a row): it goes last (#303 review).
		const copyHere = (e: React.DragEvent<HTMLDivElement>) =>
			e.target === e.currentTarget &&
			dragId === null &&
			!!editing?.dropCopy &&
			Array.from(e.dataTransfer.types ?? []).includes(COPY_DRAG_TYPE);
		return (
			<div className={mergeClasses(styles.card, styles.wrapCard)} onDragLeave={onDragLeave}>
				<div
					className={mergeClasses(styles.fill, styles.wrapFill)}
					role="toolbar"
					aria-label={label}
					{...arrowKeys}
					onDragOver={(e) => {
						if (!copyHere(e)) return;
						e.preventDefault();
						e.dataTransfer.dropEffect = "copy";
						setDropGap(commands.length);
					}}
					onDrop={(e) => {
						if (!copyHere(e)) return;
						e.preventDefault();
						editing!.dropCopy!(commands.length, e.dataTransfer);
						setDropGap(null);
					}}
				>
					{slots}
				</div>
			</div>
		);
	}
	return (
		<div
			className={mergeClasses(
				styles.card,
				compact && styles.compact,
				header && styles.headerCard,
			)}
			onDragLeave={onDragLeave}
		>
			{/* Remounted when the order changes: Overflow measures items once, so a reordered bar
			    would keep the old ones under ⋮. */}
			<Overflow key={commands.map((c) => c.entry.id).join("|")} padding={compact ? 32 : 48}>
				<div
					className={mergeClasses(styles.fill, header && styles.headerFill)}
					role="toolbar"
					aria-label={label}
					{...arrowKeys}
				>
					{commands.map((c, i) => (
						<OverflowItem
							key={c.entry.id}
							id={c.entry.id}
							// The command chosen in CBS stays in view.
							priority={c.selected ? 2 : 1}
						>
							{slots[i]}
						</OverflowItem>
					))}
					<MoreCommands commands={commands} compact={compact} header={header} />
				</div>
			</Overflow>
		</div>
	);
}

/**
 * A command on the bar, with Simulate's editing around it: the insert marker before it (and
 * after the last), the drop line while a command is dragged, and its context menu. Passes its
 * ref on: Fluent's Overflow measures it.
 */
const BarSlot = forwardRef<
	HTMLSpanElement,
	{
		command: BarCommandProps;
		index: number;
		last: boolean;
		compact?: boolean;
		header?: boolean;
		editing: BarEditing | null;
		drag: DragState;
	}
>(function BarSlot({ command, index, last, compact, header, editing, drag }, ref) {
	const styles = useStyles();
	const { entry } = command;
	const movable = !!editing && editing.canMove(entry);
	const dragging = drag.dragId !== null;
	// The gap the pointer is nearest: before this command, or after it.
	const gapAt = (e: React.DragEvent<HTMLSpanElement>) => {
		const rect = e.currentTarget.getBoundingClientRect();
		return e.clientX < rect.left + rect.width / 2 ? index : index + 1;
	};
	// A button from Solution elements, to copy here (#303).
	const copying = (e: React.DragEvent) =>
		!dragging &&
		!!editing?.dropCopy &&
		Array.from(e.dataTransfer.types ?? []).includes(COPY_DRAG_TYPE);
	const onDragOver = (e: React.DragEvent<HTMLSpanElement>) => {
		const copy = copying(e);
		if (!editing || (!dragging && !copy)) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = copy ? "copy" : "move";
		const gap = gapAt(e);
		if (gap !== drag.dropGap) drag.setDropGap(gap);
	};
	const onDrop = (e: React.DragEvent<HTMLSpanElement>) => {
		if (copying(e)) {
			e.preventDefault();
			editing!.dropCopy!(gapAt(e), e.dataTransfer);
			drag.setDropGap(null);
			return;
		}
		const id = drag.dragId ?? (e.dataTransfer.getData(DRAG_TYPE) || null);
		if (!editing || id === null) return;
		e.preventDefault();
		// Where it was dropped, not the last line drawn: a render may not have caught up.
		editing.moveTo(id, gapAt(e));
		drag.setDragId(null);
		drag.setDropGap(null);
	};
	const button = (
		<BarCommand
			{...command}
			compact={compact}
			header={header}
			draggable={movable || undefined}
			aria-keyshortcuts={movable ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
			onDragStart={
				movable
					? (e: React.DragEvent<HTMLButtonElement>) => {
							e.dataTransfer.effectAllowed = "move";
							e.dataTransfer.setData(DRAG_TYPE, entry.id);
							// After dragstart: Chromium can end a drag whose page changes during it
							// (the insert markers go while dragging).
							setTimeout(() => drag.setDragId(entry.id), 0);
						}
					: undefined
			}
			onDragEnd={
				movable
					? () => {
							drag.setDragId(null);
							drag.setDropGap(null);
						}
					: undefined
			}
			onKeyDown={
				movable
					? (e: React.KeyboardEvent<HTMLButtonElement>) => {
							if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight"))
								return;
							e.preventDefault();
							e.stopPropagation();
							editing!.moveBy(entry.id, e.key === "ArrowLeft" ? "earlier" : "later");
						}
					: undefined
			}
		/>
	);
	return (
		<span ref={ref} className={styles.slot} onDragOver={onDragOver} onDrop={onDrop}>
			{editing && !dragging && (
				<InsertMarker
					gap={index}
					edge={index === 0 ? "start" : undefined}
					editing={editing}
				/>
			)}
			{drag.dropGap === index && <span className={styles.dropLine} data-drop-gap={index} />}
			{editing?.contextMenu && entry.kind === "classic" ? (
				// The surface's own menu (the command designer's full button menu).
				<span
					className={styles.slot}
					onContextMenu={(e) => {
						e.preventDefault();
						editing.contextMenu!(
							entry,
							index,
							e.currentTarget.firstElementChild as HTMLElement,
						);
					}}
				>
					{button}
				</span>
			) : editing && entry.kind === "classic" ? (
				<Menu openOnContext>
					<MenuTrigger disableButtonEnhancement>{button}</MenuTrigger>
					<MenuPopover>
						<MenuList>
							<MenuItem onClick={() => editing.insertAt(index)}>
								Add a button before
							</MenuItem>
							<MenuItem onClick={() => editing.insertAt(index + 1)}>
								Add a button after
							</MenuItem>
							{movable && (
								<>
									<MenuItem
										disabled={!editing.canMoveBy(entry.id, "earlier")}
										secondaryContent="Alt+←"
										onClick={() => editing.moveBy(entry.id, "earlier")}
									>
										Move earlier
									</MenuItem>
									<MenuItem
										disabled={!editing.canMoveBy(entry.id, "later")}
										secondaryContent="Alt+→"
										onClick={() => editing.moveBy(entry.id, "later")}
									>
										Move later
									</MenuItem>
								</>
							)}
						</MenuList>
					</MenuPopover>
				</Menu>
			) : (
				button
			)}
			{last && editing && !dragging && (
				<InsertMarker gap={index + 1} edge="end" editing={editing} />
			)}
			{last && drag.dropGap === index + 1 && (
				<span
					className={mergeClasses(styles.dropLine, styles.dropLineEnd)}
					data-drop-gap={index + 1}
				/>
			)}
		</span>
	);
});

/**
 * A "+" between two commands, shown on hover, that adds a button there. Mouse only: the
 * keyboard gets the same through a command's context menu (Shift+F10).
 */
function InsertMarker({
	gap,
	edge,
	editing,
}: {
	gap: number;
	edge?: "start" | "end";
	editing: BarEditing;
}) {
	const styles = useStyles();
	return (
		// a mouse shortcut; the context menu's Add a button before / after is the keyboard's way
		<span
			aria-hidden="true"
			data-insert-gap={gap}
			title="Add a button here"
			className={mergeClasses(
				styles.marker,
				edge === "start" && styles.markerStart,
				edge === "end" && styles.markerEnd,
			)}
			onClick={(e) => {
				e.stopPropagation();
				editing.insertAt(gap);
			}}
		>
			<span className={styles.markerLine} />
			<span className={styles.markerPlus}>
				<AddRegular fontSize={10} />
			</span>
		</span>
	);
}

type NativeButtonProps = Pick<
	React.ButtonHTMLAttributes<HTMLButtonElement>,
	"draggable" | "onDragStart" | "onDragEnd" | "onKeyDown" | "aria-keyshortcuts" | "onContextMenu"
>;

/** The header's own buttons, drawn with Unified Interface's icons. */
const SYSTEM_ICONS: Partial<Record<string, React.ReactElement>> = {
	Assistant: <LightbulbRegular fontSize={20} />,
	CreateNewRecord: <AddRegular fontSize={20} />,
	Settings: <SettingsRegular fontSize={20} />,
	Help: <QuestionRegular fontSize={20} />,
	CommandChecker: <BugRegular fontSize={20} />,
};

/** One command, as Dynamics 365 draws it. */
const BarCommand = forwardRef<
	HTMLButtonElement,
	BarCommandProps & { compact?: boolean; header?: boolean } & NativeButtonProps
>(function BarCommand(
	{ entry, text, reason, selected, mine, onChoose, compact, header, ...native },
	ref,
) {
	const styles = useStyles();
	const v = entry.verdict.outcome;
	// A flyout shows its chevron, menu filled when opened (Run Report) too; a split button its
	// action and, apart, its menu's chevron (Email a Link with no rows), when it's drawn split.
	const menu = entry.drawn === "flyout" || entry.drawn === "split";
	const split = entry.drawn === "split";
	return (
		// eslint-disable-next-line no-restricted-syntax, jsx-a11y/role-supports-aria-props -- drawn as Dynamics 365 draws it; aria-description (ARIA 1.3) is read by Chromium
		<button
			{...native}
			ref={ref}
			type="button"
			data-simulated={entry.id}
			aria-disabled={entry.kind === "system" || undefined}
			aria-current={selected || undefined}
			aria-description={
				reason ?? (entry.kind === "system" ? "Added by Unified Interface" : undefined)
			}
			title={reason ? `${text}\n\n${reason}` : text}
			className={mergeClasses(
				styles.command,
				compact && styles.compactCommand,
				header && styles.headerCommand,
				entry.kind === "system" && styles.system,
				v === "unknown" && (header ? styles.headerUnknown : styles.unknown),
				v === false && (header ? styles.headerHidden : styles.hidden),
				mine && styles.mine,
				selected && (header ? styles.headerSelected : styles.selected),
			)}
			onClick={entry.kind === "system" ? undefined : onChoose}
		>
			{header ? (
				// The header shows icons only: the label is the button's name and tooltip.
				<>
					<span className={styles.headerIcon} aria-hidden="true">
						{entry.kind === "classic" ? (
							<RibbonButtonIcon button={entry.button} size={20} onDark />
						) : entry.kind === "system" ? (
							(SYSTEM_ICONS[entry.id] ?? <AddRegular fontSize={20} />)
						) : hasModernIcon(entry) ? (
							<ModernCommandIcon
								webResource={entry.command.iconWebResourceName}
								fontIcon={entry.command.fontIcon}
								size={20}
								onDark
							/>
						) : (
							<AddRegular fontSize={20} />
						)}
					</span>
					<span className={styles.srOnly}>{text}</span>
				</>
			) : (
				<>
					{entry.kind === "classic" && (
						<span className={styles.icon}>
							<RibbonButtonIcon button={entry.button} size={16} light />
						</span>
					)}
					{hasModernIcon(entry) && (
						<span className={styles.icon}>
							<ModernCommandIcon
								webResource={entry.command.iconWebResourceName}
								fontIcon={entry.command.fontIcon}
								size={16}
								light
							/>
						</span>
					)}
					<span className={styles.label}>{text}</span>
					{menu && split && <span className={styles.splitDivider} aria-hidden="true" />}
					{menu && <ChevronDownRegular fontSize={12} className={styles.chevron} />}
				</>
			)}
		</button>
	);
});

/** A modern command with an icon of its own (#369): an SVG web resource or a font icon. */
function hasModernIcon(
	entry: SimulatedEntry,
): entry is Extract<SimulatedEntry, { kind: "modern" }> {
	return (
		entry.kind === "modern" &&
		!!(entry.command.iconWebResourceName?.trim() || entry.command.fontIcon?.trim())
	);
}

/** ⋮: the commands that didn't fit, in the bar's order. */
function MoreCommands({
	commands,
	compact,
	header,
}: {
	commands: BarCommandProps[];
	compact?: boolean;
	header?: boolean;
}) {
	const styles = useStyles();
	const { ref, isOverflowing, overflowCount } = useOverflowMenu<HTMLButtonElement>();
	if (!isOverflowing) return null;
	return (
		<Menu>
			<MenuTrigger disableButtonEnhancement>
				{/* eslint-disable-next-line no-restricted-syntax -- drawn as Dynamics 365 draws it */}
				<button
					ref={ref}
					type="button"
					aria-haspopup="menu"
					aria-label={`More commands (${overflowCount})`}
					title="More commands"
					className={mergeClasses(
						styles.more,
						compact && styles.compactMore,
						header && styles.headerMore,
					)}
				>
					<MoreVerticalRegular fontSize={compact ? 16 : 20} />
				</button>
			</MenuTrigger>
			<MenuPopover>
				<MenuList>
					{commands.map((c) => (
						<MoreItem key={c.entry.id} {...c} />
					))}
				</MenuList>
			</MenuPopover>
		</Menu>
	);
}

function MoreItem({ entry, text, reason, onChoose }: BarCommandProps) {
	const styles = useStyles();
	const visible = useIsOverflowItemVisible(entry.id);
	if (visible) return null;
	return (
		<MenuItem
			data-simulated-overflow={entry.id}
			disabled={entry.kind === "system"}
			icon={
				entry.kind === "classic" ? (
					<RibbonButtonIcon button={entry.button} size={16} light />
				) : hasModernIcon(entry) ? (
					<ModernCommandIcon
						webResource={entry.command.iconWebResourceName}
						fontIcon={entry.command.fontIcon}
						size={16}
						light
					/>
				) : undefined
			}
			secondaryContent={
				entry.verdict.outcome === "unknown"
					? "Can't tell"
					: entry.verdict.outcome === false
						? "Hidden"
						: undefined
			}
			className={entry.verdict.outcome === false ? styles.hiddenItem : undefined}
			aria-description={reason}
			onClick={entry.kind === "system" ? undefined : onChoose}
		>
			{text}
		</MenuItem>
	);
}
