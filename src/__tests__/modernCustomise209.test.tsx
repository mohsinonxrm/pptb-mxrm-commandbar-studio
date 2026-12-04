/**
 * #209: customise Microsoft's (or another solution's) modern commands in an Active layer: relabel,
 * hide, fall back to the classic button, and revert.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { PropertiesPane } from "@/components/properties-pane/PropertiesPane";
import { ModernCommandDialog } from "@/components/modals/ModernCommandDialog";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import { mapAppActionRow, mapAppActionRows } from "@/services/modernCommands";
import {
	appActionRecord,
	draftOfCommand,
	draftProblems,
	modernCustomisability,
	type ModernCommandDraft,
} from "@/services/modernCommandDraft";
import {
	applyModernChanges,
	pendingSolutionIds,
	stageModernChange,
	summarizeModernChanges,
	type ModernChange,
} from "@/services/modernChanges";
import {
	publishModernChanges,
	revertModernCommand,
	updateModernCommand,
} from "@/services/dataverse/modernCommandWriteService";
import { ACTIVE_SOLUTION_ID } from "@/types/modernCommand";
import type { RibbonDefinition, RibbonLocation } from "@/types/ribbon";
import type { Solution } from "@/types/solution";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const REFRESH = "e4011011-a0c5-4907-ae04-e668e9bb9877";
const SYSTEM_APP_ACTIONS = "6a4f84e6-bbb2-43b5-8e68-ccba1033dd5a";
const ENTITY = {
	logicalName: "cbstest_ribbontest",
	metadataId: "6cae1298-78d2-f111-a05b-70a8a5afa3c5",
};

/** Microsoft's migrated Refresh, as read live (#209). */
const refreshRow = (over: Record<string, unknown> = {}) => ({
	appactionid: REFRESH,
	name: "Mscrm.HomepageGrid.{!EntityLogicalName}.RefreshModernButton",
	uniquename: "msdyn_Mscrm.HomepageGrid.{!EntityLogicalName}.RefreshModernButton!1",
	buttonlabeltext: "Refresh",
	location: 1,
	context: 0,
	type: 0,
	sequence: 1000700010,
	origin: 1,
	ismanaged: true,
	solutionid: SYSTEM_APP_ACTIONS,
	versionnumber: 7299246,
	onclickeventtype: 2,
	onclickeventjavascriptfunctionname: "XrmCore.Commands.Refresh.refreshCommand",
	onclickeventjavascriptparameters: '[{"type":12,"value":null}]',
	"_onclickeventjavascriptwebresourceid_value@OData.Community.Display.V1.FormattedValue":
		"Main_system_library.js",
	visibilitytype: 2,
	...over,
});
const refresh = (over: Record<string, unknown> = {}) => mapAppActionRow(refreshRow(over))!;
const ctx = {
	...ENTITY,
	entityLogicalName: ENTITY.logicalName,
	entityMetadataId: ENTITY.metadataId,
	webResourceId: "w",
};

describe("#209 a layer with only what changed", () => {
	it("writes only the fields a customisation changes", () => {
		const original = draftOfCommand(refresh()).draft;
		const record = (draft: ModernCommandDraft) =>
			appActionRecord(draft, ctx, { create: false, original });
		expect(record({ ...original, label: "Reload" })).toEqual({ buttonlabeltext: "Reload" });
		expect(record({ ...original, hidden: true })).toEqual({ hidden: true });
		expect(record({ ...original, disabled: true })).toEqual({ isdisabled: true });
		expect(record(original)).toEqual({});
		// Without the original, an update sends everything, isdisabled included.
		expect(appActionRecord(original, ctx, { create: false })).toMatchObject({
			buttonlabeltext: "Refresh",
			isdisabled: false,
		});
	});

	it("customises managed commands, but not Power Fx ones, groups or unmanaged ones", () => {
		expect(modernCustomisability(refresh())).toEqual({ customisable: true });
		expect(modernCustomisability(refresh({ solutionid: ACTIVE_SOLUTION_ID }))).toEqual({
			customisable: true,
		});
		expect(modernCustomisability(refresh({ onclickeventtype: 1 })).customisable).toBe(false);
		expect(modernCustomisability(refresh({ type: 3 })).customisable).toBe(false);
		expect(modernCustomisability(refresh({ ismanaged: false })).customisable).toBe(false);
	});
});

describe("#209 review fixes", () => {
	it("creates a new command switched on, even from a turned-off one", () => {
		const draft = { ...draftOfCommand(refresh({ isdisabled: true })).draft };
		expect(draft.disabled).toBe(true);
		expect(appActionRecord(draft, ctx, { create: true, uniqueName: "u" }).isdisabled).toBe(
			false,
		);
	});

	it("drops a customisation that ends where it started", () => {
		const original = draftOfCommand(refresh()).draft;
		const hide: ModernChange = {
			kind: "update",
			id: REFRESH,
			draft: { ...original, hidden: true },
			label: "Refresh",
			version: "1",
			original,
		};
		const show: ModernChange = { ...hide, draft: { ...original } };
		expect(stageModernChange(stageModernChange([], hide), show)).toEqual([]);
		expect(stageModernChange([], show)).toEqual([]);
	});

	it("doesn't check an action a customisation doesn't change", () => {
		const original = { ...draftOfCommand(refresh()).draft, library: "", functionName: "Xrm.f" };
		expect(draftProblems({ ...original, hidden: true }, original.name, original)).toEqual([]);
		expect(draftProblems({ ...original, hidden: true })).toEqual([
			"Enter both the library and the function, or neither.",
		]);
	});
});

describe("#209 pending customisations", () => {
	const original = () => draftOfCommand(refresh()).draft;
	const customise = (
		patch: Partial<ModernCommandDraft>,
		version = "7299246",
	): Extract<ModernChange, { kind: "update" }> => ({
		kind: "update",
		id: REFRESH,
		draft: { ...original(), ...patch },
		label: "Refresh",
		version,
		original: original(),
	});

	it("keeps the first original across customisations, and lists them in words", () => {
		let list = stageModernChange([], customise({ hidden: true }));
		list = stageModernChange(list, {
			...customise({ hidden: true, label: "Reload" }),
			original: { ...original(), label: "ignored" },
		});
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			original: { label: "Refresh" },
			draft: { label: "Reload" },
		});
		expect(summarizeModernChanges(list)[0]).toEqual({
			kind: "change",
			action: "Customise modern command",
			name: "Refresh",
			detail: "to “Reload”, hidden",
		});
		expect(summarizeModernChanges([customise({ disabled: true })])[0].detail).toBe(
			"the classic button instead",
		);
		expect(pendingSolutionIds(list).has(REFRESH)).toBe(true);
	});

	it("reverts: drops the pending customisation, and removes the layer only when there is one", () => {
		const pending = stageModernChange([], customise({ hidden: true }));
		expect(
			stageModernChange(pending, {
				kind: "revert",
				id: REFRESH,
				label: "Refresh",
				layered: false,
			}),
		).toEqual([]);
		const revert: ModernChange = {
			kind: "revert",
			id: REFRESH,
			label: "Refresh",
			version: "21298034",
			layered: true,
		};
		const list = stageModernChange(pending, revert);
		expect(list).toEqual([revert]);
		expect(stageModernChange(list, revert)).toEqual([revert]);
		expect(summarizeModernChanges(list)[0]).toMatchObject({
			action: "Revert modern command",
			detail: "to its managed layer",
		});
	});

	it("shows a customised command as it'll be, and a reverted one as pending", () => {
		const loaded = [refresh({ solutionid: ACTIVE_SOLUTION_ID })];
		const [hidden] = applyModernChanges(
			loaded,
			[customise({ hidden: true, disabled: true })],
			ENTITY,
		);
		expect(hidden).toMatchObject({ hidden: true, disabled: true, pending: "update" });
		const [reverted] = applyModernChanges(
			loaded,
			[{ kind: "revert", id: REFRESH, label: "Refresh", layered: true }],
			ENTITY,
		);
		expect(reverted).toMatchObject({ pending: "revert", layer: "customised" });
	});
});

describe("#209 writing", () => {
	const update = vi.fn();
	const execute = vi.fn();
	const queryData = vi.fn();
	const guard = vi.fn(() => Promise.resolve());
	const target = {
		entityLogicalName: ENTITY.logicalName,
		entityMetadataId: ENTITY.metadataId,
		solutionUniqueName: "CBSLiveTest",
		publisherPrefix: "cbstest",
		connection: "https://c209.example",
	};
	let member = true;
	beforeEach(() => {
		for (const f of [update, execute, queryData, guard]) f.mockReset();
		guard.mockResolvedValue(undefined);
		update.mockResolvedValue(undefined);
		execute.mockResolvedValue({});
		member = true;
		queryData.mockImplementation((url: string) => {
			if (url.startsWith("solutioncomponentdefinitions"))
				return Promise.resolve({
					value: [{ primaryentityname: "appaction", solutioncomponenttype: 10348 }],
				});
			if (url.startsWith("webresourceset"))
				return Promise.resolve({
					value: [
						{ webresourceid: "w", name: "Main_system_library.js", webresourcetype: 3 },
					],
				});
			if (url.startsWith("solutions?"))
				return Promise.resolve({
					value: [{ solutionid: "33333333-3333-3333-3333-333333333333" }],
				});
			if (url.startsWith("solutioncomponents?"))
				return Promise.resolve({ value: member ? [{ solutioncomponentid: "s" }] : [] });
			if (url.startsWith("appactions?"))
				return Promise.resolve({ value: [{ versionnumber: 7299246 }] });
			return Promise.resolve({});
		});
		(window as { dataverseAPI?: unknown }).dataverseAPI = { update, execute, queryData };
	});
	afterEach(() => {
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
	});

	it("customises with a PATCH of what changed, then adds the command to the solution", async () => {
		const original = draftOfCommand(refresh()).draft;
		const result = await updateModernCommand(
			REFRESH,
			{ ...original, label: "Reload" },
			target,
			guard,
			original,
		);
		expect(result.ok).toBe(true);
		expect(update).toHaveBeenCalledWith("appaction", REFRESH, { buttonlabeltext: "Reload" });
		expect(execute.mock.calls[0][0]).toMatchObject({
			operationName: "AddSolutionComponent",
			parameters: {
				ComponentId: REFRESH,
				ComponentType: 10348,
				SolutionUniqueName: "CBSLiveTest",
			},
		});
		// Nothing changed: no PATCH, but it still joins the solution.
		update.mockClear();
		await updateModernCommand(REFRESH, original, target, guard, original);
		expect(update).not.toHaveBeenCalled();
	});

	it("reverts by RemoveActiveCustomizations' URL with the Guid, then leaves the solution", async () => {
		const result = await revertModernCommand(REFRESH, "Refresh", target, guard);
		expect(result.ok).toBe(true);
		expect(queryData.mock.calls.map((c) => c[0])).toContain(
			`RemoveActiveCustomizations(SolutionComponentName='appaction',ComponentId=${REFRESH})`,
		);
		expect(execute.mock.calls[0][0]).toEqual({
			operationName: "RemoveSolutionComponent",
			operationType: "action",
			parameters: {
				SolutionComponent: {
					"@odata.type": "Microsoft.Dynamics.CRM.solutioncomponent",
					solutioncomponentid: REFRESH,
				},
				ComponentType: 10348,
				SolutionUniqueName: "CBSLiveTest",
			},
		});
		// Not in the solution: nothing to take out.
		member = false;
		execute.mockClear();
		await revertModernCommand(REFRESH, "Refresh", target, guard);
		expect(execute).not.toHaveBeenCalled();
		expect((await revertModernCommand("not-a-guid", "X", target, guard)).ok).toBe(false);
	});

	it("joins the solution before the PATCH, and leaves it before the revert, so a retry still matches", async () => {
		const original = draftOfCommand(refresh()).draft;
		await updateModernCommand(REFRESH, { ...original, hidden: true }, target, guard, original);
		expect(execute.mock.invocationCallOrder[0]).toBeLessThan(
			update.mock.invocationCallOrder[0],
		);
		// A customisation that keeps the library doesn't look it up.
		expect(queryData.mock.calls.some((c) => String(c[0]).startsWith("webresourceset"))).toBe(
			false,
		);
		execute.mockClear();
		queryData.mockClear();
		await revertModernCommand(REFRESH, "Refresh", target, guard);
		const removeAt = execute.mock.invocationCallOrder[0];
		const revertAt =
			queryData.mock.invocationCallOrder[
				queryData.mock.calls.findIndex((c) =>
					String(c[0]).startsWith("RemoveActiveCustomizations"),
				)
			];
		expect(removeAt).toBeLessThan(revertAt);
	});

	it("stops reverting when the publish is cancelled", async () => {
		const controller = new AbortController();
		controller.abort();
		const result = await revertModernCommand(
			REFRESH,
			"Refresh",
			target,
			guard,
			{},
			controller.signal,
		);
		expect(result).toMatchObject({
			ok: false,
			error: "Not reverted: you cancelled the publish.",
		});
	});

	it("waits while another metadata job holds the customization lock", async () => {
		let calls = 0;
		queryData.mockImplementation((url: string) => {
			if (url.startsWith("RemoveActiveCustomizations")) {
				calls += 1;
				if (calls === 1)
					return Promise.reject(
						new Error(
							"0x8004f077: RemoveActiveCustomizationService failed to acquire customization lock. Another metadata process is in progress.",
						),
					);
			}
			return Promise.resolve({ value: [] });
		});
		const sleep = vi.fn(() => Promise.resolve());
		const progress: string[] = [];
		const result = await revertModernCommand(REFRESH, "Refresh", target, guard, {
			sleep,
			onProgress: (m) => progress.push(m),
		});
		expect(result.ok).toBe(true);
		expect(calls).toBe(2);
		expect(sleep).toHaveBeenCalledTimes(1);
		expect(progress).toEqual([
			"Reverting Refresh: another metadata job holds Dataverse's customization lock — retrying in 15 s…",
		]);
	});

	it("publishes a customisation and a revert, checking each command's version first", async () => {
		const original = draftOfCommand(refresh()).draft;
		const result = await publishModernChanges(
			[
				{
					kind: "update",
					id: REFRESH,
					draft: { ...original, hidden: true },
					label: "Refresh",
					version: "7299246",
					original,
				},
				{
					kind: "revert",
					id: REFRESH,
					label: "Refresh",
					version: "7299246",
					layered: true,
				},
			],
			target,
			guard,
		);
		expect(result.error).toBeUndefined();
		expect(result.done).toEqual([`update:${REFRESH}`, `revert:${REFRESH}`]);
		expect(update).toHaveBeenCalledWith("appaction", REFRESH, { hidden: true });
		expect(result.updated.get(REFRESH)).toBe("7299246");
	});
});

describe("#209 in the properties pane", () => {
	let container: HTMLDivElement;
	let root: Root;
	const ribbon = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: ENTITY.logicalName,
		tabs: [],
	});
	const load = (rows: Record<string, unknown>[]) => {
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad(ENTITY.logicalName), {
			apps: [],
			commands: mapAppActionRows(rows),
		});
	};
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		useRibbonStore.getState().loadWorkspace({
			ribbons: {
				HomepageGrid: ribbon("HomepageGrid"),
				SubGrid: ribbon("SubGrid"),
				Form: ribbon("Form"),
				Application: { location: "Application", entityLogicalName: "", tabs: [] },
			},
			commands: [],
			displayRules: [],
			enableRules: [],
			locLabels: [],
		});
		useSessionStore.setState({
			activeEntity: {
				...ENTITY,
				displayName: "CBS Ribbon Test",
				isCustomEntity: true,
				isIntersect: false,
			},
			activeSolution: {
				id: "33333333-3333-3333-3333-333333333333",
				uniqueName: "CBSLiveTest",
				friendlyName: "CBS Live Test",
				isManaged: false,
				publisherPrefix: "cbstest",
			} as Solution,
		});
		useSelectionStore.getState().setLocation("HomepageGrid");
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useModernCommandStore.getState().closeDialog();
		useSessionStore.setState({ activeSolution: null, activeEntity: null });
	});
	const render = () =>
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<PropertiesPane />
					<ModernCommandDialog />
				</FluentProvider>,
			),
		);
	const select = () => act(() => useModernCommandStore.getState().selectCommand(REFRESH));
	const button = (text: string) =>
		[...container.querySelectorAll('[aria-label="Modern command properties"] button')].find(
			(b) => b.textContent === text,
		) as HTMLButtonElement | undefined;

	it("offers Customise, Hide and the classic button for Microsoft's migrated command", () => {
		load([refreshRow()]);
		render();
		select();
		expect(button("Customise")).toBeDefined();
		expect(button("Use the classic button")).toBeDefined();
		expect(button("Revert")).toBeUndefined();
		expect(container.textContent).toContain(
			"It's a managed command. Customise puts your changes in a layer over it",
		);
		act(() => button("Hide")!.click());
		const [change] = useRibbonStore.getState().modernChanges;
		expect(change).toMatchObject({
			kind: "update",
			id: REFRESH,
			version: "7299246",
			draft: { hidden: true },
			original: { hidden: false, label: "Refresh" },
		});
		// Now hidden and pending; Revert drops the pending change.
		expect(button("Show")).toBeDefined();
		expect(container.textContent).toContain("Changed, unpublished");
		act(() => button("Revert")!.click());
		expect(useRibbonStore.getState().modernChanges).toEqual([]);
	});

	it("reverts a customised command at Publish, and customises in a dialog without its action", () => {
		load([refreshRow({ solutionid: ACTIVE_SOLUTION_ID, buttonlabeltext: "Reload" })]);
		render();
		select();
		act(() => button("Revert")!.click());
		expect(useRibbonStore.getState().modernChanges).toEqual([
			{ kind: "revert", id: REFRESH, label: "Reload", version: "7299246", layered: true },
		]);
		expect(container.textContent).toContain("Revert, unpublished");
		expect(button("Customise")).toBeUndefined();

		act(() => useRibbonStore.setState({ modernChanges: [] }));
		act(() => button("Customise")!.click());
		expect(document.body.textContent).toContain("Customise Reload");
		expect(document.body.textContent).toContain(
			"It's a managed command: Publish puts these changes in a layer over it",
		);
		expect(document.body.textContent).not.toContain("Library");
		expect(document.body.textContent).toContain("The modern command shows");
	});
});
