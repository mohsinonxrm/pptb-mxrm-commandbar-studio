/**
 * #210: modern-command changes are pending changes like the ribbon's: undo, history and drafts
 * cover them, and Publish writes them after the ribbons.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { hasPendingChanges, useRibbonStore } from "@/store/ribbonStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { useSelectionStore } from "@/store/selectionStore";
import { mapAppActionRow, mapAppActionRows } from "@/services/modernCommands";
import { emptyModernDraft, type ModernCommandDraft } from "@/services/modernCommandDraft";
import {
	applyModernChanges,
	groupIdOf,
	modernChangeKey,
	pendingSolutionIds,
	remapModernChanges,
	stageModernChange,
	summarizeModernChanges,
	type ModernChange,
} from "@/services/modernChanges";
import { publishModernChanges } from "@/services/dataverse/modernCommandWriteService";
import { usePublishPlan, MODERN_SCOPE } from "@/hooks/usePublishPlan";
import { ModernCommandDialog } from "@/components/modals/ModernCommandDialog";
import { PropertiesPane } from "@/components/properties-pane/PropertiesPane";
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

const ENTITY = {
	logicalName: "cbstest_ribbontest",
	metadataId: "6cae1298-78d2-f111-a05b-70a8a5afa3c5",
};
const draft = (over: Partial<ModernCommandDraft> = {}): ModernCommandDraft => ({
	...emptyModernDraft({ prefix: "cbstest", location: 1, sequence: 100, appModuleId: null }),
	label: "Approve",
	name: "cbstest.Approve",
	library: "cbstest_/scripts/approve.js",
	functionName: "Cbs.approve",
	...over,
});
const loaded = (id: string, over: Record<string, unknown> = {}) =>
	mapAppActionRow({
		appactionid: id,
		name: `cbstest.${id}`,
		buttonlabeltext: `Label ${id}`,
		location: 1,
		context: 1,
		contextvalue: ENTITY.logicalName,
		sequence: 10,
		versionnumber: 7,
		...over,
	})!;

describe("#210 folding changes", () => {
	it("folds an edit of a command not created yet into its create", () => {
		let list = stageModernChange([], { kind: "create", id: "new:a", draft: draft() });
		list = stageModernChange(list, {
			kind: "update",
			id: "new:a",
			draft: draft({ label: "Approve all", parentId: "ignored" }),
			label: "Approve",
		});
		expect(list).toEqual([
			{ kind: "create", id: "new:a", draft: draft({ label: "Approve all", parentId: null }) },
		]);
	});

	it("keeps one update per loaded command, with the version of its latest edit (#210 review)", () => {
		let list = stageModernChange([], {
			kind: "update",
			id: "x",
			draft: draft({ label: "One" }),
			label: "Old",
			version: "7",
		});
		list = stageModernChange(list, {
			kind: "update",
			id: "x",
			draft: draft({ label: "Two" }),
			label: "One",
			version: "8",
		});
		expect(list).toHaveLength(1);
		// After a conflict, reloading and editing again takes the version as loaded now.
		expect(list[0]).toMatchObject({ draft: { label: "Two" }, label: "Old", version: "8" });
	});

	it("drops a new menu with its group and items when it's deleted before Publish", () => {
		let list = stageModernChange([], {
			kind: "create",
			id: "new:m",
			draft: draft({ type: "dropdown" }),
		});
		list = stageModernChange(list, {
			kind: "create",
			id: "new:i",
			draft: draft({ label: "Item", parentId: groupIdOf("new:m") }),
		});
		list = stageModernChange(list, {
			kind: "create",
			id: "new:other",
			draft: draft({ label: "Other" }),
		});
		list = stageModernChange(list, { kind: "delete", id: "new:m", label: "Approve" });
		expect(list.map((c) => c.id)).toEqual(["new:other"]);
	});

	it("replaces an update of a loaded command by its delete, and drops items about to be added", () => {
		let list = stageModernChange([], {
			kind: "update",
			id: "x",
			draft: draft(),
			label: "X",
			version: "7",
		});
		list = stageModernChange(list, {
			kind: "create",
			id: "new:i",
			draft: draft({ parentId: groupIdOf("x") }),
		});
		list = stageModernChange(list, { kind: "delete", id: "x", label: "X", version: "9" });
		expect(list).toEqual([{ kind: "delete", id: "x", label: "X", version: "9" }]);
	});

	it("drops what's pending inside a loaded menu when it's deleted (#210 review)", () => {
		let list = stageModernChange([], {
			kind: "create",
			id: "new:i",
			draft: draft({ label: "Item", parentId: "group-guid" }),
		});
		list = stageModernChange(list, {
			kind: "update",
			id: "item-guid",
			draft: draft(),
			label: "Old item",
		});
		list = stageModernChange(list, {
			kind: "create",
			id: "new:other",
			draft: draft({ label: "Other" }),
		});
		list = stageModernChange(list, {
			kind: "delete",
			id: "menu-guid",
			label: "Menu",
			inside: ["group-guid", "item-guid"],
		});
		expect(list.map((c) => `${c.kind}:${c.id}`)).toEqual([
			"create:new:other",
			"delete:menu-guid",
		]);
	});

	it("points what's left at the commands Publish created (#210 review)", () => {
		const left: ModernChange[] = [
			{
				kind: "create",
				id: "new:i2",
				draft: draft({ label: "Item 2", parentId: groupIdOf("new:m") }),
			},
			{ kind: "createGroup", id: groupIdOf("new:x"), menuId: "new:x", menu: draft() },
			{ kind: "addToSolution", id: "a", label: "A", ids: ["a", "new:m"] },
			{ kind: "update", id: "u", draft: draft(), label: "U" },
		];
		const created = new Map([
			["new:m", "menu-guid"],
			[groupIdOf("new:m"), "group-guid"],
			["new:x", "x-guid"],
		]);
		expect(remapModernChanges(left, created)).toEqual([
			{ ...left[0], draft: { ...draft({ label: "Item 2" }), parentId: "group-guid" } },
			{ ...left[1], menuId: "x-guid" },
			{ ...left[2], ids: ["a", "menu-guid"] },
			left[3],
		]);
		expect(remapModernChanges(left, new Map())).toBe(left);
	});
});

describe("#210 the commands as Publish will leave them", () => {
	it("adds new commands and a new menu's group, applies edits and removes deleted ones with their items", () => {
		const menu = loaded("menu", { type: 1 });
		const group = loaded("group", { type: 3, _parentappactionid_value: "menu" });
		const item = loaded("item", { _parentappactionid_value: "group" });
		const kept = loaded("kept");
		const changes: ModernChange[] = [
			{ kind: "create", id: "new:d", draft: draft({ type: "split", label: "Split" }) },
			{
				kind: "update",
				id: "kept",
				draft: draft({ label: "Kept, renamed", sequence: 5 }),
				label: "Label kept",
			},
			{ kind: "delete", id: "menu", label: "Label menu" },
		];
		const out = applyModernChanges([menu, group, item, kept], changes, ENTITY);
		expect(out.map((c) => [c.id, c.label, c.pending ?? ""])).toEqual([
			["kept", "Kept, renamed", "update"],
			["new:d", "Split", "create"],
			["new:d#group", "Split", "create"],
		]);
		const created = out.find((c) => c.id === "new:d")!;
		expect(created).toMatchObject({
			type: "split",
			layer: "unmanaged",
			scope: "entity",
			contextValue: ENTITY.logicalName,
			action: "javascript",
			jsWebResourceName: "cbstest_/scripts/approve.js",
		});
		expect(out.find((c) => c.id === "new:d#group")).toMatchObject({
			type: "group",
			parentId: "new:d",
		});
		expect(out.find((c) => c.id === "kept")!.sequence).toBe(5);
	});

	it("counts new commands and added ones as in the solution, and lists each change", () => {
		const changes: ModernChange[] = [
			{ kind: "create", id: "new:d", draft: draft({ type: "dropdown", label: "Menu" }) },
			{ kind: "addToSolution", id: "x", label: "X", ids: ["x", "xg"] },
			{ kind: "update", id: "y", draft: draft({ label: "Y2" }), label: "Y" },
			{ kind: "delete", id: "z", label: "Z" },
			{ kind: "create", id: "new:g", draft: draft({ label: "All", scope: "all" }) },
		];
		expect([...pendingSolutionIds(changes)].sort()).toEqual(
			["new:d", "new:d#group", "new:g", "new:g#group", "x", "xg"].sort(),
		);
		expect(
			summarizeModernChanges(changes).map((r) => [r.action, r.name, r.detail ?? ""]),
		).toEqual([
			["Create modern dropdown", "Menu", ""],
			["Add modern command", "X", "to the solution"],
			["Change modern command", "Y", "to “Y2”"],
			["Delete modern command", "Z", ""],
			["Create modern button", "All", "for every entity"],
		]);
	});
});

describe("#210 in the workspace", () => {
	beforeEach(() => {
		useRibbonStore.getState().resetWorkspace();
	});

	it("is an undo step, is pending, and leaves history once published", () => {
		const store = () => useRibbonStore.getState();
		store().stageModernChange(
			{ kind: "create", id: "new:a", draft: draft() },
			{ op: "Create modern command", target: "Approve" },
		);
		store().stageModernChange(
			{ kind: "delete", id: "x", label: "X" },
			{ op: "Delete modern command", target: "X" },
		);
		expect(store().modernChanges).toHaveLength(2);
		expect(hasPendingChanges(store())).toBe(true);
		expect(store().past.map((e) => e.op)).toEqual([
			"Create modern command",
			"Delete modern command",
		]);

		store().undo();
		expect(store().modernChanges.map((c) => c.id)).toEqual(["new:a"]);
		store().redo();
		expect(store().modernChanges).toHaveLength(2);

		// Publish wrote the create: undo can't bring it back as pending.
		store().markModernPublished([modernChangeKey(store().modernChanges[0])]);
		expect(store().modernChanges.map((c) => c.id)).toEqual(["x"]);
		expect(
			store()
				.past.flatMap((e) => e.snapshot.modernChanges ?? [])
				.map((c) => c.id),
		).not.toContain("new:a");
		store().markModernPublished(["delete:x"]);
		expect(store().modernChanges).toEqual([]);
		expect(hasPendingChanges(store())).toBe(false);
		expect(store().mutationsSincePublish).toBe(0);
	});

	it("is listed and counted by the publish plan, as a step after the ribbons", () => {
		useSessionStore.setState({
			activeEntity: {
				...ENTITY,
				displayName: "CBS Ribbon Test",
				isCustomEntity: true,
				isIntersect: false,
			},
		});
		let plan: ReturnType<typeof usePublishPlan> | null = null;
		function Probe() {
			plan = usePublishPlan();
			return null;
		}
		const container = document.createElement("div");
		const root = createRoot(container);
		useRibbonStore
			.getState()
			.stageModernChange(
				{ kind: "create", id: "new:a", draft: draft() },
				{ op: "Create modern command", target: "Approve" },
			);
		act(() => root.render(<Probe />));
		expect(plan!.scopes).toEqual([MODERN_SCOPE]);
		expect(plan!.changes.map((c) => c.action)).toEqual(["Create modern button"]);
		act(() => root.unmount());
		useSessionStore.setState({ activeEntity: null });
	});
});

describe("#210 writing them at Publish", () => {
	const create = vi.fn();
	const update = vi.fn();
	const del = vi.fn();
	const execute = vi.fn();
	const queryData = vi.fn();
	const guard = vi.fn(() => Promise.resolve());
	const target = {
		entityLogicalName: ENTITY.logicalName,
		entityMetadataId: ENTITY.metadataId,
		solutionUniqueName: "CBSLiveTest",
		publisherPrefix: "cbstest",
		connection: "https://p210.example",
	};
	let versions: Record<string, number | undefined>;
	beforeEach(() => {
		for (const f of [create, update, del, execute, queryData, guard]) f.mockReset();
		guard.mockResolvedValue(undefined);
		versions = { x: 7, y: 7 };
		let n = 0;
		create.mockImplementation(() =>
			Promise.resolve({ id: `AAAAAAAA-0000-0000-0000-00000000000${++n}` }),
		);
		execute.mockResolvedValue({});
		update.mockResolvedValue(undefined);
		del.mockResolvedValue(undefined);
		queryData.mockImplementation((url: string) => {
			if (url.startsWith("solutioncomponentdefinitions"))
				return Promise.resolve({
					value: [{ primaryentityname: "appaction", solutioncomponenttype: 10348 }],
				});
			if (url.startsWith("webresourceset"))
				return Promise.resolve({
					value: [
						{
							webresourceid: "w",
							name: "cbstest_/scripts/approve.js",
							webresourcetype: 3,
						},
					],
				});
			const id = /appactionid eq (\S+)/.exec(url)?.[1] ?? "";
			return Promise.resolve({
				value: versions[id] === undefined ? [] : [{ versionnumber: versions[id] }],
			});
		});
		(window as { dataverseAPI?: unknown }).dataverseAPI = {
			create,
			update,
			delete: del,
			execute,
			queryData,
		};
	});
	afterEach(() => {
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
	});

	it("writes in order, putting a new menu's items in the group it just created", async () => {
		const changes: ModernChange[] = [
			{
				kind: "create",
				id: "new:m",
				draft: draft({ type: "dropdown", library: "", functionName: "" }),
			},
			{
				kind: "create",
				id: "new:i",
				draft: draft({ label: "Item", parentId: groupIdOf("new:m") }),
			},
			{ kind: "update", id: "x", draft: draft({ label: "X2" }), label: "X", version: "7" },
			{ kind: "delete", id: "y", label: "Y", version: "7" },
		];
		const result = await publishModernChanges(changes, target, guard);
		expect(result.error).toBeUndefined();
		expect(result.done).toEqual(changes.map(modernChangeKey));
		expect(result.created).toEqual(
			new Map([
				["new:m", "aaaaaaaa-0000-0000-0000-000000000001"],
				["new:m#group", "aaaaaaaa-0000-0000-0000-000000000002"],
				["new:i", "aaaaaaaa-0000-0000-0000-000000000003"],
			]),
		);
		expect(create.mock.calls[2][1]["ParentAppActionId@odata.bind"]).toBe(
			"/appactions(aaaaaaaa-0000-0000-0000-000000000002)",
		);
		expect(update.mock.calls[0].slice(0, 2)).toEqual(["appaction", "x"]);
		expect(del).toHaveBeenCalledWith("appaction", "y");
	});

	it("stops at a command someone changed since it was loaded, leaving it and the rest pending", async () => {
		versions.x = 8;
		const changes: ModernChange[] = [
			{ kind: "update", id: "x", draft: draft(), label: "X", version: "7" },
			{ kind: "delete", id: "y", label: "Y", version: "7" },
		];
		const result = await publishModernChanges(changes, target, guard);
		expect(result.done).toEqual([]);
		expect(result.error).toEqual({
			key: "update:x",
			message:
				"X was changed in Dataverse after it was loaded. Reload the entity to see that change, then make yours again.",
		});
		expect(update).not.toHaveBeenCalled();
		expect(del).not.toHaveBeenCalled();
	});

	it("counts a delete or an update of a command that's gone as done (#210 review)", async () => {
		versions = {};
		const result = await publishModernChanges(
			[
				{ kind: "delete", id: "y", label: "Y", version: "7" },
				{ kind: "update", id: "x", draft: draft(), label: "X", version: "7" },
			],
			target,
			guard,
		);
		expect(result.done).toEqual(["delete:y", "update:x"]);
		expect(result.error).toBeUndefined();
		expect(del).not.toHaveBeenCalled();
		expect(update).not.toHaveBeenCalled();
	});

	it("reports each update's earlier version, so the read back waits for it (#210 review)", async () => {
		const result = await publishModernChanges(
			[{ kind: "update", id: "x", draft: draft(), label: "X", version: "7" }],
			target,
			guard,
		);
		expect(result.updated).toEqual(new Map([["x", "7"]]));
	});

	it("finishes a new menu's items on a later Publish after a run stopped half way (#210 review)", async () => {
		const store = () => useRibbonStore.getState();
		store().resetWorkspace();
		const stage = (c: ModernChange) => store().stageModernChange(c, { op: "x", target: "x" });
		stage({
			kind: "create",
			id: "new:m",
			draft: draft({ type: "dropdown", library: "", functionName: "" }),
		});
		stage({
			kind: "create",
			id: "new:i1",
			draft: draft({ label: "One", parentId: groupIdOf("new:m") }),
		});
		stage({
			kind: "create",
			id: "new:i2",
			draft: draft({ label: "Two", parentId: groupIdOf("new:m") }),
		});
		// The menu and its group are created, then item one fails.
		create
			.mockResolvedValueOnce({ id: "MENU0000-0000-0000-0000-000000000001" })
			.mockResolvedValueOnce({ id: "GROUP000-0000-0000-0000-000000000001" })
			.mockRejectedValueOnce(new Error("busy"));
		const first = await publishModernChanges(store().modernChanges, target, guard);
		expect(first.error?.key).toBe("create:new:i1");
		store().markModernPublished(first.done, first.created);
		expect(
			store().modernChanges.map((c) => (c.kind === "create" ? c.draft.parentId : "")),
		).toEqual(["group000-0000-0000-0000-000000000001", "group000-0000-0000-0000-000000000001"]);
		// Publish again: both items go in the group created the first time.
		create.mockReset();
		create.mockImplementation(() =>
			Promise.resolve({ id: "ITEM0000-0000-0000-0000-000000000001" }),
		);
		const second = await publishModernChanges(store().modernChanges, target, guard);
		expect(second.error).toBeUndefined();
		expect(create.mock.calls.map((c) => c[1]["ParentAppActionId@odata.bind"])).toEqual([
			"/appactions(group000-0000-0000-0000-000000000001)",
			"/appactions(group000-0000-0000-0000-000000000001)",
		]);
		store().resetWorkspace();
	});

	it("doesn't create a command twice when adding it to the solution failed", async () => {
		execute.mockRejectedValueOnce(new Error("no privilege"));
		const result = await publishModernChanges(
			[{ kind: "create", id: "new:a", draft: draft() }],
			target,
			guard,
		);
		expect(result.done).toEqual(["create:new:a"]);
		expect(result.created.get("new:a")).toBe("aaaaaaaa-0000-0000-0000-000000000001");
		expect(result.error?.message).toMatch(
			/^Approve was created, but then this failed: no privilege/,
		);
	});

	it("stops when cancelled", async () => {
		const controller = new AbortController();
		controller.abort();
		const result = await publishModernChanges(
			[{ kind: "create", id: "new:a", draft: draft() }],
			target,
			guard,
			{ signal: controller.signal },
		);
		expect(result).toMatchObject({ done: [], cancelled: true });
		expect(create).not.toHaveBeenCalled();
	});
});

describe("#210 in the dialog and the properties pane", () => {
	let container: HTMLDivElement;
	let root: Root;
	const ribbon = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: ENTITY.logicalName,
		tabs: [],
	});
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
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad(ENTITY.logicalName), { apps: [], commands: mapAppActionRows([]) });
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useModernCommandStore.getState().closeDialog();
		useSessionStore.setState({ activeSolution: null, activeEntity: null });
	});

	it("adds a loaded menu's missing group with its first item, as one undo step (#210 review)", async () => {
		useRibbonStore.setState({ modernChanges: [], past: [] });
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<ModernCommandDialog />
				</FluentProvider>,
			),
		);
		act(() =>
			useModernCommandStore.getState().openDialog({
				kind: "create",
				locations: [1],
				menu: "Menu",
				needsGroup: {
					menuId: "menu-guid",
					menu: draft({ type: "dropdown", label: "Menu" }),
				},
				draft: draft({
					label: "Item",
					parentId: groupIdOf("menu-guid"),
					library: "",
					functionName: "",
				}),
			}),
		);
		await act(async () => {
			[...document.querySelectorAll("button")]
				.find((b) => b.textContent === "Add command")!
				.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(useRibbonStore.getState().modernChanges.map((c) => c.kind)).toEqual([
			"createGroup",
			"create",
		]);
		expect(useRibbonStore.getState().past).toHaveLength(1);
		useRibbonStore.setState({ modernChanges: [] });
	});

	it("adds a new command as a pending change, shown as new and unpublished", async () => {
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<ModernCommandDialog />
					<PropertiesPane />
				</FluentProvider>,
			),
		);
		act(() =>
			useModernCommandStore.getState().openDialog({
				kind: "create",
				locations: [1],
				draft: draft({ library: "", functionName: "" }),
			}),
		);
		expect(document.body.textContent).toContain("Publish creates it in CBS Live Test");
		await act(async () => {
			[...document.querySelectorAll("button")]
				.find((b) => b.textContent === "Add command")!
				.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		const changes = useRibbonStore.getState().modernChanges;
		expect(changes).toHaveLength(1);
		expect(changes[0]).toMatchObject({ kind: "create", draft: { label: "Approve" } });
		expect(useModernCommandStore.getState().selectedCommandId).toBe(changes[0].id);
		const pane = container.querySelector('[aria-label="Modern command properties"]')!;
		expect(pane.textContent).toContain("New, unpublished");
		expect(pane.textContent).toContain("In CBS Live Test");
		expect(pane.textContent).toContain("go out with Publish");
	});
});
