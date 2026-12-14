/**
 * #211: Power Fx modern commands are shown honestly and never written: the functions they use, and
 * a link to the app designer, where the command designer edits them.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { PropertiesPane } from "@/components/properties-pane/PropertiesPane";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import { mapAppActionRow, mapAppActionRows } from "@/services/modernCommands";
import {
	appActionRecord,
	draftOfCommand,
	modernCustomisability,
	modernEditability,
	overrideBlocker,
} from "@/services/modernCommandDraft";
import {
	commandDesignerUrl,
	opensInCommandDesigner,
	fetchEnvironmentId,
	makerPortalHost,
} from "@/services/dataverse/makerPortal";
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

const ENV = "348c0e6f-430f-e893-9e0d-2c1834c1911c";
const SALES = "24411dd4-48cd-f111-a05a-7ced8d717066";
const ENTITY = {
	logicalName: "cbstest_ribbontest",
	metadataId: "6cae1298-78d2-f111-a05b-70a8a5afa3c5",
};
const FX = "ffffffff-0000-0000-0000-000000000001";

/** A Power Fx command of Sales Hub: OnSelect and Visible are formulas in its component library. */
const powerFxRow = (over: Record<string, unknown> = {}) => ({
	appactionid: FX,
	name: "cbstest.Approve",
	buttonlabeltext: "Approve",
	location: 1,
	context: 1,
	contextvalue: ENTITY.logicalName,
	_appmoduleid_value: SALES,
	"_appmoduleid_value@OData.Community.Display.V1.FormattedValue": "Sales Hub",
	ismanaged: false,
	onclickeventtype: 1,
	onclickeventformulacomponentlibrary: "cbstest_SalesHub_CommandLibrary",
	onclickeventformulacomponentname: "HomeGrid",
	onclickeventformulafunctionname: "Approve_OnSelect",
	visibilitytype: 1,
	visibilityformulacomponentname: "HomeGrid",
	visibilityformulafunctionname: "Approve_Visible",
	...over,
});

describe("#211 links into the maker portal", () => {
	it("opens the app's designer, as the maker portal's own Edit does, or the environment's apps", () => {
		expect(commandDesignerUrl(ENV, SALES)).toBe(
			`https://make.powerapps.com/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/app/edit/${SALES}`,
		);
		expect(commandDesignerUrl(ENV, null)).toBe(
			`https://make.powerapps.com/environments/${ENV}/apps`,
		);
		expect(commandDesignerUrl(ENV, "not-an-id")).toBe(
			`https://make.powerapps.com/environments/${ENV}/apps`,
		);
	});

	it("opens the command designer on an entity's command in one app (#370)", () => {
		const at = (location: number, entity = "cbstest_ribbontest") =>
			commandDesignerUrl(ENV, SALES, undefined, { entity, location });
		const designer = (l: number) =>
			`https://make.powerapps.com/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/n/cbstest_ribbontest/a/${SALES}/l/${l}/command`;
		for (const l of [0, 1, 2, 3]) expect(at(l)).toBe(designer(l));
		expect(at(1, "CbsTest_RibbonTest")).toBe(designer(1));
		const appDesigner = `https://make.powerapps.com/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/app/edit/${SALES}`;
		// The global header and dashboards aren't in the command designer; nor is a global command.
		expect(at(5)).toBe(appDesigner);
		expect(at(6)).toBe(appDesigner);
		expect(commandDesignerUrl(ENV, SALES, undefined, { location: 1 })).toBe(appDesigner);
		expect(at(1, "bad/entity")).toBe(appDesigner);
		// Every app: no app to open it in.
		expect(
			commandDesignerUrl(ENV, null, undefined, { entity: "cbstest_ribbontest", location: 1 }),
		).toBe(`https://make.powerapps.com/environments/${ENV}/apps`);
		expect(opensInCommandDesigner(SALES, { entity: "cbstest_ribbontest", location: 0 })).toBe(
			true,
		);
		expect(opensInCommandDesigner(SALES, { entity: "cbstest_ribbontest" })).toBe(false);
	});

	it("uses the maker portal of the connection's cloud (#211 review)", () => {
		expect(makerPortalHost("https://org382cc706.crm.dynamics.com/")).toBe("make.powerapps.com");
		expect(makerPortalHost("https://contoso.crm4.dynamics.com/")).toBe("make.powerapps.com");
		expect(makerPortalHost("https://contoso.crm9.dynamics.com/")).toBe("make.gov.powerapps.us");
		expect(makerPortalHost("https://contoso.crm.microsoftdynamics.us/")).toBe(
			"make.high.powerapps.us",
		);
		expect(makerPortalHost("https://contoso.crm.appsplatform.us/")).toBe(
			"make.apps.appsplatform.us",
		);
		expect(makerPortalHost("https://contoso.crm.dynamics.cn/")).toBe("make.powerapps.cn");
		expect(makerPortalHost("not a url")).toBe("make.powerapps.com");
		expect(commandDesignerUrl(ENV, SALES, "https://contoso.crm9.dynamics.com/")).toBe(
			`https://make.gov.powerapps.us/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/app/edit/${SALES}`,
		);
	});

	it("reads the environment id once per connection, and again after a failure", async () => {
		const queryData = vi
			.fn()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ Detail: { EnvironmentId: ENV } });
		(window as { dataverseAPI?: unknown }).dataverseAPI = { queryData };
		try {
			expect(await fetchEnvironmentId("https://e211.example")).toBeUndefined();
			expect(await fetchEnvironmentId("https://e211.example")).toBe(ENV);
			expect(await fetchEnvironmentId("https://e211.example")).toBe(ENV);
			expect(queryData).toHaveBeenCalledTimes(2);
			expect(queryData.mock.calls[0][0]).toBe(
				"RetrieveCurrentOrganization(AccessType=Microsoft.Dynamics.CRM.EndpointAccessType'Default')",
			);
		} finally {
			delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		}
	});
});

describe("#211 never written", () => {
	it("is neither edited, customised nor overridden", () => {
		const unmanaged = mapAppActionRow(powerFxRow())!;
		expect(modernEditability(unmanaged, true, "CBS")).toMatchObject({ editable: false });
		const managed = mapAppActionRow(powerFxRow({ ismanaged: true, context: 0 }))!;
		expect(modernCustomisability(managed).customisable).toBe(false);
		expect(overrideBlocker(managed)).toBe("It uses Power Fx, which a copy can't carry.");
		// A JavaScript action with Power Fx visibility counts too.
		const visibleOnly = mapAppActionRow(powerFxRow({ onclickeventtype: 2 }))!;
		expect(modernEditability(visibleOnly, true, "CBS")).toMatchObject({ editable: false });
	});

	it("leaves the formula columns out of every record CBS sends", () => {
		const draft = draftOfCommand(mapAppActionRow(powerFxRow())!).draft;
		const ctx = {
			entityLogicalName: ENTITY.logicalName,
			entityMetadataId: ENTITY.metadataId,
			webResourceId: null,
		};
		const records = [
			appActionRecord(draft, ctx, { create: true, uniqueName: "u" }),
			appActionRecord(draft, ctx, { create: false }),
			appActionRecord({ ...draft, label: "x" }, ctx, { create: false, original: draft }),
		];
		for (const record of records)
			expect(Object.keys(record).filter((k) => /formula/i.test(k))).toEqual([]);
	});
});

describe("#211 in the properties pane", () => {
	let container: HTMLDivElement;
	let root: Root;
	const openInConnectionBrowser = vi.fn(() => Promise.resolve());
	const ribbon = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: ENTITY.logicalName,
		tabs: [],
	});
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		openInConnectionBrowser.mockClear();
		(window as { dataverseAPI?: unknown }).dataverseAPI = {
			queryData: vi.fn(() => Promise.resolve({ Detail: { EnvironmentId: ENV }, value: [] })),
		};
		(window as { toolboxAPI?: unknown }).toolboxAPI = { utils: { openInConnectionBrowser } };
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
			connectionUrl: "https://p211.example",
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
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		delete (window as { toolboxAPI?: unknown }).toolboxAPI;
		useSessionStore.setState({ activeSolution: null, activeEntity: null, connectionUrl: "" });
	});

	const show = (row: Record<string, unknown>) => {
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad(ENTITY.logicalName), {
			apps: [{ id: SALES, name: "Sales Hub" }],
			commands: mapAppActionRows([row]),
		});
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<PropertiesPane />
				</FluentProvider>,
			),
		);
		act(() => useModernCommandStore.getState().selectCommand(FX));
		return container.querySelector('[aria-label="Modern command properties"]')!;
	};

	it("names its functions, offers nothing that writes it, and opens the command designer (#370)", async () => {
		const pane = show(powerFxRow());
		expect(pane.textContent).toContain("Power Fx (edit in the command designer)");
		expect(pane.textContent).toContain(
			"HomeGrid.Approve_OnSelect (component library cbstest_SalesHub_CommandLibrary)",
		);
		expect(pane.textContent).toContain("HomeGrid.Approve_Visible");
		expect(pane.textContent).toContain("It uses Power Fx. Edit it in the command designer.");
		const buttons = [...pane.querySelectorAll("button")].map((b) => b.textContent);
		for (const write of ["Edit", "Delete", "Customise", "Hide", "Revert"])
			expect(buttons).not.toContain(write);
		expect(pane.textContent).toContain(
			"Open it in the command designer in the browser, on Sales Hub's main grid.",
		);
		const link = [...pane.querySelectorAll("button, a")].find(
			(l) => l.textContent === "Open it in the command designer",
		) as HTMLElement;
		await act(async () => {
			link.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(openInConnectionBrowser).toHaveBeenCalledWith(
			`https://make.powerapps.com/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/n/cbstest_ribbontest/a/${SALES}/l/1/command`,
			"primary",
		);
	});

	it("a global command keeps the app designer: the command designer needs one entity (#370)", async () => {
		const pane = show(powerFxRow({ context: 0, contextvalue: null }));
		expect(pane.textContent).toContain("then under Pages");
		const link = [...pane.querySelectorAll("button, a")].find(
			(l) => l.textContent === "Open Sales Hub in the app designer",
		) as HTMLElement;
		await act(async () => {
			link.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(openInConnectionBrowser).toHaveBeenCalledWith(
			`https://make.powerapps.com/e/${ENV}/s/00000001-0000-0000-0001-00000000009b/app/edit/${SALES}`,
			"primary",
		);
	});

	it("doesn't revert a customised Power Fx command, nor add one to the solution (#211 review)", () => {
		const customised = show(
			powerFxRow({ ismanaged: true, solutionid: "fd140aae-4df4-11dd-bd17-0019b9312238" }),
		);
		const buttons = () => [...customised.querySelectorAll("button")].map((b) => b.textContent);
		expect(buttons()).not.toContain("Revert");
		act(() => root.unmount());
		root = createRoot(container);
		const unmanaged = show(powerFxRow());
		expect([...unmanaged.querySelectorAll("button")].map((b) => b.textContent)).not.toContain(
			"Add to CBS Live Test",
		);
	});

	it("says when the environment can't be read, and hides the link where links can't open", async () => {
		(window as { dataverseAPI?: unknown }).dataverseAPI = {
			queryData: vi.fn(() => Promise.reject(new Error("offline"))),
		};
		useSessionStore.setState({ connectionUrl: "https://p211-offline.example" });
		const pane = show(powerFxRow());
		const link = [...pane.querySelectorAll("button, a")].find(
			(l) => l.textContent === "Open it in the command designer",
		) as HTMLElement;
		await act(async () => {
			link.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(openInConnectionBrowser).not.toHaveBeenCalled();
		expect(pane.textContent).toContain("The environment couldn't be read");
		act(() => root.unmount());
		root = createRoot(container);
		delete (window as { toolboxAPI?: unknown }).toolboxAPI;
		const noHost = show(powerFxRow());
		expect(noHost.textContent).not.toContain("Open it in the command designer");
		expect(noHost.textContent).toContain("Edit it in the app's app designer in Power Apps");
	});

	it("opens the environment's apps for a command of no app", async () => {
		const pane = show(
			powerFxRow({
				_appmoduleid_value: null,
				"_appmoduleid_value@OData.Community.Display.V1.FormattedValue": undefined,
			}),
		);
		const link = [...pane.querySelectorAll("button, a")].find(
			(l) => l.textContent === "Open the environment's apps",
		) as HTMLElement;
		await act(async () => {
			link.click();
			await new Promise((r) => setTimeout(r, 0));
		});
		expect(openInConnectionBrowser).toHaveBeenCalledWith(
			`https://make.powerapps.com/environments/${ENV}/apps`,
			"primary",
		);
	});
});
