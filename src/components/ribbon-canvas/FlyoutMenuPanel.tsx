import { useMemo, useState, type ReactNode } from "react";
import { useDisplayText } from "@/hooks/useDisplayText";
import {
	makeStyles,
	tokens,
	Text,
	Badge,
	Button,
	Input,
	Select,
	Tooltip,
	Caption1,
	Menu,
	MenuItem,
	MenuList,
	MenuPopover,
	MenuTrigger,
} from "@fluentui/react-components";
import {
	AddRegular,
	DeleteRegular,
	EyeOffRegular,
	EyeRegular,
	ChevronDownRegular,
	ArrowMoveRegular,
} from "@fluentui/react-icons";
import { useSelectionStore } from "@/store/selectionStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import {
	groupControls,
	isDynamicMenuValue,
	isMenuKind,
	menuItemsOf,
	rootControlOf,
} from "@/utils/ribbonMenu";
import { canDeleteControl, isGlobalOobReadOnly } from "@/utils/ribbonProvenance";
import { newButtonIds } from "@/utils/idGenerator";
import { useModernAppNames, useModernLocation } from "@/hooks/useModernCommands";
import { overrideNote } from "@/services/modernCommands";
import { ClassicModernOverrideBadge } from "./modern/ClassicModernOverrideBadge";
import type { RibbonButton, RibbonLocation, RibbonMenuSection, RibbonTab } from "@/types/ribbon";
import { newButtonBlockedReason } from "@/utils/globalTab";
import { menuSectionsWritable } from "@/services/xmlGenerator";
import { plural } from "@/utils/plural";
import { controlMovePlan, type ControlDest } from "@/store/ribbonStore";
import {
	CONTROL_DRAG_TYPE,
	draggedControl,
	moveControlTo,
	type ControlAt,
} from "@/utils/controlMove";

const useStyles = makeStyles({
	root: {
		marginTop: tokens.spacingVerticalM,
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		backgroundColor: tokens.colorNeutralBackground1,
		maxWidth: "520px",
	},
	header: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalS,
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
		borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
	},
	spacer: { flex: 1 },
	body: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalS,
		padding: tokens.spacingHorizontalS,
	},
	section: {
		display: "flex",
		flexDirection: "column",
		gap: "2px",
	},
	sectionHeader: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalXS,
		padding: `2px ${tokens.spacingHorizontalXS}`,
		color: tokens.colorNeutralForeground3,
	},
	item: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalS,
		width: "100%",
		minHeight: "28px",
		padding: `0 ${tokens.spacingHorizontalS}`,
		border: "1px solid transparent",
		borderRadius: tokens.borderRadiusMedium,
		backgroundColor: "transparent",
		color: tokens.colorNeutralForeground1,
		cursor: "pointer",
		textAlign: "left",
		":hover": { backgroundColor: tokens.colorNeutralBackground3 },
		":focus-visible": { outline: `2px solid ${tokens.colorBrandStroke1}` },
	},
	itemSelected: {
		backgroundColor: tokens.colorBrandBackground2,
		border: `1px solid ${tokens.colorBrandStroke1}`,
	},
	itemHidden: { opacity: 0.45, textDecoration: "line-through" },
	itemRow: { display: "flex", alignItems: "center", gap: "2px" },
	nested: {
		marginLeft: tokens.spacingHorizontalL,
		paddingLeft: tokens.spacingHorizontalS,
		borderLeft: `1px dashed ${tokens.colorNeutralStroke2}`,
	},
	empty: { padding: `2px ${tokens.spacingHorizontalS}`, color: tokens.colorNeutralForeground3 },
	/** Where a dragged item will go (#350). */
	dropLine: {
		height: "2px",
		margin: "0 4px",
		borderRadius: "1px",
		backgroundColor: tokens.colorBrandStroke1,
	},
});

interface FlyoutMenuPanelProps {
	tab: RibbonTab;
	location: RibbonLocation;
}

/**
 * The menu of the selected flyout / split button (#27), shown under the
 * canvas: its sections and items, which can be selected (the properties pane
 * then edits the item), added, hidden and deleted. Sections can be added,
 * renamed or removed on a new menu, and on an existing one the publish writes
 * whole (#326): Microsoft's or another solution's static menu (as an override,
 * #112), or your own flyout whose items are all yours.
 */
export function FlyoutMenuPanel({ tab, location }: FlyoutMenuPanelProps) {
	const styles = useStyles();
	const selectedButtonId = useSelectionStore((s) => s.selectedButtonId);
	const selectedGroupId = useSelectionStore((s) => s.selectedGroupId);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const baseline = useRibbonStore((s) => s.baseline);
	const locLabels = useRibbonStore((s) => s.locLabels);
	const captionOf = useDisplayText();
	const addMenuSection = useRibbonStore((s) => s.addMenuSection);
	const setMenuSectionProp = useRibbonStore((s) => s.setMenuSectionProp);
	const deleteMenuSection = useRibbonStore((s) => s.deleteMenuSection);
	// Menu items a migrated modern command hides or stands in for (#32).
	const { overrides: modernOverrides } = useModernLocation(location);
	const modernAppNames = useModernAppNames();

	const group = tab.groups.find((g) => g.id === selectedGroupId);
	const root = rootControlOf(group, selectedButtonId);
	// Controls as loaded: a menu's sections change only where the publish writes it whole (#326).
	const loadedById = useMemo(() => {
		const byId = new Map<string, RibbonButton>();
		for (const t of baseline[location]?.tabs ?? [])
			for (const g of t.groups)
				for (const b of groupControls(g)) if (!byId.has(b.id)) byId.set(b.id, b);
		return byId;
	}, [baseline, location]);
	const loadedIds = { has: (id: string) => loadedById.has(id) };
	// Moving items (#350): where a drag would drop, as "section/beforeId" ("" = the end).
	const [dropAt, setDropAt] = useState<string | null>(null);

	if (!group || !root || (!root.menu && !isMenuKind(root.kind))) return null;
	const groupId = group.id;
	const label = (b: RibbonButton) =>
		captionOf(b.label, locLabels, undefined, b.source?.labelToken);
	const here = (id: string): ControlAt => ({ location, tabId: tab.id, groupId, buttonId: id });
	const intoSection = (
		parent: RibbonButton,
		sectionId: string,
		beforeId?: string,
	): ControlDest => ({
		location,
		tabId: tab.id,
		groupId,
		menu: { parentId: parent.id, sectionId },
		...(beforeId ? { beforeId } : {}),
	});
	const dropKey = (sectionId: string, beforeId?: string) => `${sectionId}/${beforeId ?? ""}`;
	const accepts = (e: React.DragEvent) =>
		Array.from(e.dataTransfer.types ?? []).includes(CONTROL_DRAG_TYPE);
	const drop = (e: React.DragEvent, dst: ControlDest) => {
		const from = draggedControl(e.dataTransfer);
		setDropAt(null);
		if (!from) return;
		e.preventDefault();
		e.stopPropagation();
		const item = findGroupControlIn(from);
		moveControlTo(from, dst, item ? `“${label(item)}”` : from.buttonId);
	};
	// The dragged control, wherever it is in the location (another flyout of the bar too).
	const findGroupControlIn = (at: ControlAt) =>
		useRibbonStore
			.getState()
			.ribbons[at.location]?.tabs.find((t) => t.id === at.tabId)
			?.groups.find((g) => g.id === at.groupId)
			?.buttons.flatMap((b) => [b, ...menuItemsOf(b)])
			.find((b) => b.id === at.buttonId);
	// Alt+↑ / Alt+↓: one place earlier or later in its menu, across its sections (#350).
	const moveBy = (item: RibbonButton, parent: RibbonButton, by: -1 | 1) => {
		const sections = [...(parent.menu?.sections ?? [])].sort((a, b) => a.sequence - b.sequence);
		const order = sections.flatMap((sec) =>
			[...sec.controls]
				.sort((a, b) => a.sequence - b.sequence)
				.map((c) => ({ id: c.id, sectionId: sec.id })),
		);
		const at = order.findIndex((x) => x.id === item.id);
		const own = order[at];
		if (at < 0) return;
		const sectionItems = (sid: string) => order.filter((x) => x.sectionId === sid);
		let dst: ControlDest | null = null;
		if (by < 0) {
			const prev = order[at - 1];
			if (!prev) return;
			dst =
				prev.sectionId === own.sectionId
					? intoSection(parent, own.sectionId, prev.id)
					: // The previous section's end.
						intoSection(parent, prev.sectionId);
		} else {
			const next = order[at + 1];
			if (!next) return;
			if (next.sectionId === own.sectionId) {
				const after = order[at + 2];
				dst = intoSection(
					parent,
					own.sectionId,
					after?.sectionId === own.sectionId ? after.id : undefined,
				);
			} else dst = intoSection(parent, next.sectionId, sectionItems(next.sectionId)[0]?.id);
		}
		const moved = moveControlTo(here(item.id), dst, `“${label(item)}”`);
		// Keep the keyboard on it: it may now be in another section, or be your copy.
		if (moved)
			requestAnimationFrame(() =>
				[...document.querySelectorAll<HTMLElement>("[data-menu-item]")]
					.find((el) => el.dataset.menuItem === moved)
					?.focus(),
			);
	};
	const dynamicQuery = (b: RibbonButton) =>
		isDynamicMenuValue(b.source?.attributes["PopulateDynamically"])
			? (b.source?.attributes["PopulateQueryCommand"] ?? "a command")
			: null;

	const renderMenu = (parent: RibbonButton) => {
		const sections = [...(parent.menu?.sections ?? [])].sort((a, b) => a.sequence - b.sequence);
		const loadedParent = loadedById.get(parent.id);
		const isNew = !loadedParent;
		const sectionsEditable =
			isNew ||
			(!isGlobalOobReadOnly(location, tab.id, parent) &&
				menuSectionsWritable(loadedParent, parent, (id) => loadedById.get(id)));
		const dynamic = dynamicQuery(parent);
		return (
			<>
				{dynamic && (
					<Caption1 className={styles.empty}>
						Populated when the menu opens, by {dynamic}. Static items below are kept as
						they are.
					</Caption1>
				)}
				{sections.map((section) => (
					<MenuSectionView
						key={section.id}
						section={section}
						parent={parent}
						editable={sectionsEditable}
						loadedTitle={
							loadedParent?.menu?.sections.find((x) => x.id === section.id)?.title
						}
						onTitle={(title) =>
							setMenuSectionProp(location, tab.id, groupId, parent.id, section.id, {
								title,
							})
						}
						onDisplayMode={(displayMode) =>
							setMenuSectionProp(location, tab.id, groupId, parent.id, section.id, {
								displayMode,
							})
						}
						onDelete={() =>
							deleteMenuSection(location, tab.id, groupId, parent.id, section.id)
						}
						renderItem={(item, sorted) => renderItem(item, parent, section, sorted)}
						onDropEnd={(e) => drop(e, intoSection(parent, section.id))}
						onDragOverEnd={(e) => {
							if (!accepts(e)) return;
							e.preventDefault();
							// The innermost section's end, not its flyout's section's.
							e.stopPropagation();
							setDropAt(dropKey(section.id));
						}}
						showEndLine={dropAt === dropKey(section.id)}
					/>
				))}
				{sections.length === 0 && !dynamic && (
					<Caption1 className={styles.empty}>No menu sections yet.</Caption1>
				)}
				{sectionsEditable && (
					<div>
						<Button
							size="small"
							appearance="subtle"
							icon={<AddRegular />}
							onClick={() => addMenuSection(location, tab.id, groupId, parent.id, "")}
						>
							Add section
						</Button>
					</div>
				)}
			</>
		);
	};

	const renderItem = (
		item: RibbonButton,
		parent: RibbonButton,
		section: RibbonMenuSection,
		sorted: RibbonButton[],
	) => {
		const selected = item.id === selectedButtonId;
		const modern = modernOverrides.get(item.id);
		// Dropped on its upper half: before it; on its lower half: before the next one.
		const next = sorted[sorted.indexOf(item) + 1];
		const beforeOf = (e: React.DragEvent<HTMLElement>) => {
			const r = e.currentTarget.getBoundingClientRect();
			return e.clientY < r.top + r.height / 2 ? item.id : next?.id;
		};
		return (
			<div key={item.id}>
				{dropAt === dropKey(section.id, item.id) && (
					<div className={styles.dropLine} aria-hidden />
				)}
				<div
					className={styles.itemRow}
					onDragOver={(e) => {
						if (!accepts(e)) return;
						e.preventDefault();
						e.stopPropagation();
						e.dataTransfer.dropEffect = "move";
						setDropAt(dropKey(section.id, beforeOf(e)));
					}}
					onDrop={(e) => drop(e, intoSection(parent, section.id, beforeOf(e)))}
				>
					<button
						draggable
						data-menu-item={item.id}
						onDragStart={(e) => {
							e.dataTransfer.effectAllowed = "move";
							e.dataTransfer.setData(
								CONTROL_DRAG_TYPE,
								JSON.stringify(here(item.id)),
							);
						}}
						onDragEnd={() => setDropAt(null)}
						aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
						onKeyDown={(e) => {
							if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
							e.preventDefault();
							moveBy(item, parent, e.key === "ArrowUp" ? -1 : 1);
						}}
						type="button"
						className={[
							styles.item,
							selected ? styles.itemSelected : "",
							item.hidden ? styles.itemHidden : "",
						]
							.filter(Boolean)
							.join(" ")}
						aria-pressed={selected}
						aria-label={`Menu item ${label(item)}${item.hidden ? " — hidden" : ""}${overrideNote(modern, modernAppNames)}`}
						onClick={() => selectButtonInContext(location, tab.id, groupId, item.id)}
					>
						<RibbonButtonIcon button={item} size={16} />
						<Text size={200}>{label(item)}</Text>
						{item.menu && <ChevronDownRegular fontSize={12} aria-hidden />}
						<ClassicModernOverrideBadge overrides={modern} appNames={modernAppNames} />
						{item.custom && !loadedIds.has(item.id) && (
							<Badge
								style={{ flexShrink: 0 }}
								size="medium"
								color="brand"
								appearance="tint"
							>
								NEW
							</Badge>
						)}
					</button>
					{selected && (
						<ItemActions
							item={item}
							location={location}
							tabId={tab.id}
							groupId={groupId}
							root={root}
							label={label}
							// Keep the menu open on its flyout once the item is gone.
							onDeleted={() =>
								selectButtonInContext(location, tab.id, groupId, root.id)
							}
						/>
					)}
				</div>
				{item.menu && <div className={styles.nested}>{renderMenu(item)}</div>}
			</div>
		);
	};

	return (
		<section
			className={styles.root}
			aria-label={`Menu of ${label(root)}`}
			onDragLeave={(e) => {
				// Left the panel: no drop place.
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
			}}
			onDrop={() => setDropAt(null)}
		>
			<div className={styles.header}>
				<ChevronDownRegular aria-hidden />
				<Text weight="semibold" size={300}>
					{label(root)}
				</Text>
				<Badge style={{ flexShrink: 0 }} size="medium" appearance="outline">
					{root.kind === "splitButton" ? "Split button menu" : "Flyout menu"}
				</Badge>
				<span className={styles.spacer} />
				<Caption1>{plural(menuItemsOf(root).length, "item")}</Caption1>
			</div>
			<div className={styles.body}>{renderMenu(root)}</div>
		</section>
	);
}

interface MenuSectionViewProps {
	section: RibbonMenuSection;
	parent: RibbonButton;
	editable: boolean;
	/** The section's title as loaded (undefined for a new section): shown as its text until changed. */
	loadedTitle?: string;
	onTitle(title: string): void;
	onDisplayMode(mode: string): void;
	onDelete(): void;
	renderItem(item: RibbonButton, sorted: RibbonButton[]): ReactNode;
	/** A drag over or onto the section's end (#350). */
	onDragOverEnd(e: React.DragEvent): void;
	onDropEnd(e: React.DragEvent): void;
	showEndLine: boolean;
}

function MenuSectionView({
	section,
	parent,
	editable,
	loadedTitle,
	onTitle,
	onDisplayMode,
	onDelete,
	renderItem,
	onDragOverEnd,
	onDropEnd,
	showEndLine,
}: MenuSectionViewProps) {
	const styles = useStyles();
	const locLabels = useRibbonStore((s) => s.locLabels);
	const captionOf = useDisplayText();
	const items = [...section.controls].sort((a, b) => a.sequence - b.sequence);
	return (
		<div className={styles.section} onDragOver={onDragOverEnd} onDrop={onDropEnd}>
			<div className={styles.sectionHeader}>
				{editable ? (
					<>
						<Input
							size="small"
							placeholder="Section title (optional)"
							// A loaded title can be a `$LocLabels:` / `$Resources:` token (#75): its
							// text is shown until it's changed.
							value={
								loadedTitle !== undefined && section.title === loadedTitle
									? captionOf(
											section.title,
											locLabels,
											undefined,
											section.attributes?.["Title"],
										)
									: (section.title ?? "")
							}
							aria-label="Menu section title"
							onChange={(_, d) => onTitle(d.value)}
						/>
						<Select
							size="small"
							aria-label="Menu section display mode"
							value={section.displayMode ?? "Menu16"}
							onChange={(_, d) => onDisplayMode(d.value)}
						>
							<option value="Menu16">16 px icons</option>
							<option value="Menu32">32 px icons</option>
							<option value="Menu">Text only</option>
						</Select>
						<Tooltip content="Delete section and its items" relationship="label">
							<Button
								size="small"
								appearance="subtle"
								icon={<DeleteRegular />}
								onClick={onDelete}
							/>
						</Tooltip>
					</>
				) : (
					// A loaded section's Title can be a `$LocLabels:` / `$Resources:` token (#75).
					<Caption1>
						{captionOf(
							section.title,
							locLabels,
							undefined,
							section.attributes?.["Title"],
						) || section.id}
					</Caption1>
				)}
			</div>
			{items.map((item) => renderItem(item, items))}
			{showEndLine && <div className={styles.dropLine} aria-hidden />}
			{section.rawContent !== undefined && (
				<Caption1 className={styles.empty}>Gallery / dynamic content (kept as is)</Caption1>
			)}
			{(section.rawControls?.length ?? 0) > 0 && (
				<Caption1 className={styles.empty}>
					{plural(section.rawControls!.length, "other control")} CBS doesn't edit, kept
					unchanged
				</Caption1>
			)}
			{section.rawContent === undefined && (
				<AddItemButton parent={parent} section={section} />
			)}
		</div>
	);
}

function AddItemButton({ parent, section }: { parent: RibbonButton; section: RibbonMenuSection }) {
	const location = useSelectionStore((s) => s.location);
	const tabId = useSelectionStore((s) => s.tabId);
	const groupId = useSelectionStore((s) => s.selectedGroupId);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const addMenuItem = useRibbonStore((s) => s.addMenuItem);
	const upsertCommand = useRibbonStore((s) => s.upsertCommand);
	const activeSolution = useSessionStore((s) => s.activeSolution);
	const sessionPrefix = useSessionStore((s) => s.publisherPrefix);
	const activeEntity = useSessionStore((s) => s.activeEntity);

	const blocked = tabId && groupId ? newButtonBlockedReason(location, tabId, groupId) : undefined;

	const add = () => {
		if (!groupId) return;
		const { ribbons, commands } = useRibbonStore.getState();
		const existing = new Set<string>(commands.map((c) => c.id));
		for (const r of Object.values(ribbons))
			for (const t of r.tabs)
				for (const g of t.groups) for (const b of groupControls(g)) existing.add(b.id);
		const prefix = activeSolution?.publisherPrefix?.trim() || sessionPrefix?.trim() || "new";
		const { id, commandId } = newButtonIds(
			prefix,
			activeEntity?.logicalName ?? "global",
			location,
			"MenuItem",
			existing,
		);
		addMenuItem({
			location,
			tabId,
			groupId,
			parentId: parent.id,
			sectionId: section.id,
			item: { id, label: "Menu item", commandId },
		});
		// Like a new button: its own (empty) command, filled in the Command Editor.
		upsertCommand({ id: commandId, enableRules: [], displayRules: [], actions: [] });
		selectButtonInContext(location, tabId, groupId, id);
	};

	return (
		<div>
			<Button
				size="small"
				appearance="subtle"
				icon={<AddRegular />}
				// Not in a global command bar group that wouldn't show it (#166)
				disabledFocusable={!!blocked}
				title={blocked}
				onClick={add}
			>
				Add item
			</Button>
		</div>
	);
}

function ItemActions({
	item,
	location,
	tabId,
	groupId,
	root,
	label,
	onDeleted,
}: {
	item: RibbonButton;
	location: RibbonLocation;
	tabId: string;
	groupId: string;
	/** The bar's flyout or split button the menu is of. */
	root: RibbonButton;
	label(b: RibbonButton): string;
	onDeleted(): void;
}) {
	const setButtonProp = useRibbonStore((s) => s.setButtonProp);
	const deleteButton = useRibbonStore((s) => s.deleteButton);
	const baseline = useRibbonStore((s) => s.baseline[location]);
	return (
		<>
			<MoveToMenu
				item={item}
				location={location}
				tabId={tabId}
				groupId={groupId}
				root={root}
				label={label}
			/>
			<Tooltip content={item.hidden ? "Show item" : "Hide item"} relationship="label">
				<Button
					size="small"
					appearance="subtle"
					icon={item.hidden ? <EyeRegular /> : <EyeOffRegular />}
					onClick={() =>
						setButtonProp(location, tabId, groupId, item.id, { hidden: !item.hidden })
					}
				/>
			</Tooltip>
			{canDeleteControl(item, baseline) && (
				<Tooltip content="Delete item" relationship="label">
					<Button
						size="small"
						appearance="subtle"
						icon={<DeleteRegular />}
						onClick={() => {
							deleteButton(location, tabId, groupId, item.id);
							onDeleted();
						}}
					/>
				</Tooltip>
			)}
		</>
	);
}

/**
 * Move to (#350): another menu's section anywhere at this location, or the bar after this menu's
 * flyout. The places it can't go are listed off, saying why.
 */
function MoveToMenu({
	item,
	location,
	tabId,
	groupId,
	root,
	label,
}: {
	item: RibbonButton;
	location: RibbonLocation;
	tabId: string;
	groupId: string;
	root: RibbonButton;
	label(b: RibbonButton): string;
}) {
	const [open, setOpen] = useState(false);
	const ribbon = useRibbonStore((s) => s.ribbons[location]);
	const src: ControlAt = { location, tabId, groupId, buttonId: item.id };
	const targets = useMemo(() => {
		if (!open) return [];
		const state = useRibbonStore.getState();
		const out: { key: string; text: string; dst: ControlDest; why?: string }[] = [];
		// Not the chart designer's tab: it isn't the page's bar.
		for (const t of (ribbon?.tabs ?? []).filter((x) => !/\.VisualizationTab$/.test(x.id)))
			for (const g of t.groups)
				for (const menu of g.buttons.flatMap((b) => [b, ...menuItemsOf(b)]))
					for (const sec of [...(menu.menu?.sections ?? [])].sort(
						(a, b) => a.sequence - b.sequence,
					)) {
						if (sec.controls.some((c) => c.id === item.id) && sec.controls.length === 1)
							continue;
						const dst: ControlDest = {
							location,
							tabId: t.id,
							groupId: g.id,
							menu: { parentId: menu.id, sectionId: sec.id },
						};
						const plan = controlMovePlan(state, src, dst);
						const title = sec.title && !/^\$/.test(sec.title) ? ` › ${sec.title}` : "";
						out.push({
							key: `${menu.id}/${sec.id}`,
							text: `${label(menu) || menu.id}${(menu.menu?.sections.length ?? 0) > 1 ? title || ` › section ${sec.sequence}` : ""}`,
							dst,
							...("blocked" in plan ? { why: plan.blocked } : {}),
						});
					}
		// Out to the bar, right after this menu's flyout.
		const g = ribbon?.tabs.find((t) => t.id === tabId)?.groups.find((x) => x.id === groupId);
		const sorted = [...(g?.buttons ?? [])].sort((a, b) => a.sequence - b.sequence);
		const after = sorted[sorted.findIndex((b) => b.id === root.id) + 1];
		const bar: ControlDest = {
			location,
			tabId,
			groupId,
			...(after ? { beforeId: after.id } : {}),
		};
		const barPlan = controlMovePlan(state, src, bar);
		out.unshift({
			key: "bar",
			text: `The bar, after ${label(root) || root.id}`,
			dst: bar,
			...("blocked" in barPlan ? { why: barPlan.blocked } : {}),
		});
		return out;
		// Worked out when the menu opens.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, ribbon, item.id]);
	return (
		<Menu open={open} onOpenChange={(_, d) => setOpen(d.open)}>
			<MenuTrigger disableButtonEnhancement>
				<Tooltip content="Move to another menu, or to the bar" relationship="label">
					<Button size="small" appearance="subtle" icon={<ArrowMoveRegular />} />
				</Tooltip>
			</MenuTrigger>
			<MenuPopover>
				<MenuList aria-label={`Move ${label(item)} to`}>
					{targets.map((t) => (
						<MenuItem
							key={t.key}
							disabled={!!t.why}
							secondaryContent={t.why}
							onClick={() => moveControlTo(src, t.dst, `“${label(item)}”`)}
						>
							{t.text}
						</MenuItem>
					))}
				</MenuList>
			</MenuPopover>
		</Menu>
	);
}
