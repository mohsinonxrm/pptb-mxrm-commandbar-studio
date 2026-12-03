/**
 * #207: the modern-command read model. Migrated commands match their classic control by `name`,
 * a narrower scope overrides a global command, each command shows its layer, and the org's
 * component types tell which commands the working solution holds.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { ModernCommandBar } from "@/components/ribbon-canvas/ModernCommandBar";
import { PropertiesPane } from "@/components/properties-pane/PropertiesPane";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import {
	describeModernCommand,
	findScopeOverrides,
	layerLabel,
	mapAppActionRow,
	mapAppActionRows,
} from "@/services/modernCommands";
import {
	fetchModernComponentTypes,
	fetchSolutionModernCommandIds,
	fetchSolutionNames,
	loadModernCommandData,
} from "@/services/dataverse/modernCommandService";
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

const CONTACT_MD = "608861bc-50a4-4c5f-a02c-21fe1943e2cf";
const SALES = "11111111-1111-1111-1111-111111111111";
const SERVICE = "22222222-2222-2222-2222-222222222222";
const SYSTEM_APP_ACTIONS = "6a4f84e6-bbb2-43b5-8e68-ccba1033dd5a";
const CBS_SOLUTION = "33333333-3333-3333-3333-333333333333";

let n = 0;
/** An appaction row as the Web API returns it (defaults: a contact main-grid button in no app). */
function row(over: Record<string, unknown> = {}): Record<string, unknown> {
	n += 1;
	return {
		appactionid: `bbbbbbbb-0000-0000-0000-${String(n).padStart(12, "0")}`,
		name: `cbstest.Cmd${n}`,
		uniquename: `cbstest_Cmd${n}`,
		buttonlabeltext: `Command ${n}`,
		_appmoduleid_value: null,
		context: 1,
		_contextentity_value: CONTACT_MD,
		contextvalue: "contact",
		location: 1,
		type: 0,
		sequence: 1000100010,
		hidden: false,
		isdisabled: false,
		origin: 0,
		ismanaged: false,
		visibilitytype: 0,
		onclickeventtype: 2,
		...over,
	};
}
const global = (over: Record<string, unknown> = {}) =>
	row({ context: 0, _contextentity_value: null, contextvalue: null, ...over });
const cmd = (over: Record<string, unknown> = {}) => mapAppActionRow(row(over))!;

describe("#207 layers", () => {
	it("tells an unmanaged command, a managed one and a managed one with an Active layer apart", () => {
		expect(cmd({ ismanaged: false, solutionid: ACTIVE_SOLUTION_ID }).layer).toBe("unmanaged");
		const shipped = cmd({ ismanaged: true, solutionid: SYSTEM_APP_ACTIONS.toUpperCase() });
		expect(shipped).toMatchObject({ layer: "managed", solutionId: SYSTEM_APP_ACTIONS });
		const customised = cmd({ ismanaged: true, solutionid: ACTIVE_SOLUTION_ID });
		expect(customised.layer).toBe("customised");

		expect(layerLabel({ ...shipped, solutionName: "System App Actions" })).toBe(
			"Managed: System App Actions",
		);
		expect(layerLabel(shipped)).toBe("Managed");
		expect(layerLabel(customised)).toBe("Managed, with unmanaged changes (Active layer)");
		expect(layerLabel(cmd())).toBe("Unmanaged");
	});

	it("describes a command's scope and layer", () => {
		const rows = (c: ReturnType<typeof cmd>) =>
			Object.fromEntries(describeModernCommand(c).map((r) => [r.label, r.value]));
		expect(rows(cmd())).toMatchObject({
			Location: "Main grid",
			Scope: "Entity: contact",
			Layer: "Unmanaged",
		});
		expect(rows(mapAppActionRow(global())!)).toMatchObject({ Scope: "Global: every entity" });
	});
});

describe("#207 scope overrides", () => {
	it("shows an entity's command instead of a global one with the same name and location", () => {
		const entity = mapAppActionRow(row({ name: "cbstest.Spike.Override" }))!;
		const all = mapAppActionRow(global({ name: "cbstest.Spike.Override" }))!;
		const otherLocation = mapAppActionRow(
			global({ name: "cbstest.Spike.Override", location: 0 }),
		)!;
		const otherName = mapAppActionRow(global({ name: "cbstest.Other" }))!;
		const map = findScopeOverrides([entity, all, otherLocation, otherName], "all", "contact");
		expect([...map.keys()]).toEqual([all.id]);
		expect(map.get(all.id)).toBe(entity);
	});

	it("compares names case-insensitively, with {!EntityLogicalName} filled in", () => {
		const entity = mapAppActionRow(row({ name: "Mscrm.HomepageGrid.contact.NewRecord" }))!;
		const all = mapAppActionRow(
			global({ name: "MSCRM.HomepageGrid.{!EntityLogicalName}.NewRecord" }),
		)!;
		expect(findScopeOverrides([entity, all], "all", "contact").get(all.id)).toBe(entity);
		// On another entity they're different commands.
		expect(findScopeOverrides([entity, all], "all", "account").size).toBe(0);
	});

	it("an entity command of one app overrides a global one only in that app", () => {
		const entity = mapAppActionRow(row({ name: "X", _appmoduleid_value: SALES }))!;
		const all = mapAppActionRow(global({ name: "X" }))!;
		expect(findScopeOverrides([entity, all], "all", "contact").size).toBe(0);
		expect(findScopeOverrides([entity, all], SALES, "contact").get(all.id)).toBe(entity);
		// The global command of that app goes in every view.
		const salesGlobal = mapAppActionRow(global({ name: "X", _appmoduleid_value: SALES }))!;
		expect(findScopeOverrides([entity, salesGlobal], "all", "contact").size).toBe(1);
		// An entity command of every app overrides a global command of any app.
		const everyApp = mapAppActionRow(row({ name: "Y" }))!;
		const serviceGlobal = mapAppActionRow(global({ name: "Y", _appmoduleid_value: SERVICE }))!;
		expect(findScopeOverrides([everyApp, serviceGlobal], "all", "contact").size).toBe(1);
	});

	it("takes the items of an overridden dropdown with it, and ignores nameless commands", () => {
		const entity = mapAppActionRow(row({ name: "Menu", type: 1 }))!;
		const menu = mapAppActionRow(global({ name: "Menu", type: 1 }))!;
		const group = mapAppActionRow(
			global({ name: "Menu.Group", type: 3, _parentappactionid_value: menu.id }),
		)!;
		const item = mapAppActionRow(
			global({ name: "Menu.Item", _parentappactionid_value: group.id }),
		)!;
		const map = findScopeOverrides([entity, menu, group, item], "all", "contact");
		expect([...map.keys()].sort()).toEqual([menu.id, group.id, item.id].sort());
		expect(map.get(item.id)).toBe(entity);

		// A parent cycle ends.
		const loopA = mapAppActionRow(global({ name: "LoopA" }))!;
		const loopB = mapAppActionRow(
			global({ name: "LoopB", _parentappactionid_value: loopA.id }),
		)!;
		loopA.parentId = loopB.id;
		const loopEntity = mapAppActionRow(row({ name: "LoopA" }))!;
		expect(findScopeOverrides([loopA, loopB, loopEntity], "all", "contact").size).toBe(2);

		const a = mapAppActionRow(row({ name: "" }))!;
		const b = mapAppActionRow(global({ name: "" }))!;
		expect(findScopeOverrides([a, b], "all", "contact").size).toBe(0);
	});
});

describe("#207 reads", () => {
	const queryData = vi.fn();
	beforeEach(() => {
		queryData.mockReset();
		(window as { dataverseAPI?: unknown }).dataverseAPI = { queryData };
	});
	afterEach(() => {
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
	});

	it("reads the org's component types once per connection, and again after a failure", async () => {
		queryData.mockRejectedValueOnce(new Error("offline"));
		expect(await fetchModernComponentTypes("https://a.example")).toBeUndefined();
		queryData.mockResolvedValue({
			value: [
				{ primaryentityname: "appaction", solutioncomponenttype: 10348 },
				{ primaryentityname: "appactionrule", solutioncomponenttype: 10350 },
				{ primaryentityname: "appactionmigration", solutioncomponenttype: 10349 },
			],
		});
		expect(await fetchModernComponentTypes("https://a.example")).toEqual({
			appaction: 10348,
			appactionrule: 10350,
			appactionmigration: 10349,
		});
		await fetchModernComponentTypes("https://a.example");
		expect(queryData).toHaveBeenCalledTimes(2);
		expect(queryData.mock.calls[1][0]).toMatch(/^solutioncomponentdefinitions\?/);
	});

	it("lists the working solution's commands by the org's component type", async () => {
		queryData.mockImplementation((url: string) =>
			Promise.resolve(
				url.startsWith("solutioncomponentdefinitions")
					? { value: [{ primaryentityname: "appaction", solutioncomponenttype: 10401 }] }
					: { value: [{ objectid: "CCCCCCCC-0000-0000-0000-000000000001" }] },
			),
		);
		const ids = await fetchSolutionModernCommandIds(CBS_SOLUTION, "https://b.example");
		expect([...ids!]).toEqual(["cccccccc-0000-0000-0000-000000000001"]);
		expect(queryData.mock.calls[1][0]).toBe(
			`solutioncomponents?$select=objectid&$filter=_solutionid_value eq ${CBS_SOLUTION} and componenttype eq 10401`,
		);
		expect(
			await fetchSolutionModernCommandIds("not-a-guid", "https://b.example"),
		).toBeUndefined();
	});

	it("names each command's solution", async () => {
		queryData.mockImplementation((url: string) => {
			if (url.startsWith("solutions"))
				return Promise.resolve({
					value: [{ solutionid: SYSTEM_APP_ACTIONS, friendlyname: "System App Actions" }],
				});
			if (url.startsWith("appactions"))
				return Promise.resolve({
					value: [row({ ismanaged: true, solutionid: SYSTEM_APP_ACTIONS })],
				});
			return Promise.resolve({ value: [] });
		});
		const data = await loadModernCommandData({
			logicalName: "contact",
			metadataId: CONTACT_MD,
		});
		expect(data.commands[0]).toMatchObject({
			layer: "managed",
			solutionName: "System App Actions",
		});
		// Solutions are named 20 to a query.
		const many = Array.from(
			{ length: 21 },
			(_, i) => `dddddddd-0000-0000-0000-${String(i).padStart(12, "0")}`,
		);
		queryData.mockClear();
		await fetchSolutionNames([...many, many[0]]);
		expect(queryData.mock.calls.map((c) => (c[0] as string).split(" or ").length)).toEqual([
			20, 1,
		]);
	});
});

describe("#207 on the canvas", () => {
	let container: HTMLDivElement;
	let root: Root;
	const render = (ui: React.ReactNode) =>
		act(() => root.render(<FluentProvider theme={webLightTheme}>{ui}</FluentProvider>));

	const ribbon = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: "contact",
		tabs: [
			{
				id: "Mscrm.HomepageGrid.contact.MainTab",
				label: "Main",
				sequence: 10,
				tabDisplayRules: [],
				groups: [{ id: "G", label: "G", sequence: 10, template: "T", buttons: [] }],
			},
		],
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
				metadataId: CONTACT_MD,
				logicalName: "contact",
				displayName: "Contact",
				isCustomEntity: false,
				isIntersect: false,
			},
			activeSolution: { id: CBS_SOLUTION, friendlyName: "CBS Live Test" } as Solution,
		});
		useSelectionStore.getState().setLocation("HomepageGrid");
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad("contact"), {
			apps: [],
			commands: mapAppActionRows([
				row({
					appactionid: "eeeeeeee-0000-0000-0000-000000000001",
					name: "cbstest.Spike.Override",
					buttonlabeltext: "CBS Table",
				}),
				global({
					appactionid: "eeeeeeee-0000-0000-0000-000000000002",
					name: "cbstest.Spike.Override",
					buttonlabeltext: "CBS Global",
					ismanaged: true,
					solutionid: ACTIVE_SOLUTION_ID,
				}),
			]),
		});
		s.setSolutionCommandIds(
			`|${CBS_SOLUTION}`,
			new Set(["eeeeeeee-0000-0000-0000-000000000001"]),
		);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useSessionStore.setState({ activeSolution: null });
	});

	it("draws the entity's command only, and says what it overrides and that it's in the solution", () => {
		const tab = useRibbonStore.getState().ribbons.HomepageGrid.tabs[0];
		render(
			<>
				<ModernCommandBar tab={tab} location="HomepageGrid" />
				<PropertiesPane />
			</>,
		);
		expect(container.textContent).toContain("CBS Table");
		expect(container.textContent).not.toContain("CBS Global");
		const chip = [...container.querySelectorAll("button")].find((b) =>
			b.textContent?.includes("CBS Table"),
		)!;
		act(() => chip.click());
		const pane = container.querySelector('[aria-label="Modern command properties"]')!;
		expect(pane.textContent).toContain("In CBS Live Test");
		expect(pane.textContent).toContain("Overrides (1)");
		expect(pane.textContent).toContain(
			"CBS Global · Managed, with unmanaged changes (Active layer)",
		);
		expect(pane.textContent).toContain("Entity: contact");
	});
});
