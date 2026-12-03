/**
 * #208: create, edit and delete JavaScript modern commands in the working solution.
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
import { reloadModernCommands } from "@/hooks/useModernCommands";
import {
	MODERN_PARAMETER_KINDS,
	appActionRecord,
	defaultModernName,
	draftOfCommand,
	draftProblems,
	emptyModernDraft,
	groupRecord,
	modernEditability,
	newModernUniqueName,
	overrideBlocker,
	nextModernSequence,
	parseModernParameters,
	serializeModernParameters,
	writableLocationsFor,
	type ModernCommandDraft,
} from "@/services/modernCommandDraft";
import {
	createModernCommand,
	deleteModernCommand,
	updateModernCommand,
	type ModernWriteTarget,
} from "@/services/dataverse/modernCommandWriteService";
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

const ENTITY_MD = "608861bc-50a4-4c5f-a02c-21fe1943e2cf";
const SALES = "11111111-1111-1111-1111-111111111111";
const SOLUTION_ID = "33333333-3333-3333-3333-333333333333";
const SCRIPT_ID = "44444444-4444-4444-4444-444444444444";

const draft = (over: Partial<ModernCommandDraft> = {}): ModernCommandDraft => ({
	...emptyModernDraft({
		prefix: "cbstest",
		location: 1,
		sequence: 1000100020,
		appModuleId: null,
	}),
	label: "Approve",
	name: "cbstest.Approve",
	library: "cbstest_/scripts/approve.js",
	functionName: "Cbs.approve",
	parameters: [{ kind: "crm", type: 5, value: null }],
	...over,
});
const ctx = {
	entityLogicalName: "cbstest_ribbontest",
	entityMetadataId: ENTITY_MD,
	webResourceId: SCRIPT_ID,
};

describe("#208 parameters", () => {
	it("offers the parameter types matched against migrated commands, and reads them back", () => {
		expect(MODERN_PARAMETER_KINDS.map((k) => k.type).sort((a, b) => a - b)).toEqual([
			1, 2, 4, 5, 7, 8, 10, 12, 18, 20, 21, 23, 24,
		]);
		const json =
			'[{"type":5,"value":null},{"type":18,"value":true},{"type":20,"value":3},{"type":21,"value":"x"}]';
		const params = parseModernParameters(json)!;
		expect(params.map((p) => p.kind)).toEqual(["crm", "bool", "int", "string"]);
		expect(serializeModernParameters(params)).toBe(json);
		expect(parseModernParameters(undefined)).toEqual([]);
		// A type CBS doesn't know, or a value of the wrong kind, isn't edited.
		expect(parseModernParameters('[{"type":25,"value":null}]')).toBeUndefined();
		expect(parseModernParameters('[{"type":20,"value":"3"}]')).toBeUndefined();
		expect(parseModernParameters("not json")).toBeUndefined();
	});
});

describe("#208 drafts and records", () => {
	it("names a new command after its label, with a unique name of its own", () => {
		expect(defaultModernName("cbstest", "Send to ERP!")).toBe("cbstest.SendToERP");
		expect(defaultModernName("", "")).toBe("new.Command");
		expect(newModernUniqueName("cbstest", "Send to ERP", () => "ab12cd")).toBe(
			"cbstest_SendToERP_ab12cd",
		);
	});

	it("orders a new command after the location's top-level commands", () => {
		const c = (sequence: number, over: Record<string, unknown> = {}) =>
			mapAppActionRow({ appactionid: `x${sequence}`, location: 1, sequence, ...over })!;
		expect(nextModernSequence([], 1)).toBe(1000100010);
		expect(
			nextModernSequence(
				[
					c(100),
					c(300),
					c(900, { _parentappactionid_value: "p" }),
					c(5000, { location: 0 }),
				],
				1,
			),
		).toBe(310);
	});

	it("writes an entity command with its scope, app, action and solution-free record", () => {
		const record = appActionRecord(draft({ appModuleId: SALES }), ctx, {
			create: true,
			uniqueName: "cbstest_Approve_1",
		});
		expect(record).toMatchObject({
			name: "cbstest.Approve",
			uniquename: "cbstest_Approve_1",
			buttonlabeltext: "Approve",
			type: 0,
			location: 1,
			context: 1,
			contextvalue: "cbstest_ribbontest",
			"ContextEntity@odata.bind": `/entities(${ENTITY_MD})`,
			"AppModuleId@odata.bind": `/appmodules(${SALES})`,
			onclickeventtype: 2,
			onclickeventjavascriptfunctionname: "Cbs.approve",
			onclickeventjavascriptparameters: '[{"type":5,"value":null}]',
			"OnClickEventJavaScriptWebResourceId@odata.bind": `/webresourceset(${SCRIPT_ID})`,
			visibilitytype: 0,
			hidden: false,
			isdisabled: false,
		});
		expect(record).not.toHaveProperty("ParentAppActionId@odata.bind");
	});

	it("writes a global command without an entity, and a command without an action", () => {
		const record = appActionRecord(
			draft({ scope: "all" }),
			{ ...ctx, webResourceId: null },
			{
				create: true,
				uniqueName: "u",
			},
		);
		expect(record).toMatchObject({ context: 0, onclickeventtype: 0 });
		expect(record).not.toHaveProperty("contextvalue");
		expect(record).not.toHaveProperty("ContextEntity@odata.bind");
		expect(record).not.toHaveProperty("AppModuleId@odata.bind");
		expect(record.onclickeventjavascriptfunctionname).toBeNull();
	});

	it("leaves scope, app, location and parent alone on an update", () => {
		const record = appActionRecord(draft({ parentId: "p" }), ctx, { create: false });
		for (const key of [
			"type",
			"uniquename",
			"location",
			"context",
			"contextvalue",
			"ContextEntity@odata.bind",
			"AppModuleId@odata.bind",
			"ParentAppActionId@odata.bind",
		])
			expect(record).not.toHaveProperty(key);
		expect(record.buttonlabeltext).toBe("Approve");
	});

	it("puts a menu's items in a group under it", () => {
		const menu = draft({ type: "dropdown", scope: "entity", appModuleId: SALES });
		const record = appActionRecord(
			menu,
			{ ...ctx, webResourceId: null },
			{
				create: true,
				uniqueName: "u",
			},
		);
		expect(record).toMatchObject({ type: 1, onclickeventtype: 0 });
		expect(groupRecord(menu, "menu-id", ctx, "g")).toMatchObject({
			type: 3,
			name: "cbstest.Approve.Group",
			uniquename: "g",
			"ParentAppActionId@odata.bind": "/appactions(menu-id)",
			context: 1,
			"AppModuleId@odata.bind": `/appmodules(${SALES})`,
		});
		const item = appActionRecord(draft({ parentId: "group-id" }), ctx, {
			create: true,
			uniqueName: "i",
		});
		expect(item["ParentAppActionId@odata.bind"]).toBe("/appactions(group-id)");
	});

	it("leaves parameters it can't read and the command's visibility alone on an update (#208 review)", () => {
		const locked = appActionRecord(draft({ parameters: [], parametersLocked: true }), ctx, {
			create: false,
		});
		expect(locked).not.toHaveProperty("onclickeventjavascriptparameters");
		expect(locked).not.toHaveProperty("visibilitytype");
		expect(locked.onclickeventjavascriptfunctionname).toBe("Cbs.approve");
		// Removing the action clears them, locked or not.
		expect(
			appActionRecord(
				draft({ library: "", functionName: "", parametersLocked: true }),
				{
					...ctx,
					webResourceId: null,
				},
				{ create: false },
			).onclickeventjavascriptparameters,
		).toBeNull();
		expect(
			appActionRecord(draft(), ctx, { create: true, uniqueName: "u" }).visibilitytype,
		).toBe(0);
	});

	it("overrides only a global command a copy can carry", () => {
		const cmd = (over: Record<string, unknown>) =>
			mapAppActionRow({
				appactionid: "g",
				location: 1,
				context: 0,
				onclickeventtype: 2,
				...over,
			})!;
		expect(
			overrideBlocker(cmd({ onclickeventjavascriptparameters: '[{"type":5,"value":null}]' })),
		).toBeNull();
		expect(overrideBlocker(cmd({ onclickeventtype: 1 }))).toBe(
			"It uses Power Fx, which a copy can't carry.",
		);
		expect(
			overrideBlocker(
				cmd({ onclickeventjavascriptparameters: '[{"type":25,"value":null}]' }),
			),
		).toBe("Its parameters use a kind Command Bar Studio doesn't know.");
	});

	it("keeps a name the command already has, even one CBS wouldn't make", () => {
		expect(draftProblems(draft({ name: "Old name" }), "Old name")).toEqual([]);
		expect(draftProblems(draft({ name: "New name" }), "Old name")).toHaveLength(1);
	});

	it("says what a draft still needs", () => {
		expect(draftProblems(draft())).toEqual([]);
		expect(draftProblems(draft({ label: " ", name: "bad name" }))).toEqual([
			"Enter a label.",
			"The name can have letters, digits, dots, hyphens and underscores only.",
		]);
		expect(draftProblems(draft({ library: "" }))).toEqual([
			"Enter both the library and the function, or neither.",
		]);
		// A dropdown has no action.
		expect(draftProblems(draft({ type: "dropdown", library: "" }))).toEqual([]);
	});

	it("only grids and forms take new commands", () => {
		expect(writableLocationsFor("HomepageGrid")).toEqual([1]);
		expect(writableLocationsFor("SubGrid")).toEqual([2, 3]);
		expect(writableLocationsFor("Form")).toEqual([0]);
		expect(writableLocationsFor("Application")).toEqual([]);
	});

	it("edits only unmanaged JavaScript commands in the working solution", () => {
		const cmd = (over: Record<string, unknown>) =>
			mapAppActionRow({
				appactionid: "a",
				location: 1,
				ismanaged: false,
				onclickeventtype: 2,
				...over,
			})!;
		expect(modernEditability(cmd({}), true, "CBS")).toEqual({ editable: true });
		expect(modernEditability(cmd({}), false, "CBS")).toMatchObject({
			editable: false,
			reason: "It isn't in CBS. Add it there to edit it here.",
		});
		expect(modernEditability(cmd({ ismanaged: true }), true, "CBS").editable).toBe(false);
		expect(modernEditability(cmd({ onclickeventtype: 1 }), true, "CBS")).toMatchObject({
			reason: "It uses Power Fx. Edit it in the command designer.",
		});
		expect(modernEditability(cmd({ type: 3 }), true, "CBS").editable).toBe(false);
	});

	it("reads an existing command into a draft, keeping parameters it can't read", () => {
		const cmd = mapAppActionRow({
			appactionid: "a",
			location: 2,
			type: 2,
			name: "cbstest.Split",
			buttonlabeltext: "Split",
			onclickeventtype: 2,
			onclickeventjavascriptfunctionname: "Cbs.go",
			"_onclickeventjavascriptwebresourceid_value@OData.Community.Display.V1.FormattedValue":
				"cbstest_/scripts/go.js",
			onclickeventjavascriptparameters: '[{"type":25,"value":null}]',
		})!;
		const { draft: d, parametersReadable } = draftOfCommand(cmd);
		expect(d).toMatchObject({
			type: "split",
			label: "Split",
			location: 2,
			library: "cbstest_/scripts/go.js",
			functionName: "Cbs.go",
			parameters: [],
		});
		expect(parametersReadable).toBe(false);
	});
});

describe("#208 writes", () => {
	const create = vi.fn();
	const update = vi.fn();
	const del = vi.fn();
	const execute = vi.fn();
	const queryData = vi.fn();
	const guard = vi.fn(() => Promise.resolve());
	const target: ModernWriteTarget = {
		entityLogicalName: "cbstest_ribbontest",
		entityMetadataId: ENTITY_MD,
		solutionUniqueName: "CBSLiveTest",
		publisherPrefix: "cbstest",
		connection: "https://w208.example",
	};
	beforeEach(() => {
		for (const f of [create, update, del, execute, queryData, guard]) f.mockClear();
		let n = 0;
		create.mockImplementation(() =>
			Promise.resolve({ id: `AAAAAAAA-0000-0000-0000-00000000000${++n}` }),
		);
		execute.mockResolvedValue({});
		update.mockResolvedValue(undefined);
		del.mockResolvedValue(undefined);
		queryData.mockImplementation((url: string) =>
			Promise.resolve(
				url.startsWith("solutioncomponentdefinitions")
					? { value: [{ primaryentityname: "appaction", solutioncomponenttype: 10348 }] }
					: url.startsWith("webresourceset")
						? url.includes("missing")
							? { value: [] }
							: {
									value: [
										{
											webresourceid: SCRIPT_ID,
											name: "cbstest_/scripts/approve.js",
											webresourcetype: url.includes(".css") ? 2 : 3,
											ismanaged: false,
										},
									],
								}
						: { value: [] },
			),
		);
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

	it("creates a button and adds it to the solution by the org's component type", async () => {
		const result = await createModernCommand(draft(), target, guard);
		expect(result).toEqual({ ok: true, id: "aaaaaaaa-0000-0000-0000-000000000001" });
		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0][0]).toBe("appaction");
		// No custom headers: PPTB would ask the user to consent.
		expect(create.mock.calls[0]).toHaveLength(2);
		expect(create.mock.calls[0][1]["OnClickEventJavaScriptWebResourceId@odata.bind"]).toBe(
			`/webresourceset(${SCRIPT_ID})`,
		);
		expect(execute).toHaveBeenCalledWith({
			operationName: "AddSolutionComponent",
			operationType: "action",
			parameters: {
				ComponentId: "aaaaaaaa-0000-0000-0000-000000000001",
				ComponentType: 10348,
				SolutionUniqueName: "CBSLiveTest",
				AddRequiredComponents: false,
			},
		});
		expect(guard).toHaveBeenCalled();
	});

	it("creates a dropdown with its group, both in the solution", async () => {
		const result = await createModernCommand(
			draft({ type: "dropdown", library: "", functionName: "" }),
			target,
			guard,
		);
		expect(result.ok).toBe(true);
		expect(create).toHaveBeenCalledTimes(2);
		expect(create.mock.calls[1][1]).toMatchObject({
			type: 3,
			"ParentAppActionId@odata.bind": "/appactions(aaaaaaaa-0000-0000-0000-000000000001)",
		});
		expect(execute).toHaveBeenCalledTimes(2);
	});

	it("refuses a library that isn't a JavaScript web resource, before writing anything", async () => {
		expect(
			await createModernCommand(draft({ library: "cbstest_/missing.js" }), target, guard),
		).toEqual({
			ok: false,
			error: "There's no web resource named cbstest_/missing.js.",
			written: [],
		});
		expect(
			await createModernCommand(draft({ library: "cbstest_/x.css" }), target, guard),
		).toMatchObject({
			error: "cbstest_/x.css isn't a JavaScript web resource.",
		});
		expect(create).not.toHaveBeenCalled();
	});

	it("reports the rows written when adding to the solution fails", async () => {
		execute.mockRejectedValueOnce(new Error("no privilege"));
		expect(await createModernCommand(draft(), target, guard)).toEqual({
			ok: false,
			error: "no privilege",
			written: ["aaaaaaaa-0000-0000-0000-000000000001"],
		});
	});

	it("updates and deletes by id", async () => {
		expect(
			(await updateModernCommand("cmd-1", draft({ label: "Approve all" }), target, guard)).ok,
		).toBe(true);
		expect(update.mock.calls[0].slice(0, 2)).toEqual(["appaction", "cmd-1"]);
		expect(update.mock.calls[0][2]).toMatchObject({ buttonlabeltext: "Approve all" });
		expect(update.mock.calls[0][2]).not.toHaveProperty("context");
		expect((await deleteModernCommand("cmd-1", "Approve", guard)).ok).toBe(true);
		expect(del).toHaveBeenCalledWith("appaction", "cmd-1");
	});

	it("doesn't write after the connection changed", async () => {
		guard.mockRejectedValueOnce(new Error("The connection changed"));
		expect(await createModernCommand(draft(), target, guard)).toMatchObject({
			ok: false,
			written: [],
		});
		expect(create).not.toHaveBeenCalled();
	});
});

describe("#208 reload after a write", () => {
	afterEach(() => {
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		useSessionStore.setState({ activeEntity: null, activeSolution: null });
	});

	it("reads again while Dataverse still returns the rows as they were", async () => {
		const row = {
			appactionid: "dddddddd-0000-0000-0000-000000000001",
			name: "cbstest.New",
			location: 1,
			context: 1,
			contextvalue: "cbstest_ribbontest",
		};
		let reads = 0;
		const queryData = vi.fn((url: string) => {
			if (url.startsWith("appactions")) {
				reads += 1;
				return Promise.resolve({ value: reads < 3 ? [] : [row] });
			}
			return Promise.resolve({ value: [] });
		});
		(window as { dataverseAPI?: unknown }).dataverseAPI = { queryData };
		useSessionStore.setState({
			activeEntity: {
				metadataId: ENTITY_MD,
				logicalName: "cbstest_ribbontest",
				displayName: "CBS Ribbon Test",
				isCustomEntity: true,
				isIntersect: false,
			},
		});
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad("cbstest_ribbontest"), { apps: [], commands: [] });
		await reloadModernCommands(
			row.appactionid,
			(commands) => commands.some((c) => c.id === row.appactionid),
			[0, 0, 0, 0],
		);
		expect(reads).toBe(3);
		expect(useModernCommandStore.getState().commands.map((c) => c.id)).toEqual([
			row.appactionid,
		]);
		expect(useModernCommandStore.getState().selectedCommandId).toBe(row.appactionid);
	});
});

describe("#208 in the properties pane and the dialog", () => {
	let container: HTMLDivElement;
	let root: Root;
	const render = (ui: React.ReactNode) =>
		act(() => root.render(<FluentProvider theme={webLightTheme}>{ui}</FluentProvider>));
	const ribbon = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: "cbstest_ribbontest",
		tabs: [],
	});
	const row = (over: Record<string, unknown>) => ({
		context: 1,
		_contextentity_value: ENTITY_MD,
		contextvalue: "cbstest_ribbontest",
		location: 1,
		type: 0,
		sequence: 1000100010,
		ismanaged: false,
		onclickeventtype: 2,
		onclickeventjavascriptfunctionname: "Cbs.approve",
		"_onclickeventjavascriptwebresourceid_value@OData.Community.Display.V1.FormattedValue":
			"cbstest_/scripts/approve.js",
		onclickeventjavascriptparameters: '[{"type":5,"value":null}]',
		...over,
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
				metadataId: ENTITY_MD,
				logicalName: "cbstest_ribbontest",
				displayName: "CBS Ribbon Test",
				isCustomEntity: true,
				isIntersect: false,
			},
			activeSolution: {
				id: SOLUTION_ID,
				uniqueName: "CBSLiveTest",
				friendlyName: "CBS Live Test",
				isManaged: false,
				publisherPrefix: "cbstest",
			} as Solution,
		});
		useSelectionStore.getState().setLocation("HomepageGrid");
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad("cbstest_ribbontest"), {
			apps: [],
			commands: mapAppActionRows([
				row({
					appactionid: "cccccccc-0000-0000-0000-000000000001",
					name: "cbstest.Approve",
					buttonlabeltext: "Approve",
				}),
				row({
					appactionid: "cccccccc-0000-0000-0000-000000000002",
					name: "cbstest.Elsewhere",
					buttonlabeltext: "Elsewhere",
				}),
				row({
					appactionid: "cccccccc-0000-0000-0000-000000000003",
					name: "Mscrm.HomepageGrid.{!EntityLogicalName}.Global",
					buttonlabeltext: "Global",
					context: 0,
					_contextentity_value: null,
					contextvalue: null,
					ismanaged: true,
					origin: 1,
				}),
			]),
		});
		s.setSolutionCommandIds(
			`|${SOLUTION_ID}`,
			new Set(["cccccccc-0000-0000-0000-000000000001"]),
		);
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useModernCommandStore.getState().closeDialog();
		useSessionStore.setState({ activeSolution: null });
	});

	const select = (id: string) => act(() => useModernCommandStore.getState().selectCommand(id));
	const buttons = () =>
		[...container.querySelectorAll('[aria-label="Modern command properties"] button')].map(
			(b) => b.textContent,
		);

	it("offers Edit and Delete for a command in the solution, and opens it in the dialog", () => {
		render(
			<>
				<PropertiesPane />
				<ModernCommandDialog />
			</>,
		);
		select("cccccccc-0000-0000-0000-000000000001");
		expect(buttons()).toEqual(expect.arrayContaining(["Edit", "Delete"]));
		expect(container.textContent).toContain("saved in Dataverse right away");
		const edit = [...container.querySelectorAll("button")].find(
			(b) => b.textContent === "Edit",
		)!;
		act(() => edit.click());
		const dialog = useModernCommandStore.getState().dialog!;
		expect(dialog).toMatchObject({
			kind: "edit",
			id: "cccccccc-0000-0000-0000-000000000001",
			parametersReadable: true,
			draft: {
				label: "Approve",
				library: "cbstest_/scripts/approve.js",
				functionName: "Cbs.approve",
			},
		});
		expect(document.body.textContent).toContain("Edit Approve");
		expect(document.body.textContent).toContain("Save command");
	});

	it("offers Add to the solution for an unmanaged command elsewhere, and Override for a global one", () => {
		render(<PropertiesPane />);
		select("cccccccc-0000-0000-0000-000000000002");
		expect(buttons()).toContain("Add to CBS Live Test");
		expect(buttons()).not.toContain("Edit");
		expect(container.textContent).toContain("It isn't in CBS Live Test.");

		select("cccccccc-0000-0000-0000-000000000003");
		expect(buttons()).toContain("Override for CBS Ribbon Test");
		expect(buttons()).not.toContain("Delete");
		const override = [...container.querySelectorAll("button")].find((b) =>
			b.textContent?.startsWith("Override"),
		)!;
		act(() => override.click());
		expect(useModernCommandStore.getState().dialog).toMatchObject({
			kind: "create",
			overrides: "Global",
			draft: {
				scope: "entity",
				name: "Mscrm.HomepageGrid.cbstest_ribbontest.Global",
				parentId: null,
			},
		});
	});

	it("overrides a global command of one app for that app only (#208 review)", () => {
		const s = useModernCommandStore.getState();
		s.finishLoad(s.beginLoad("cbstest_ribbontest"), {
			apps: [{ id: SALES, name: "Sales Hub" }],
			commands: mapAppActionRows([
				row({
					appactionid: "cccccccc-0000-0000-0000-000000000004",
					name: "cbstest.SalesOnly",
					buttonlabeltext: "Sales only",
					context: 0,
					_contextentity_value: null,
					contextvalue: null,
					_appmoduleid_value: SALES,
				}),
			]),
		});
		render(<PropertiesPane />);
		select("cccccccc-0000-0000-0000-000000000004");
		act(() =>
			[...container.querySelectorAll("button")]
				.find((b) => b.textContent?.startsWith("Override"))!
				.click(),
		);
		expect(useModernCommandStore.getState().dialog).toMatchObject({
			draft: { scope: "entity", appModuleId: SALES },
		});
	});

	it("doesn't create again after a create stopped half way (#208 review)", async () => {
		const create = vi.fn().mockResolvedValue({ id: "EEEEEEEE-0000-0000-0000-000000000001" });
		const execute = vi.fn().mockRejectedValue(new Error("no privilege"));
		const queryData = vi.fn((url: string) =>
			Promise.resolve(
				url.startsWith("solutioncomponentdefinitions")
					? { value: [{ primaryentityname: "appaction", solutioncomponenttype: 10348 }] }
					: { value: [] },
			),
		);
		(window as { dataverseAPI?: unknown }).dataverseAPI = { create, execute, queryData };
		try {
			render(<ModernCommandDialog />);
			act(() =>
				useModernCommandStore.getState().openDialog({
					kind: "create",
					locations: [1],
					draft: {
						...emptyModernDraft({
							prefix: "cbstest",
							location: 1,
							sequence: 10,
							appModuleId: null,
						}),
						label: "Half",
					},
				}),
			);
			const createButton = () =>
				[...document.querySelectorAll("button")].find(
					(b) => b.textContent === "Create command",
				)!;
			await act(async () => {
				createButton().click();
				await new Promise((r) => setTimeout(r, 0));
			});
			expect(document.body.textContent).toContain(
				"The command was created, but then this failed: no privilege",
			);
			expect(createButton().disabled).toBe(true);
			expect(
				[...document.querySelectorAll("button")].some((b) => b.textContent === "Close"),
			).toBe(true);
			expect(create).toHaveBeenCalledTimes(1);
		} finally {
			delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		}
	});

	it("asks before deleting, then deletes and reloads", async () => {
		const del = vi.fn().mockResolvedValue(undefined);
		const queryData = vi.fn().mockResolvedValue({ value: [] });
		(window as { dataverseAPI?: unknown }).dataverseAPI = { delete: del, queryData };
		try {
			render(<PropertiesPane />);
			select("cccccccc-0000-0000-0000-000000000001");
			act(() =>
				[...container.querySelectorAll("button")]
					.find((b) => b.textContent === "Delete")!
					.click(),
			);
			expect(document.body.textContent).toContain("Delete Approve?");
			const confirm = [...document.querySelectorAll("button")].find(
				(b) => b.textContent === "Delete command",
			)!;
			await act(async () => {
				confirm.click();
				await new Promise((r) => setTimeout(r, 0));
			});
			expect(del).toHaveBeenCalledWith("appaction", "cccccccc-0000-0000-0000-000000000001");
			expect(queryData.mock.calls.some((c) => String(c[0]).startsWith("appactions"))).toBe(
				true,
			);
		} finally {
			delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		}
	});

	it("warns before creating a global command, and checks the draft on Create", () => {
		render(<ModernCommandDialog />);
		act(() =>
			useModernCommandStore.getState().openDialog({
				kind: "create",
				locations: [1],
				draft: emptyModernDraft({
					prefix: "cbstest",
					location: 1,
					sequence: 10,
					appModuleId: null,
				}),
			}),
		);
		expect(document.body.textContent).toContain("New modern command");
		const global = [...document.querySelectorAll('input[type="radio"]')].find(
			(r) => (r as HTMLInputElement).value === "all",
		) as HTMLInputElement;
		act(() => global.click());
		expect(document.body.textContent).toContain(
			"A global command shows on every entity's main grid in every app.",
		);
		const createButton = [...document.querySelectorAll("button")].find(
			(b) => b.textContent === "Create command",
		)!;
		const label = document.querySelector("input[data-autofocus]") as HTMLInputElement;
		act(() => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
				label,
				"",
			);
			label.dispatchEvent(new Event("input", { bubbles: true }));
		});
		act(() => createButton.click());
		expect(document.body.textContent).toContain("Enter a label.");
	});
});
