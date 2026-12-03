import React from "react";
import {
	Button,
	InfoLabel,
	Menu,
	MenuItem,
	MenuItemRadio,
	MenuList,
	MenuPopover,
	MenuTrigger,
	Overflow,
	OverflowItem,
	Tab,
	TabList,
	Tooltip,
	makeStyles,
	mergeClasses,
	tokens,
	useIsOverflowItemVisible,
	useOverflowMenu,
} from "@fluentui/react-components";
import {
	ChevronDownRegular,
	DocumentRegular,
	EditRegular,
	EyeRegular,
	GlobeRegular,
	TableRegular,
	TableResizeColumnRegular,
} from "@fluentui/react-icons";
import { useSelectionStore } from "@/store/selectionStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore, type CanvasMode, type RibbonViewStyle } from "@/store/uiStore";
import { defaultTabId } from "@/utils/defaultTab";
import { LOCATION_INFO } from "@/constants/locationInfo";
import { LocationInfo } from "@/components/shared/LocationInfo";
import { UCI_TAB_NOTE } from "@/services/publishPlan";
import { ModernAppFilter } from "./modern/ModernAppFilter";
import { NewModernCommandButton } from "./modern/NewModernCommandButton";
import { radioGroupKeys, radioTabIndex } from "@/components/shared/radioGroupKeys";
import type { RibbonLocation } from "@/types/ribbon";

/**
 * The row above the canvas (#180): where the command bar appears (Fluent
 * TabList with an overflow menu, About this location, App and View). The
 * location's ribbon tabs are in the Structure tree since #194; how Unified
 * Interface shows a custom tab is said here, behind an info button (#181).
 */

const useStyles = makeStyles({
	row: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalXS,
		padding: `0 ${tokens.spacingHorizontalS}`,
		minHeight: "40px",
		borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
		flexShrink: 0,
		minWidth: 0,
	},
	locationRow: { backgroundColor: tokens.colorNeutralBackground2 },
	/**
	 * Fills the free space: Fluent's Overflow measures this container, and one
	 * sized to its content shrinks as tabs hide and never grows back.
	 */
	locationTabs: {
		flex: "1 1 0",
		minWidth: 0,
		overflow: "hidden",
		display: "flex",
		alignItems: "center",
	},
	spacer: { flex: "1 1 0", minWidth: 0 },
	viewValue: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	muted: { color: tokens.colorNeutralForeground3, flexShrink: 0 },
	/** The open table, which the location tabs belong to (#179 review). */
	tableName: {
		flex: "0 1 auto",
		maxWidth: "200px",
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		paddingRight: tokens.spacingHorizontalS,
		borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
		fontWeight: tokens.fontWeightSemibold,
	},
	pinned: { flexShrink: 0 },
	/** The artboard's pill: two options on a grey track, the chosen one raised. */
	mode: {
		display: "inline-flex",
		flexShrink: 0,
		gap: "2px",
		padding: "2px",
		marginRight: tokens.spacingHorizontalS,
		borderRadius: tokens.borderRadiusLarge,
		backgroundColor: tokens.colorNeutralBackground5,
	},
	modeOption: {
		minWidth: "auto",
		fontWeight: tokens.fontWeightRegular,
		color: tokens.colorNeutralForeground2,
	},
	modeOn: {
		backgroundColor: tokens.colorNeutralBackground1,
		color: tokens.colorBrandForeground1,
		fontWeight: tokens.fontWeightSemibold,
		boxShadow: tokens.shadow2,
		":hover": { backgroundColor: tokens.colorNeutralBackground1 },
	},
});

const MODES: { value: CanvasMode; label: string; tip: string; icon: React.ReactElement }[] = [
	{
		value: "edit",
		label: "Edit",
		tip: "Change buttons, groups and rules (Ctrl+Shift+M to switch)",
		icon: <EditRegular />,
	},
	{
		value: "simulate",
		label: "Simulate",
		tip: "See the page as users do in Dynamics 365 (Ctrl+Shift+M to switch)",
		icon: <EyeRegular />,
	},
];

const LOCATION_ORDER: RibbonLocation[] = ["HomepageGrid", "Form", "SubGrid", "Application"];
const LOCATION_ICON: Record<RibbonLocation, React.ReactElement> = {
	HomepageGrid: <TableRegular />,
	Form: <DocumentRegular />,
	SubGrid: <TableResizeColumnRegular />,
	Application: <GlobeRegular />,
};
const VIEW_LABEL: Record<RibbonViewStyle, string> = {
	groups: "Group cards",
	classic: "Classic ribbon",
	modern: "Modern command bar",
	list: "List",
};

// ── Location row ────────────────────────────────────────────────────────────

export function LocationRow() {
	const styles = useStyles();
	const location = useSelectionStore((s) => s.location);
	const setLocation = useSelectionStore((s) => s.setLocation);
	const setTabId = useSelectionStore((s) => s.setTabId);
	const tabId = useSelectionStore((s) => s.tabId);
	const ribbons = useRibbonStore((s) => s.ribbons);
	const customTab =
		!/^(Mscrm|Microsoft)\./.test(tabId) && ribbons[location].tabs.some((t) => t.id === tabId);
	const table = useSessionStore((s) => s.activeEntity?.logicalName);
	const tableName = useSessionStore((s) => s.activeEntity?.displayName);
	const view = useUIStore((s) => s.ribbonViewStyle);
	const setView = useUIStore((s) => s.setRibbonViewStyle);
	const mode = useUIStore((s) => s.canvasMode);
	const setMode = useUIStore((s) => s.setCanvasMode);

	const select = (loc: RibbonLocation) => {
		setLocation(loc);
		const first = defaultTabId(ribbons[loc].tabs);
		if (first) setTabId(first);
	};

	return (
		<div className={`${styles.row} ${styles.locationRow}`}>
			{/* Edit ⇄ Simulate (#191): the location and the selection stay as they are. */}
			{/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the ARIA radio group pattern: the checked radio is the tab stop, the group handles the arrow keys */}
			<div
				className={styles.mode}
				role="radiogroup"
				aria-label="Mode (Ctrl+Shift+M)"
				onKeyDown={radioGroupKeys(
					MODES.map((m) => m.value),
					mode,
					setMode,
				)}
			>
				{MODES.map((m) => (
					<Tooltip key={m.value} content={m.tip} relationship="description">
						<Button
							size="small"
							appearance="subtle"
							role="radio"
							aria-checked={mode === m.value}
							tabIndex={radioTabIndex(mode === m.value)}
							icon={m.icon}
							className={mergeClasses(
								styles.modeOption,
								mode === m.value && styles.modeOn,
							)}
							onClick={() => setMode(m.value)}
						>
							{m.label}
						</Button>
					</Tooltip>
				))}
			</div>
			{table && (
				<Tooltip
					content={`Entity: ${tableName || table} (${table})`}
					relationship="description"
				>
					<span
						className={styles.tableName}
						// eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable so keyboard users get the tooltip
						tabIndex={0}
					>
						{tableName || table}
					</span>
				</Tooltip>
			)}
			{/* Padding leaves room for About this location, beside the tabs. */}
			<Overflow minimumVisible={1} padding={48}>
				<div className={styles.locationTabs}>
					<TabList
						size="small"
						aria-label="Where the command bar appears"
						selectedValue={location}
						onTabSelect={(_, d) => select(d.value as RibbonLocation)}
					>
						{LOCATION_ORDER.map((loc) => (
							<OverflowItem key={loc} id={loc} priority={loc === location ? 2 : 1}>
								<Tab value={loc} icon={LOCATION_ICON[loc]}>
									{LOCATION_INFO[loc].label}
								</Tab>
							</OverflowItem>
						))}
						<LocationOverflowMenu onSelect={select} />
					</TabList>
					<LocationInfo location={location} table={table} compact />
					{/* A custom tab: how Unified Interface shows it (#58). */}
					{customTab && (
						<InfoLabel
							size="small"
							info={UCI_TAB_NOTE}
							infoButton={{ "aria-label": "How Unified Interface shows this tab" }}
						/>
					)}
				</div>
			</Overflow>
			<ModernAppFilter />
			{mode === "edit" && <NewModernCommandButton />}
			{mode === "edit" && (
				<Menu
					checkedValues={{ view: [view] }}
					onCheckedValueChange={(_, d) => setView(d.checkedItems[0] as RibbonViewStyle)}
				>
					<MenuTrigger disableButtonEnhancement>
						<Button
							appearance="subtle"
							size="small"
							icon={<ChevronDownRegular />}
							iconPosition="after"
							aria-label={`View as: ${VIEW_LABEL[view]}`}
							className={styles.pinned}
						>
							<span className={styles.muted}>View:&nbsp;</span>
							<span className={styles.viewValue}>{VIEW_LABEL[view]}</span>
						</Button>
					</MenuTrigger>
					<MenuPopover>
						<MenuList>
							{(Object.keys(VIEW_LABEL) as RibbonViewStyle[]).map((v) => (
								<MenuItemRadio key={v} name="view" value={v}>
									{VIEW_LABEL[v]}
								</MenuItemRadio>
							))}
						</MenuList>
					</MenuPopover>
				</Menu>
			)}
		</div>
	);
}

/** Locations that didn't fit, as a More menu (#180). */
function LocationOverflowMenu({ onSelect }: { onSelect: (loc: RibbonLocation) => void }) {
	const { ref, isOverflowing, overflowCount } = useOverflowMenu<HTMLButtonElement>();
	if (!isOverflowing) return null;
	return (
		<Menu>
			<MenuTrigger disableButtonEnhancement>
				<Button
					ref={ref}
					appearance="transparent"
					size="small"
					icon={<ChevronDownRegular />}
					iconPosition="after"
					aria-label={`${overflowCount} more locations`}
				>
					More
				</Button>
			</MenuTrigger>
			<MenuPopover>
				<MenuList>
					{LOCATION_ORDER.map((loc) => (
						<LocationOverflowItem key={loc} location={loc} onSelect={onSelect} />
					))}
				</MenuList>
			</MenuPopover>
		</Menu>
	);
}

function LocationOverflowItem({
	location,
	onSelect,
}: {
	location: RibbonLocation;
	onSelect: (loc: RibbonLocation) => void;
}) {
	const visible = useIsOverflowItemVisible(location);
	if (visible) return null;
	return (
		<MenuItem icon={LOCATION_ICON[location]} onClick={() => onSelect(location)}>
			{LOCATION_INFO[location].label}
		</MenuItem>
	);
}
