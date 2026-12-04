import { create } from "zustand";
import { useSelectionStore } from "@/store/selectionStore";
import type { ModernAppFilter, ModernAppModule, ModernCommand } from "@/types/modernCommand";
import type { ModernCommandData } from "@/services/dataverse/modernCommandService";
import type { ModernCommandDraft } from "@/services/modernCommandDraft";

/** The command dialog (#208): a new command, or changes to one. */
export type ModernCommandDialogState =
	| {
			kind: "create";
			draft: ModernCommandDraft;
			/** The modern locations offered (a subgrid offers the associated grid too). */
			locations: number[];
			/** The global command a new entity command overrides, by label. */
			overrides?: string;
			/** The menu a new item goes in, by label. */
			menu?: string;
			/** A loaded menu without its group: the item's save adds it too (#210 review). */
			needsGroup?: { menuId: string; menu: ModernCommandDraft };
	  }
	| {
			kind: "edit";
			id: string;
			draft: ModernCommandDraft;
			parametersReadable: boolean;
			/** A managed command (#209): its values as loaded, and whether it's migrated. */
			customise?: { original: ModernCommandDraft; migrated: boolean };
	  };

/**
 * Modern commands (`appaction`, #32) for the active table as loaded — a store of its own,
 * separate from the ribbon store. What Publish changes in them is the ribbon store's
 * `modernChanges` (#210), so undo, history and drafts cover it; the canvas shows the two together
 * (`useEffectiveModernCommands`).
 */
export interface ModernCommandStore {
	/** Table the commands were loaded for. */
	tableLogicalName: string | null;
	status: "idle" | "loading" | "loaded" | "unavailable";
	/** Why the commands couldn't be read (status "unavailable"). */
	error: string | null;
	commands: ModernCommand[];
	apps: ModernAppModule[];
	/** "all" or an appmoduleid. */
	appFilter: ModernAppFilter;
	/** Selected modern command (shown read-only in the properties pane). */
	selectedCommandId: string | null;
	/** Bumped on every load so a slow response for a previous table is dropped. */
	loadToken: number;
	/**
	 * The modern commands in the working solution (#207), for the connection and solution in
	 * `solutionKey`. Null while unknown.
	 */
	solutionCommandIds: ReadonlySet<string> | null;
	solutionKey: string | null;
	/** The open command dialog (#208). */
	dialog: ModernCommandDialogState | null;

	beginLoad(tableLogicalName: string): number;
	/** A new load of the same entity that keeps what's on screen until it's done (#208). */
	beginRefresh(): number;
	finishLoad(token: number, data: ModernCommandData): void;
	reset(): void;
	setAppFilter(filter: ModernAppFilter): void;
	selectCommand(id: string | null): void;
	setSolutionCommandIds(key: string | null, ids: ReadonlySet<string> | null): void;
	openDialog(dialog: ModernCommandDialogState): void;
	closeDialog(): void;
}

export const useModernCommandStore = create<ModernCommandStore>()((set, get) => ({
	tableLogicalName: null,
	status: "idle",
	error: null,
	commands: [],
	apps: [],
	appFilter: "all",
	selectedCommandId: null,
	loadToken: 0,
	solutionCommandIds: null,
	solutionKey: null,
	dialog: null,

	beginLoad(tableLogicalName) {
		const token = get().loadToken + 1;
		set({
			tableLogicalName,
			status: "loading",
			error: null,
			commands: [],
			apps: [],
			selectedCommandId: null,
			loadToken: token,
		});
		return token;
	},

	beginRefresh() {
		const token = get().loadToken + 1;
		set({ loadToken: token });
		return token;
	},

	finishLoad(token, data) {
		if (token !== get().loadToken) return;
		const { appFilter } = get();
		// Keep the chosen app across tables when it is still offered.
		const keepFilter = appFilter === "all" || data.apps.some((a) => a.id === appFilter);
		set({
			status: data.error ? "unavailable" : "loaded",
			error: data.error ?? null,
			commands: data.commands,
			apps: data.apps,
			appFilter: keepFilter ? appFilter : "all",
		});
	},

	reset() {
		set((s) => ({
			tableLogicalName: null,
			status: "idle",
			error: null,
			commands: [],
			apps: [],
			selectedCommandId: null,
			// An app of the previous connection (#120) or table.
			appFilter: "all",
			loadToken: s.loadToken + 1,
		}));
	},

	setAppFilter(filter) {
		set({ appFilter: filter ? filter.toLowerCase() : "all" });
	},

	openDialog(dialog) {
		set({ dialog });
	},

	closeDialog() {
		set({ dialog: null });
	},

	setSolutionCommandIds(key, ids) {
		set({ solutionKey: key, solutionCommandIds: ids });
	},

	selectCommand(id) {
		// A modern command and a classic button are never selected together.
		if (id) useSelectionStore.getState().clearSelection();
		set({ selectedCommandId: id });
	},
}));

// Selecting a classic button, or moving to another tab / location, ends the
// modern selection so it can't reappear later. (A table change clears it in beginLoad.)
useSelectionStore.subscribe((s, prev) => {
	if (!useModernCommandStore.getState().selectedCommandId) return;
	const classicSelected = !!s.selectedButtonId && s.selectedButtonId !== prev.selectedButtonId;
	if (classicSelected || s.location !== prev.location || s.tabId !== prev.tabId) {
		useModernCommandStore.setState({ selectedCommandId: null });
	}
});
