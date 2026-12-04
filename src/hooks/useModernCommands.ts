import { useEffect, useMemo } from "react";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useRuntimeLogStore } from "@/store/runtimeLogStore";
import {
	fetchSolutionModernCommandIds,
	loadModernCommandData,
} from "@/services/dataverse/modernCommandService";
import {
	buildModernLocationModel,
	buildModernTree,
	filterModernCommands,
	findScopeOverrides,
	flattenModernTree,
	placeModernCommands,
	type ModernLocationModel,
	type ModernPlacement,
} from "@/services/modernCommands";
import { applyModernChanges, pendingSolutionIds } from "@/services/modernChanges";
import type { RibbonLocation, RibbonTab } from "@/types/ribbon";
import type {
	ClassicModernOverride,
	ModernCommand,
	ModernCommandNode,
} from "@/types/modernCommand";

/**
 * Loads the active table's modern commands whenever the table changes. Runs
 * independently of (and in parallel with) the ribbon load and never fails it:
 * errors end up in the runtime log and as "no modern commands".
 */
export function useModernCommandsLoader(): void {
	const logicalName = useSessionStore((s) => s.activeEntity?.logicalName);
	const metadataId = useSessionStore((s) => s.activeEntity?.metadataId);

	useEffect(() => {
		const store = useModernCommandStore.getState();
		if (!logicalName || typeof window.dataverseAPI === "undefined") {
			store.reset();
			return;
		}
		const token = store.beginLoad(logicalName);
		void loadModernCommandData({ logicalName, metadataId }).then((data) =>
			useModernCommandStore.getState().finishLoad(token, data),
		);
	}, [logicalName, metadataId]);

	// Which modern commands the working solution holds (#207).
	const connection = useSessionStore((s) => s.connectionUrl);
	const solutionId = useSessionStore((s) => s.activeSolution?.id);
	useEffect(() => {
		const store = useModernCommandStore.getState();
		if (!solutionId || typeof window.dataverseAPI === "undefined") {
			store.setSolutionCommandIds(null, null);
			return;
		}
		const key = `${connection}|${solutionId}`;
		if (store.solutionKey === key && store.solutionCommandIds) return;
		store.setSolutionCommandIds(key, null);
		void fetchSolutionModernCommandIds(solutionId, connection).then((ids) => {
			// A later solution or connection wins.
			const now = useModernCommandStore.getState();
			if (now.solutionKey === key) now.setSolutionCommandIds(key, ids ?? null);
		});
	}, [connection, solutionId]);
}

/** What a reload after a write waits for: the write, as the reads return it. */
export type ModernReloadUntil = (
	commands: readonly ModernCommand[],
	solutionIds: ReadonlySet<string> | undefined,
) => boolean;

/**
 * Waits between reads while Dataverse still returns the rows as they were: live, `appaction`
 * reads right after a write came back without it for a moment (#208).
 */
export const MODERN_RELOAD_WAITS_MS = [0, 800, 1500, 2500, 4000];

/**
 * Reads the active entity's modern commands and the working solution's again after a write
 * (#208), keeping what's on screen until the new rows arrive. With `until`, it reads again while
 * the rows don't show the write yet. Selects `select` once loaded.
 */
export async function reloadModernCommands(
	select?: string,
	until?: ModernReloadUntil,
	waits: readonly number[] = MODERN_RELOAD_WAITS_MS,
): Promise<boolean> {
	const session = useSessionStore.getState();
	const entity = session.activeEntity;
	if (!entity || typeof window.dataverseAPI === "undefined") return false;
	const token = useModernCommandStore.getState().beginRefresh();
	const solutionId = session.activeSolution?.id;
	const key = solutionId ? `${session.connectionUrl}|${solutionId}` : null;
	let data: Awaited<ReturnType<typeof loadModernCommandData>> | undefined;
	let ids: Set<string> | undefined;
	let shown = !until;
	for (const wait of until ? waits : [0]) {
		if (wait > 0) await new Promise((r) => setTimeout(r, wait));
		if (useModernCommandStore.getState().loadToken !== token) return false;
		[data, ids] = await Promise.all([
			loadModernCommandData({
				logicalName: entity.logicalName,
				metadataId: entity.metadataId,
			}),
			solutionId
				? fetchSolutionModernCommandIds(solutionId, session.connectionUrl)
				: Promise.resolve(undefined),
		]);
		if (!until || until(data.commands, ids)) {
			shown = true;
			break;
		}
	}
	const now = useModernCommandStore.getState();
	if (!data || now.loadToken !== token) return false;
	now.finishLoad(token, data);
	if (key && now.solutionKey === key) now.setSolutionCommandIds(key, ids ?? null);
	if (select) useModernCommandStore.getState().selectCommand(select);
	return shown;
}

/** App id → name, from the app list and the commands' own formatted values. */
export function useModernAppNames(): Map<string, string> {
	const apps = useModernCommandStore((s) => s.apps);
	const commands = useModernCommandStore((s) => s.commands);
	return useMemo(() => {
		const names = new Map<string, string>();
		for (const c of commands)
			if (c.appModuleId && c.appName) names.set(c.appModuleId, c.appName);
		for (const a of apps) names.set(a.id, a.name);
		return names;
	}, [apps, commands]);
}

export interface ModernCommandsAt {
	/** The commands Unified Interface shows: a global command that an entity's command overrides is left out (#207). */
	shown: ModernCommand[];
	/** Commands left out because a narrower scope overrides them, each with the command shown instead. */
	overriddenBy: Map<string, ModernCommand>;
	/** Every command that applies to the location, entity and app. */
	all: ModernCommand[];
}

const NO_COMMANDS: ModernCommandsAt = { shown: [], overriddenBy: new Map(), all: [] };

/**
 * The entity's modern commands as Publish will leave them (#210): the loaded ones with the
 * pending changes applied. What the canvas, Simulate and the properties pane show.
 */
export function useEffectiveModernCommands(): ModernCommand[] {
	const loaded = useModernCommandStore((s) => s.commands);
	const changes = useRibbonStore((s) => s.modernChanges);
	const logicalName = useSessionStore((s) => s.activeEntity?.logicalName);
	const metadataId = useSessionStore((s) => s.activeEntity?.metadataId);
	return useMemo(
		() =>
			logicalName ? applyModernChanges(loaded, changes, { logicalName, metadataId }) : loaded,
		[loaded, changes, logicalName, metadataId],
	);
}

/**
 * Whether the working solution holds a command, or will once Publish writes the pending changes
 * (#210). Only ids read for this connection and solution count.
 */
export function useInModernSolution(id: string): boolean {
	const key = useSessionStore((s) => `${s.connectionUrl}|${s.activeSolution?.id ?? ""}`);
	const loaded = useModernCommandStore(
		(s) => s.solutionKey === key && (s.solutionCommandIds?.has(id) ?? false),
	);
	const pending = useRibbonStore((s) => pendingSolutionIds(s.modernChanges).has(id));
	return loaded || pending;
}

/** Modern commands for a canvas location under the current App filter, with scope overrides (#207). */
export function useModernCommandsAt(location: RibbonLocation): ModernCommandsAt {
	const commands = useEffectiveModernCommands();
	const appFilter = useModernCommandStore((s) => s.appFilter);
	const logicalName = useSessionStore((s) => s.activeEntity?.logicalName);
	const metadataId = useSessionStore((s) => s.activeEntity?.metadataId);
	return useMemo(() => {
		if (!logicalName) return NO_COMMANDS;
		const all = filterModernCommands(commands, {
			location,
			appFilter,
			table: { logicalName, metadataId },
		});
		const overriddenBy = findScopeOverrides(all, appFilter, logicalName);
		return { shown: all.filter((c) => !overriddenBy.has(c.id)), overriddenBy, all };
	}, [commands, appFilter, location, logicalName, metadataId]);
}

/** Modern commands Unified Interface shows at a canvas location under the current App filter (all levels, unordered). */
export function useModernCommandsFor(location: RibbonLocation): ModernCommand[] {
	return useModernCommandsAt(location).shown;
}

export interface ModernCanvasModel {
	/** Top-level modern commands (with children) to draw as chips on this tab. */
	nodes: ModernCommandNode[];
	/** Where to draw them among the classic buttons (ModernCommandBar). */
	placement: ModernPlacement;
	/** Classic buttons (on any tab of the location) a migrated modern command hides or stands in for. */
	overrides: Map<string, ClassicModernOverride[]>;
}

/** Diagnostics already written, so each location's list is logged once. */
const loggedUnmatched = new Set<string>();

/** Forgets which unmatched modern commands were logged (per connection, #120). */
export function resetModernCommandLog(): void {
	loggedUnmatched.clear();
}

/**
 * Location-wide model: migrated commands are matched against the classic
 * controls of every tab of the location; chips go on its command-bar tab only.
 */
export function useModernLocation(location: RibbonLocation): ModernLocationModel {
	const commands = useModernCommandsFor(location);
	const logicalName = useSessionStore((s) => s.activeEntity?.logicalName) ?? "";
	const tabs = useRibbonStore((s) => s.ribbons[location]?.tabs);
	const ribbonTable = useRibbonStore((s) => s.ribbons[location]?.entityLogicalName ?? "");
	const modernTable = useModernCommandStore((s) =>
		s.status === "loaded" ? s.tableLogicalName : null,
	);
	// The ribbon store still holds the previous table's tabs while the new
	// table's ribbon loads: match (and place chips) only against this table's.
	const ribbonReady =
		(tabs?.length ?? 0) > 0 &&
		(location === "Application" || ribbonTable.toLowerCase() === logicalName.toLowerCase());
	const model = useMemo(
		() =>
			buildModernLocationModel({
				commands,
				tabs: ribbonReady ? (tabs ?? []) : [],
				location,
				entityLogicalName: logicalName,
			}),
		[commands, tabs, ribbonReady, location, logicalName],
	);

	// Diagnostics: migrated commands with no classic control anywhere in the
	// location (the unique-name convention is undocumented). Only once both the
	// table's classic ribbon and its modern commands are loaded — before that
	// nothing can match — and logged once per list.
	const ready = !!logicalName && modernTable === logicalName && ribbonReady;
	const unmatched = ready ? model.unmatchedMigrated.map((c) => c.uniqueName).join(", ") : "";
	useEffect(() => {
		const key = `${logicalName}|${location}|${unmatched}`;
		if (!unmatched || loggedUnmatched.has(key)) return;
		loggedUnmatched.add(key);
		useRuntimeLogStore
			.getState()
			.logInfo(
				"ribbon",
				`Migrated modern commands without a classic control in ${logicalName} ${location}: ${unmatched}`,
			);
	}, [unmatched, logicalName, location]);

	return model;
}

/**
 * Everything a canvas view needs to draw modern commands next to a tab's
 * classic buttons. Migrated commands that match a classic control anywhere in
 * the location are not drawn: they show as a flag on that control instead.
 * Chips appear only on the location's command-bar tab (the table's MainTab),
 * as Unified Interface renders one flat command bar per location.
 */
export function useModernCanvas(location: RibbonLocation, tab: RibbonTab): ModernCanvasModel {
	const model = useModernLocation(location);
	return useMemo(() => {
		const classic = tab.groups.flatMap((g) =>
			g.buttons.map((b) => ({ id: b.id, sequence: b.sequence })),
		);
		const nodes = tab.id === model.commandBarTabId ? model.nodes : [];
		return {
			nodes,
			placement: placeModernCommands(classic, nodes),
			overrides: model.overrides,
		};
	}, [model, tab]);
}

/** Overrides for one classic button at a location (properties pane). */
export function useClassicOverrides(
	location: RibbonLocation,
	buttonId: string | undefined,
): ClassicModernOverride[] {
	const { overrides } = useModernLocation(location);
	return (buttonId && overrides.get(buttonId)) || NO_OVERRIDES;
}

const NO_OVERRIDES: ClassicModernOverride[] = [];

/**
 * The selected modern command, when it is visible at the current location and
 * App filter and no classic button is selected; otherwise null.
 */
export function useSelectedModernCommand(): {
	command: ModernCommand;
	children: ModernCommand[];
} | null {
	const selectedId = useModernCommandStore((s) => s.selectedCommandId);
	const classicSelected = useSelectionStore((s) => s.selectedButtonId);
	const location = useSelectionStore((s) => s.location);
	const commands = useModernCommandsFor(location);
	return useMemo(() => {
		if (!selectedId || classicSelected) return null;
		const command = commands.find((c) => c.id === selectedId);
		if (!command) return null;
		let self: ModernCommandNode | undefined;
		for (const root of buildModernTree(commands)) {
			self = findNode(root, selectedId);
			if (self) break;
		}
		return { command, children: self ? flattenModernTree(self.children) : [] };
	}, [selectedId, classicSelected, commands]);
}

function findNode(node: ModernCommandNode, id: string): ModernCommandNode | undefined {
	if (node.command.id === id) return node;
	for (const child of node.children) {
		const hit = findNode(child, id);
		if (hit) return hit;
	}
	return undefined;
}
