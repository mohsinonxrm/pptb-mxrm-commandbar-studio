import { useEffect, useMemo, useRef, useState } from "react";
import {
	Badge,
	Button,
	Caption1,
	Menu,
	MenuItem,
	MenuItemRadio,
	MenuList,
	MenuPopover,
	MenuTrigger,
	SearchBox,
	Text,
	Toolbar,
	ToolbarButton,
	Tooltip,
	Tree,
	TreeItem,
	TreeItemLayout,
	makeStyles,
	mergeClasses,
	tokens,
	type TreeOpenChangeData,
} from "@fluentui/react-components";
import {
	AddRegular,
	ArrowSwapRegular,
	ChevronDownRegular,
	CopyRegular,
	DeleteRegular,
	EyeOffRegular,
	EyeRegular,
	MoreHorizontalRegular,
} from "@fluentui/react-icons";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useUIStore } from "@/store/uiStore";
import { useModernLocation } from "@/hooks/useModernCommands";
import { useModernCommandActions } from "@/hooks/useModernCommandActions";
import { useDisplayText } from "@/hooks/useDisplayText";
import { designerBar, type BarInput, type SimulatedEntry } from "@/services/uciPreview/bar";
import { flattenModernTree } from "@/services/modernCommands";
import { entryReason } from "@/utils/simulation";
import { canDeleteControl, isGlobalOobReadOnly } from "@/utils/ribbonProvenance";
import { GLOBAL_NEW_GROUP_ID, newButtonBlockedReason } from "@/utils/globalTab";
import { LOCATION_INFO } from "@/constants/locationInfo";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { ButtonContextMenu, type ButtonMenuTarget } from "@/components/shared/ButtonContextMenu";
import { useButtonActions } from "@/hooks/useButtonActions";
import { D365CommandBar, type BarCommandProps } from "../simulate/D365CommandBar";
import { BarEditingContext, type BarEditing } from "../simulate/barEditing";
import {
	barEditing,
	chooseEntry,
	isMine,
	useEntryText,
	useIsSelectedEntry,
} from "../simulate/barCommands";
import { LOCATION_ORDER, useSelectLocation } from "@/hooks/useSelectLocation";
import { openNewModernCommand, useModernCreateBlocker } from "@/hooks/useNewModernCommand";
import type { ModernCommand, ModernCommandNode } from "@/types/modernCommand";
import type { RibbonButton, RibbonLocation } from "@/types/ribbon";

/**
 * Edit's command designer (#303), laid out like the Power Apps command designer: a toolbar (New,
 * Duplicate, Hide, Delete, Switch command bar), the location's commands as a searchable list on
 * the left, and the whole bar in the middle, in Unified Interface's order, wrapped onto rows, as
 * Simulate draws it. The ones that aren't on the bar (hidden, switched off) stay, struck through.
 * Commands are added and moved on the bar as in Simulate (#191 C5); Properties is on the right.
 */

const useStyles = makeStyles({
	root: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalS, minWidth: 0 },
	toolbar: {
		flexWrap: "wrap",
		borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
		paddingBottom: tokens.spacingVerticalXS,
	},
	spacer: { flex: "1 1 auto" },
	body: {
		display: "grid",
		gridTemplateColumns: "minmax(200px, 280px) minmax(0, 1fr)",
		gap: tokens.spacingHorizontalM,
		alignItems: "start",
		"@media (max-width: 900px)": { gridTemplateColumns: "minmax(0, 1fr)" },
	},
	list: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalXS,
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		padding: tokens.spacingVerticalS,
		minWidth: 0,
	},
	tree: { maxHeight: "min(60vh, 560px)", overflowY: "auto", overflowX: "hidden" },
	barArea: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalS,
		padding: tokens.spacingVerticalM,
		backgroundColor: tokens.colorNeutralBackground3,
		borderRadius: tokens.borderRadiusMedium,
		minWidth: 0,
	},
	muted: { color: tokens.colorNeutralForeground3 },
	label: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	offBar: { textDecoration: "line-through", color: tokens.colorNeutralForeground3 },
	selected: { backgroundColor: tokens.colorNeutralBackground1Selected },
	empty: { padding: tokens.spacingVerticalS, color: tokens.colorNeutralForeground3 },
});

export function CommandDesigner({ location }: { location: RibbonLocation }) {
	const styles = useStyles();
	const ribbon = useRibbonStore((s) => s.ribbons[location]);
	const modern = useModernLocation(location);
	const appFilter = useModernCommandStore((s) => s.appFilter);
	const input = useMemo<BarInput>(
		() => ({
			tabs: ribbon?.tabs ?? [],
			modern: modern.nodes.map((n) => n.command),
			overrides: modern.overrides,
			allApps: appFilter === "all",
		}),
		[ribbon, modern, appFilter],
	);
	const entries = useMemo(
		() => designerBar(input, location === "Application"),
		[input, location],
	);
	const textOf = useEntryText(location);
	const isSelected = useIsSelectedEntry();
	const commands: BarCommandProps[] = entries.map((e) => ({
		entry: e,
		text: textOf(e),
		reason: entryReason(e),
		selected: isSelected(e),
		mine: isMine(e),
		onChoose: () => chooseEntry(location, e),
	}));
	const editing = barEditing({ location, listed: entries, input, textOf, copies: true });
	const selected = entries.find(isSelected);
	// A menu's item selected (in the list, or the menu panel below the bar).
	const selectedButtonId = useSelectionStore((s) => s.selectedButtonId);
	const selectedModernId = useModernCommandStore((s) => s.selectedCommandId);
	const menuItem = selected
		? undefined
		: selectedButtonId
			? entries.find(
					(e) =>
						e.kind === "classic" &&
						(e.button.menu?.sections ?? []).some((sec) =>
							sec.controls.some((c) => c.id === selectedButtonId),
						),
				)
				? ({ kind: "classic" } as const)
				: undefined
			: selectedModernId
				? flattenModernTree(modern.nodes).find((c) => c.id === selectedModernId)
				: undefined;
	const label = `${LOCATION_INFO[location].label} command bar`;

	return (
		<section className={styles.root} aria-label="Command designer">
			<DesignerToolbar
				location={location}
				entries={entries}
				selected={selected}
				menuItem={menuItem}
				editing={editing}
				textOf={textOf}
			/>
			<div className={styles.body}>
				<CommandsList
					location={location}
					entries={entries}
					nodes={modern.nodes}
					textOf={textOf}
				/>
				<div className={styles.barArea}>
					{entries.length === 0 && (
						<Text className={styles.empty}>
							This command bar has no commands yet. Use New to add one.
						</Text>
					)}
					<BarEditingContext.Provider value={editing}>
						<D365CommandBar label={label} commands={commands} wrap />
					</BarEditingContext.Provider>
					<Caption1 className={styles.muted}>
						In Unified Interface&apos;s order. Struck-through commands aren&apos;t on
						the bar (hidden or switched off). Drag a button, or use Alt+← and Alt+→, to
						move it; point between two commands and choose + to add one there.
						{location === "Application"
							? " The global command bar shows GlobalTab's buttons; yours go in its New group."
							: ""}
					</Caption1>
				</div>
			</div>
		</section>
	);
}

// ── Toolbar ─────────────────────────────────────────────────────────────────

function DesignerToolbar({
	location,
	entries,
	selected,
	menuItem,
	editing,
	textOf,
}: {
	location: RibbonLocation;
	entries: SimulatedEntry[];
	selected?: SimulatedEntry;
	/** A menu's item is selected: a classic one, or the modern command. */
	menuItem?: { kind: "classic" } | ModernCommand;
	editing: BarEditing;
	textOf: (e: SimulatedEntry) => string;
}) {
	const styles = useStyles();
	const ribbon = useRibbonStore((s) => s.ribbons[location]);
	const selectLocation = useSelectLocation();
	const modernBlocker = useModernCreateBlocker();
	const modernStatus = useModernCommandStore((s) => s.status);
	const openNewButton = useUIStore((s) => s.openNewButton);

	// A new button goes after the selected command, or at the end of the bar. Where no Sequence
	// puts it there (after Microsoft's Tools on the global bar, after a modern command that names
	// no group), it goes last in a group: the selected button's, else the first one shown (on
	// the global bar, its New group).
	const newButton = () => {
		const at = selected ? entries.indexOf(selected) + 1 : entries.length;
		if (entries.length > 0 && editing.insertAt(at, { quiet: true })) return;
		const firstShown = [...(ribbon?.tabs ?? [])]
			.filter((t) => !t.hidden)
			.sort((a, b) => a.sequence - b.sequence)
			.flatMap((t) => [...t.groups].sort((a, b) => a.sequence - b.sequence))
			.find((g) => !g.hidden)?.id;
		const groupId =
			location === "Application"
				? GLOBAL_NEW_GROUP_ID
				: selected?.kind === "classic" && !selected.offBar
					? selected.groupId
					: firstShown;
		const asked = selected ? `right after “${textOf(selected)}”` : "at the end of the bar";
		if (groupId)
			openNewButton(groupId, {
				where:
					location === "Application"
						? `last in the global command bar's New group (no Sequence puts it ${asked})`
						: `last in its group (no Sequence puts it ${asked})`,
			});
		else useUIStore.getState().announce("This location has no group to add a button to.");
	};

	return (
		<Toolbar aria-label="Command designer" size="small" className={styles.toolbar}>
			<Menu>
				<MenuTrigger disableButtonEnhancement>
					<ToolbarButton icon={<AddRegular />}>
						New <ChevronDownRegular fontSize={12} />
					</ToolbarButton>
				</MenuTrigger>
				<MenuPopover>
					<MenuList>
						<MenuItem onClick={newButton}>
							Button{selected ? " (after the selected command)" : ""}
						</MenuItem>
						{modernStatus !== "idle" && (
							<MenuItem
								disabled={!!modernBlocker}
								secondaryContent={modernBlocker ?? undefined}
								onClick={openNewModernCommand}
							>
								Modern command (JavaScript)
							</MenuItem>
						)}
					</MenuList>
				</MenuPopover>
			</Menu>
			{selected?.kind === "classic" ? (
				<ClassicActions location={location} entry={selected} />
			) : selected?.kind === "modern" ? (
				<ModernActions command={selected.command} />
			) : menuItem && "id" in menuItem ? (
				<ModernActions command={menuItem} />
			) : menuItem ? (
				<SelectionActions reason="A menu item: change it in its menu, below the bar" />
			) : (
				<SelectionActions />
			)}
			<span className={styles.spacer} />
			<Menu
				checkedValues={{ location: [location] }}
				onCheckedValueChange={(_, d) => selectLocation(d.checkedItems[0] as RibbonLocation)}
			>
				<MenuTrigger disableButtonEnhancement>
					<ToolbarButton icon={<ArrowSwapRegular />}>
						Switch command bar <ChevronDownRegular fontSize={12} />
					</ToolbarButton>
				</MenuTrigger>
				<MenuPopover>
					<MenuList>
						{LOCATION_ORDER.map((loc) => (
							<MenuItemRadio key={loc} name="location" value={loc}>
								{LOCATION_INFO[loc].label}
							</MenuItemRadio>
						))}
					</MenuList>
				</MenuPopover>
			</Menu>
		</Toolbar>
	);
}

/** Duplicate, Hide and Delete with nothing on the bar selected: off, and saying why. */
function SelectionActions({ reason }: { reason?: string }) {
	const why = reason ?? "Select a command on the bar or in the list first";
	return (
		<>
			<ToolAction icon={<CopyRegular />} label="Duplicate" blocked={why} />
			<ToolAction icon={<EyeOffRegular />} label="Hide" blocked={why} />
			<ToolAction icon={<DeleteRegular />} label="Delete" blocked={why} />
		</>
	);
}

/** A toolbar button that's off with a reason, which its tooltip gives. */
function ToolAction({
	icon,
	label,
	blocked,
	onClick,
}: {
	icon: React.ReactElement;
	label: string;
	blocked?: string | null;
	onClick?: () => void;
}) {
	return (
		<Tooltip content={blocked || label} relationship="description">
			<ToolbarButton
				icon={icon}
				disabledFocusable={!!blocked}
				onClick={blocked ? undefined : onClick}
			>
				{label}
			</ToolbarButton>
		</Tooltip>
	);
}

function ClassicActions({
	location,
	entry,
}: {
	location: RibbonLocation;
	entry: Extract<SimulatedEntry, { kind: "classic" }>;
}) {
	const baseline = useRibbonStore((s) => s.baseline[location]);
	const duplicateButton = useRibbonStore((s) => s.duplicateButton);
	const announce = useUIStore((s) => s.announce);
	const actions = useButtonActions(location);
	const { button, tabId, groupId } = entry;
	const ref = { tabId, groupId, button };
	const locked = isGlobalOobReadOnly(location, tabId, button)
		? "Microsoft's global command bar buttons can't be changed"
		: null;
	const hiddenItself = button.hidden;
	const containerHidden = entry.offBar === "hiddenContainer";
	return (
		<>
			<ToolAction
				icon={<CopyRegular />}
				label="Duplicate"
				blocked={locked ?? newButtonBlockedReason(location, tabId, groupId)}
				onClick={() => {
					duplicateButton(location, tabId, groupId, button.id);
					announce("Button duplicated");
				}}
			/>
			<ToolAction
				icon={hiddenItself ? <EyeRegular /> : <EyeOffRegular />}
				label={hiddenItself ? "Show" : "Hide"}
				blocked={
					locked ??
					(containerHidden && !hiddenItself
						? "Its tab or group is hidden: show that in the Structure pane"
						: null)
				}
				onClick={() => (hiddenItself ? actions.show(ref) : actions.hide(ref))}
			/>
			<ToolAction
				icon={<DeleteRegular />}
				label="Delete"
				blocked={
					locked ??
					(baseline && !canDeleteControl(button, baseline)
						? "It isn't yours, so it can't be deleted: hide it instead"
						: null)
				}
				onClick={() => actions.requestDelete(ref)}
			/>
			{actions.dialogs}
		</>
	);
}

function ModernActions({ command }: { command: ModernCommand }) {
	const actions = useModernCommandActions(command);
	const [confirming, setConfirming] = useState(false);
	const readOnly = actions.writable
		? actions.editability.editable
			? null
			: (actions.editability.reason ?? "This command is read-only here")
		: "Choose an unmanaged solution to change it";
	return (
		<>
			<ToolAction
				icon={<CopyRegular />}
				label="Duplicate"
				blocked="Duplicate copies classic buttons; add a modern command with New"
			/>
			<ToolAction
				icon={command.hidden ? <EyeRegular /> : <EyeOffRegular />}
				label={command.hidden ? "Show" : "Hide"}
				blocked={actions.canToggleHidden ? null : readOnly}
				onClick={actions.toggleHidden}
			/>
			<ToolAction
				icon={<DeleteRegular />}
				label="Delete"
				blocked={
					actions.canEdit
						? null
						: actions.canCustomise
							? "It isn't yours, so it can't be deleted: hide it instead"
							: readOnly
				}
				onClick={() => setConfirming(true)}
			/>
			<ConfirmDialog
				open={confirming}
				title={`Delete ${command.label}?`}
				confirmLabel="Delete command"
				destructive
				onCancel={() => setConfirming(false)}
				onConfirm={() => {
					setConfirming(false);
					actions.remove();
				}}
			>
				{command.pending === "create"
					? "It's removed from your unpublished changes"
					: "Publish deletes it from Dataverse"}
				. Undo brings it back until then.
			</ConfirmDialog>
		</>
	);
}

// ── Commands list ───────────────────────────────────────────────────────────

const isOwnEvent = (e: React.SyntheticEvent) => e.target === e.currentTarget;
const isMenuKey = (e: React.KeyboardEvent) =>
	e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");

interface Row {
	key: string;
	text: string;
	id: string;
	offBar?: string;
	mine: boolean;
	/** A classic control: its icon, and its menu. */
	button?: RibbonButton;
	modern?: boolean;
	choose: () => void;
	/** Its menu's items. */
	children: Row[];
	/** The entry on the bar it is, or is an item of. */
	top: SimulatedEntry;
}

function modernItems(node: ModernCommandNode | undefined): ModernCommand[] {
	// A menu's items sit in its group; the group itself isn't drawn.
	return (node?.children ?? []).flatMap((c) =>
		c.command.type === "group" ? modernItems(c) : [c.command],
	);
}

/**
 * The location's commands in the bar's order (#303), like the command designer's Commands list:
 * searchable, menus opening to their items, synced with the selection. A classic button's menu
 * (right-click, Shift+F10 or ⋯) is the canvas's.
 */
function CommandsList({
	location,
	entries,
	nodes,
	textOf,
}: {
	location: RibbonLocation;
	entries: SimulatedEntry[];
	nodes: ModernCommandNode[];
	textOf: (e: SimulatedEntry) => string;
}) {
	const styles = useStyles();
	const captionOf = useDisplayText();
	const locLabels = useRibbonStore((s) => s.locLabels);
	const tabs = useRibbonStore((s) => s.ribbons[location]?.tabs);
	const selectedButtonId = useSelectionStore((s) => s.selectedButtonId);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const selectedModernId = useModernCommandStore((s) => s.selectedCommandId);
	const selectCommand = useModernCommandStore((s) => s.selectCommand);
	const [filter, setFilter] = useState("");
	const [openItems, setOpenItems] = useState<Set<string>>(new Set());
	const [menu, setMenu] = useState<ButtonMenuTarget | null>(null);
	// Kept when the menu closes: its Delete and Hide dialogs outlive it (#303 review).
	const [menuTabId, setMenuTabId] = useState<string | null>(null);
	const treeRef = useRef<HTMLDivElement>(null);

	const rows = useMemo<Row[]>(() => {
		const itemText = (b: RibbonButton) =>
			captionOf(b.label, locLabels, undefined, b.source?.labelToken) || b.id;
		return entries
			.filter((e) => e.kind !== "system")
			.map((e): Row => {
				const base = {
					text: textOf(e),
					offBar: entryReason(e),
					mine: isMine(e),
					top: e,
				};
				if (e.kind === "classic") {
					const items = (e.button.menu?.sections ?? [])
						.slice()
						.sort((a, b) => a.sequence - b.sequence)
						.flatMap((s) => [...s.controls].sort((a, b) => a.sequence - b.sequence));
					return {
						...base,
						key: `c:${e.id}`,
						id: e.button.id,
						button: e.button,
						choose: () =>
							selectButtonInContext(location, e.tabId, e.groupId, e.button.id),
						children: items.map((item) => ({
							key: `c:${e.id}/${item.id}`,
							text: itemText(item),
							id: item.id,
							...(item.hidden ? { offBar: "Hidden" } : {}),
							mine: item.origin === "unmanaged",
							button: item,
							choose: () =>
								selectButtonInContext(location, e.tabId, e.groupId, item.id),
							children: [],
							top: e,
						})),
					};
				}
				// Modern (system items were left out above).
				const m = e as Extract<SimulatedEntry, { kind: "modern" }>;
				const node = nodes.find((n) => n.command.id === m.command.id);
				return {
					...base,
					key: `m:${m.command.id}`,
					id: m.command.uniqueName,
					modern: true,
					choose: () => selectCommand(m.command.id),
					children: modernItems(node).map((c) => ({
						key: `m:${c.id}`,
						text: c.label || c.uniqueName,
						id: c.uniqueName,
						...(c.hidden ? { offBar: "Hidden" } : {}),
						mine: !c.managed,
						modern: true,
						choose: () => selectCommand(c.id),
						children: [],
						top: m,
					})),
				};
			});
	}, [
		entries,
		nodes,
		textOf,
		captionOf,
		locLabels,
		location,
		selectButtonInContext,
		selectCommand,
	]);

	const selectedKey = (() => {
		for (const r of rows)
			for (const x of [r, ...r.children]) {
				if (x.modern ? false : x.button?.id === selectedButtonId && selectedButtonId)
					return x.key;
				if (x.modern && !selectedButtonId && x.key === `m:${selectedModernId}`)
					return x.key;
			}
		return null;
	})();

	// The selected item's menu is opened, and it's scrolled to.
	useEffect(() => {
		if (!selectedKey) return;
		const parent = rows.find((r) => r.children.some((c) => c.key === selectedKey));
		if (parent)
			setOpenItems((prev) => (prev.has(parent.key) ? prev : new Set([...prev, parent.key])));
		requestAnimationFrame(() =>
			[...(treeRef.current?.querySelectorAll<HTMLElement>("[data-command-key]") ?? [])]
				.find((n) => n.dataset.commandKey === selectedKey)
				?.scrollIntoView?.({ block: "nearest" }),
		);
		// Only when the selection changes.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [selectedKey]);

	const q = filter.trim().toLowerCase();
	const hit = (r: Row) => r.text.toLowerCase().includes(q) || r.id.toLowerCase().includes(q);
	const shown = q
		? rows
				.map((r) =>
					hit(r)
						? r
						: { ...r, children: r.children.filter(hit), filtered: true as const },
				)
				.filter((r) => hit(r) || r.children.length > 0)
		: rows;
	const open = q
		? new Set(shown.filter((r) => r.children.some(hit)).map((r) => r.key))
		: openItems;

	const onOpenChange = (_: unknown, d: TreeOpenChangeData) => {
		if (q) return;
		const next = new Set(openItems);
		if (d.open) next.add(String(d.value));
		else next.delete(String(d.value));
		setOpenItems(next);
	};

	const openMenu = (r: Row, anchor: HTMLElement) => {
		const e = r.top;
		if (e.kind !== "classic" || r.button !== e.button) return;
		setMenuTabId(e.tabId);
		setMenu({ button: e.button, groupId: e.groupId, anchor });
	};
	const menuTab = tabs?.find((t) => t.id === menuTabId) ?? tabs?.[0];

	const renderRow = (r: Row, depth: number) => {
		const selected = r.key === selectedKey;
		const hasMenu = depth === 0 && r.top.kind === "classic" && r.button === r.top.button;
		return (
			<TreeItem
				key={r.key}
				value={r.key}
				itemType={r.children.length > 0 ? "branch" : "leaf"}
				aria-selected={selected}
				aria-description={[r.id, r.offBar].filter(Boolean).join(". ")}
				data-command-key={r.key}
				onClick={(e: React.MouseEvent) => {
					// The item's own row, not one of its menu's.
					if ((e.target as HTMLElement).closest('[role="treeitem"]') !== e.currentTarget)
						return;
					r.choose();
				}}
				onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
					if (!isOwnEvent(e) || !hasMenu || !isMenuKey(e)) return;
					e.preventDefault();
					r.choose();
					openMenu(r, e.currentTarget);
				}}
				onContextMenu={(e: React.MouseEvent<HTMLDivElement>) => {
					if (!hasMenu) return;
					if ((e.target as HTMLElement).closest('[role="treeitem"]') !== e.currentTarget)
						return;
					e.preventDefault();
					r.choose();
					openMenu(r, e.currentTarget);
				}}
			>
				<TreeItemLayout
					className={selected ? styles.selected : undefined}
					iconBefore={
						r.button ? <RibbonButtonIcon button={r.button} size={16} /> : undefined
					}
					aside={
						<>
							{r.offBar && (
								<Tooltip content={r.offBar} relationship="label">
									<Badge size="small" appearance="outline" color="subtle">
										Hidden
									</Badge>
								</Tooltip>
							)}
							{r.modern && depth === 0 && (
								<Badge size="small" appearance="tint" color="important">
									Modern
								</Badge>
							)}
						</>
					}
					actions={
						hasMenu ? (
							<Button
								appearance="subtle"
								size="small"
								icon={<MoreHorizontalRegular />}
								aria-label={`Actions for ${r.text}`}
								onClick={(e) => {
									e.stopPropagation();
									r.choose();
									openMenu(r, e.currentTarget);
								}}
							/>
						) : undefined
					}
				>
					<span
						className={mergeClasses(styles.label, r.offBar && styles.offBar)}
						title={r.text}
					>
						{r.text}
					</span>
					{r.mine && (
						<Tooltip content="Yours" relationship="label">
							<Badge
								size="extra-small"
								color="brand"
								style={{ marginLeft: tokens.spacingHorizontalXS }}
							/>
						</Tooltip>
					)}
				</TreeItemLayout>
				{r.children.length > 0 && <Tree>{r.children.map((c) => renderRow(c, 1))}</Tree>}
			</TreeItem>
		);
	};

	return (
		<div className={styles.list}>
			<Text weight="semibold">Commands</Text>
			<SearchBox
				size="small"
				placeholder="Search"
				aria-label="Search commands"
				value={filter}
				onChange={(_, d) => setFilter(d.value)}
			/>
			{shown.length === 0 ? (
				<Text size={200} className={styles.empty}>
					{q ? <>Nothing matches &ldquo;{filter.trim()}&rdquo;.</> : "No commands."}
				</Text>
			) : (
				<Tree
					ref={treeRef}
					size="small"
					aria-label="Commands"
					className={styles.tree}
					openItems={open}
					onOpenChange={onOpenChange}
				>
					{shown.map((r) => renderRow(r, 0))}
				</Tree>
			)}
			{menuTab && (
				<ButtonContextMenu
					location={location}
					tab={menuTab}
					target={menu}
					onClose={() => setMenu(null)}
				/>
			)}
		</div>
	);
}
