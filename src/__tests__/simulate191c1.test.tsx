/**
 * #191 phase C1: the Edit ⇄ Simulate switch, the simulation context and the simulated bar.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { SimulateCanvas } from "@/components/ribbon-canvas/SimulateCanvas";
import { LocationRow } from "@/components/ribbon-canvas/CanvasHeader";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { DEFAULT_SIMULATION, useUIStore } from "@/store/uiStore";
import { simulationContext, uciLocation } from "@/utils/simulation";
import { fetchEntityProperties, fetchHasEntityDashboard } from "@/services/dataverse/entityService";
import type {
	CommandDefinition,
	DisplayRule,
	EnableRule,
	RibbonButton,
	RibbonDefinition,
	RibbonLocation,
	RibbonTab,
} from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const button = (id: string, sequence: number, commandId: string): RibbonButton => ({
	id,
	label: id,
	kind: "button",
	sequence,
	templateAlias: "o1",
	commandId,
	hidden: false,
	oob: true,
	custom: false,
	managed: false,
});
const command = (id: string, enableRules: string[], displayRules: string[] = []) =>
	({ id, enableRules, displayRules, actions: [] }) as CommandDefinition;

const MAIN = "Mscrm.HomepageGrid.account.MainTab";
const TAB: RibbonTab = {
	id: MAIN,
	label: "Account",
	sequence: 100,
	tabDisplayRules: [],
	groups: [
		{
			id: "G",
			label: "G",
			sequence: 10,
			template: "Flexible2",
			buttons: [
				button("x.New", 10, "Cmd.New"),
				button("x.Delete", 20, "Cmd.Delete"),
				button("x.Legacy", 30, "Cmd.Legacy"),
				button("x.Custom", 40, "Cmd.Custom"),
			],
		},
	],
};
const COMMANDS = [
	command("Cmd.New", []),
	command("Cmd.Delete", ["Any"]),
	command("Cmd.Legacy", [], ["LegacyOnly"]),
	command("Cmd.Custom", ["Js"]),
];
const ENABLE: EnableRule[] = [
	{ id: "Any", steps: [{ kind: "SelectionCountRule" }] },
	{ id: "Js", steps: [{ kind: "CustomRule", library: "x.js", functionName: "f" }] },
];
const DISPLAY: DisplayRule[] = [
	{ id: "LegacyOnly", steps: [{ kind: "CommandClientTypeRule", type: "Legacy" }] },
];

const empty = (location: RibbonLocation): RibbonDefinition => ({
	location,
	entityLogicalName: location === "Application" ? "" : "account",
	tabs: [],
});

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode) {
	act(() => root.render(<FluentProvider theme={webLightTheme}>{node}</FluentProvider>));
}
const simulated = () =>
	[...container.querySelectorAll<HTMLElement>("[data-simulated]")].map(
		(b) => b.dataset.simulated,
	);
const item = (id: string) => container.querySelector<HTMLElement>(`[data-simulated="${id}"]`);

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: { ...empty("HomepageGrid"), tabs: [TAB] },
			SubGrid: empty("SubGrid"),
			Form: empty("Form"),
			Application: empty("Application"),
		},
		commands: COMMANDS,
		displayRules: DISPLAY,
		enableRules: ENABLE,
		locLabels: [],
	} as never);
	useSelectionStore.getState().setLocation("HomepageGrid");
	useSelectionStore.getState().setTabId(MAIN);
	useModernCommandStore.setState({ selectedCommandId: null });
	useUIStore.setState({ canvasMode: "edit", simulation: DEFAULT_SIMULATION });
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	document.body.innerHTML = "";
});

describe("#191 C1 simulation context", () => {
	it("names the page Unified Interface shows: the Sub-grid location's sub-grid or associated view", () => {
		expect(uciLocation("HomepageGrid", DEFAULT_SIMULATION)).toBe("HomePageGrid");
		expect(uciLocation("Form", DEFAULT_SIMULATION)).toBe("Form");
		expect(uciLocation("SubGrid", DEFAULT_SIMULATION)).toBe("SubGridStandard");
		expect(
			uciLocation("SubGrid", { ...DEFAULT_SIMULATION, subGridPage: "SubGridAssociated" }),
		).toBe("SubGridAssociated");
		// The application ribbon's buttons show in the header's global command bar (#191 C3).
		expect(uciLocation("Application", DEFAULT_SIMULATION)).toBe("Global");
	});

	it("simulates a System Administrator with the recorded outcomes; a form selects nothing", () => {
		const grid = simulationContext("HomePageGrid", "account", {
			...DEFAULT_SIMULATION,
			selection: 2,
		});
		expect(grid).toMatchObject({ selectedCount: 2, privileges: "all" });
		expect(grid.recorded?.rules).toBeDefined();
		const form = simulationContext("Form", "account", {
			...DEFAULT_SIMULATION,
			selection: 2,
			formState: "Disabled",
		});
		expect(form).toMatchObject({ selectedCount: 0, formState: "Disabled" });
	});

	it("reads the entity's properties its rules test, managed properties and statecode too", async () => {
		const queryData = vi.fn().mockResolvedValue({
			IsActivity: false,
			HasActivities: true,
			IsConnectionsEnabled: { Value: true, CanBeChanged: true },
			IsValidForQueue: { Value: false },
			Attributes: [{ LogicalName: "statecode" }],
		});
		(window as { dataverseAPI?: unknown }).dataverseAPI = { queryData };
		try {
			expect(await fetchEntityProperties("lead")).toEqual({
				IsActivity: false,
				HasActivities: true,
				IsConnectionsEnabled: true,
				WorksWithQueue: false,
				HasStateCode: true,
			});
			expect(queryData.mock.calls[0][0]).toMatch(/^EntityDefinitions\(LogicalName='lead'\)/);
			queryData.mockRejectedValueOnce(new Error("offline"));
			expect(await fetchEntityProperties("lead")).toEqual({});
		} finally {
			delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		}
		const c = simulationContext("Form", "lead", DEFAULT_SIMULATION, { HasActivities: true });
		expect(c.entityProperties).toEqual({ lead: { HasActivities: true } });
		expect(
			simulationContext("Form", "lead", DEFAULT_SIMULATION).entityProperties,
		).toBeUndefined();
	});

	it("reads whether the entity has an entity dashboard (#337)", async () => {
		const queryData = vi.fn().mockResolvedValue({ value: [{ formid: "f" }] });
		(window as { dataverseAPI?: unknown }).dataverseAPI = { queryData };
		try {
			expect(await fetchHasEntityDashboard("contact")).toBe(true);
			expect(queryData.mock.calls[0][0]).toBe(
				"systemforms?$select=formid&$top=1&$filter=objecttypecode eq 'contact' and formactivationstate eq 1 and (type eq 0 or type eq 10 or type eq 103)",
			);
			queryData.mockResolvedValueOnce({ value: [] });
			expect(await fetchHasEntityDashboard("cbstest_ribbontest")).toBe(false);
			queryData.mockRejectedValueOnce(new Error("offline"));
			expect(await fetchHasEntityDashboard("contact")).toBeUndefined();
		} finally {
			delete (window as { dataverseAPI?: unknown }).dataverseAPI;
		}
	});

	it("remembers the simulation, and opens in Edit", () => {
		const options = useUIStore.persist.getOptions();
		const saved = options.partialize!({
			...useUIStore.getState(),
			canvasMode: "simulate",
			simulation: { ...DEFAULT_SIMULATION, selection: 1 },
		});
		expect(saved).toMatchObject({ simulation: { selection: 1 } });
		// The switch isn't on screen before an entity loads, and Simulate hides the panes.
		expect(saved).not.toHaveProperty("canvasMode");
		// Nor is one an earlier build saved.
		const restored = options.merge!(
			{ canvasMode: "simulate", leftPaneWidth: 300 },
			{
				...useUIStore.getState(),
				canvasMode: "edit",
			},
		);
		expect(restored).toMatchObject({ canvasMode: "edit", leftPaneWidth: 300 });
	});
});

describe("#191 C1 Simulate canvas", () => {
	it("shows what users get, marks what it can't tell, and adds Unified Interface's own items", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		expect(simulated()).toEqual([
			"ShowChartPane",
			"x.New",
			"x.Delete",
			"x.Custom",
			"OpenEntityDashboard",
		]);
		expect(item("x.Custom")!.getAttribute("aria-description")).toMatch(
			/^Can't tell: it depends on custom JavaScript/,
		);
		expect(container.textContent).toContain("2 shown · 1 can't tell · 1 hidden");
	});

	it("follows the rows selected, and lists the hidden commands with why when asked", () => {
		useUIStore.getState().setSimulation({ selection: 1, showHidden: true });
		render(<SimulateCanvas location="HomepageGrid" />);
		expect(item("x.New")!.getAttribute("aria-description")).toBe(
			"Rows are selected, and its command doesn't count them",
		);
		// Selection hides first; with none selected, its rule does.
		expect(item("x.Legacy")!.getAttribute("aria-description")).toBe(
			"Rows are selected, and its command doesn't count them",
		);
		// Shown: nothing to explain.
		expect(item("x.Delete")!.getAttribute("aria-description")).toBeNull();
		act(() => useUIStore.getState().setSimulation({ selection: 0 }));
		expect(item("x.Legacy")!.getAttribute("aria-description")).toBe("Hidden by LegacyOnly");
		act(() => useUIStore.getState().setSimulation({ selection: 1, showHidden: false }));
		expect(simulated()).not.toContain("x.New");
		expect(simulated()).toContain("x.Delete");
	});

	it("leads a main grid with the view switch the app sets: Focused view, Show As or neither", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		expect(simulated()[0]).toBe("ShowChartPane");
		act(() => useUIStore.getState().setSimulation({ viewSwitch: "showAs" }));
		expect(simulated().slice(0, 2)).toEqual(["ShowAs", "ShowChartPane"]);
		// Show As opens a menu.
		expect(item("ShowAs")!.querySelector("svg:last-child")).not.toBeNull();
		act(() => useUIStore.getState().setSimulation({ viewSwitch: "focusedView" }));
		expect(simulated()[0]).toBe("FocusedView");
		// Only a main grid has one.
		render(<SimulateCanvas location="Form" />);
		expect(container.querySelector('[aria-label="First item"]')).toBeNull();
	});

	it("changes the simulation from its own controls", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		const radios = () => [
			...container.querySelectorAll<HTMLElement>(
				'[aria-label="Selected records"] [role="radio"]',
			),
		];
		const one = radios().find((r) => r.textContent === "1")!;
		act(() => one.click());
		expect(useUIStore.getState().simulation.selection).toBe(1);
		expect(
			radios()
				.find((r) => r.textContent === "1")!
				.getAttribute("aria-checked"),
		).toBe("true");
		expect(simulated()).not.toContain("x.New");
	});

	it("moves through a choice with the arrow keys, one tab stop each, as radios do", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		const group = container.querySelector<HTMLElement>('[aria-label="Selected records"]')!;
		const radios = () => [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
		expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
		expect(radios().some((r) => r.hasAttribute("aria-pressed"))).toBe(false);
		const key = (k: string) =>
			act(() => {
				radios()[0].dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
			});
		key("ArrowRight");
		expect(useUIStore.getState().simulation.selection).toBe(1);
		expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
		key("End");
		expect(useUIStore.getState().simulation.selection).toBe(2);
		key("ArrowRight");
		expect(useUIStore.getState().simulation.selection).toBe(0);
	});

	it("asks for the record's state on a form, and the page on a sub-grid", () => {
		render(<SimulateCanvas location="Form" />);
		expect(container.querySelector('[aria-label="Form state"]')?.textContent).toBe(
			"NewExistingInactive",
		);
		// A form has no rows to select.
		expect(container.querySelector('[aria-label="Selected records"]')).toBeNull();
		render(<SimulateCanvas location="SubGrid" />);
		expect(container.textContent).toContain("Associated view");
		expect(container.querySelector('[aria-label="Selected records"]')).not.toBeNull();
	});

	it("draws the Dynamics 365 page at the chosen width, the bar a toolbar on it", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		const page = () =>
			container.querySelector<HTMLElement>('[aria-label^="Dynamics 365 page"]')!;
		expect(page().getAttribute("aria-label")).toBe("Dynamics 365 page (simulated): main grid");
		expect(page().style.width).toBe("100%");
		expect(container.querySelector('[role="toolbar"]')?.getAttribute("aria-label")).toBe(
			"account Commands",
		);
		act(() => useUIStore.getState().setSimulation({ width: "phone" }));
		expect(page().style.width).toBe("390px");
		// A simulation remembered without a width gets the default.
		act(() =>
			useUIStore.setState({
				simulation: { ...DEFAULT_SIMULATION, width: undefined } as never,
			}),
		);
		expect(page().style.width).toBe("100%");
	});

	it("shows your edited label, not Unified Interface's recorded one", () => {
		const tab = useRibbonStore.getState().ribbons.HomepageGrid!.tabs[0];
		const send: RibbonButton = {
			...button("x.Send", 35, "Cmd.New"),
			label: "Ribbon.HomepageGrid.Record.Shortcut.Send",
			source: { labelToken: "$Resources:Ribbon.HomepageGrid.Record.Shortcut.Send" } as never,
		};
		const load = (b: RibbonButton) =>
			useRibbonStore.setState((st) => ({
				ribbons: {
					...st.ribbons,
					HomepageGrid: {
						...st.ribbons.HomepageGrid!,
						tabs: [{ ...tab, groups: [{ ...tab.groups[0], buttons: [b] }] }],
					},
				},
			}));
		act(() => load(send));
		render(<SimulateCanvas location="HomepageGrid" />);
		expect(item("x.Send")!.textContent).toBe("Email a Link");
		act(() => load({ ...send, label: "Share link" }));
		expect(item("x.Send")!.textContent).toBe("Share link");
	});

	it("selects a command in Edit's place too", () => {
		render(<SimulateCanvas location="HomepageGrid" />);
		act(() => item("x.Delete")!.click());
		expect(useSelectionStore.getState()).toMatchObject({
			selectedGroupId: "G",
			selectedButtonId: "x.Delete",
		});
		expect(item("x.Delete")!.getAttribute("aria-current")).toBe("true");
	});

	it("sends an activity's list to the Activity entity, whose bar Unified Interface shows there", () => {
		const entity = {
			metadataId: "",
			logicalName: "account",
			isCustomEntity: false,
			isIntersect: false,
		};
		useSessionStore
			.getState()
			.setActiveEntity({ ...entity, displayName: "Email", isActivity: true });
		render(<SimulateCanvas location="HomepageGrid" />);
		expect(container.textContent).toContain("Activity entity's command bar");
		expect(simulated()).toEqual([]);
		// Its form is its own.
		render(<SimulateCanvas location="Form" />);
		expect(container.textContent).not.toContain("Activity entity's command bar");
		useSessionStore.setState({ activeEntity: null });
	});

	it("draws the Application location as the header's global command bar (#191 C3)", () => {
		render(<SimulateCanvas location="Application" />);
		expect(simulated()).toEqual(["Assistant", "CreateNewRecord", "Settings", "Help"]);
		expect(container.querySelector('[aria-label="Global commands"]')).not.toBeNull();
		// No records to select on it.
		expect(container.querySelector('[aria-label="Selected records"]')).toBeNull();
	});
});

describe("#191 C1 Edit ⇄ Simulate switch", () => {
	it("switches from the location row, which drops the View menu in Simulate", () => {
		render(<LocationRow />);
		expect(container.querySelector('[aria-label^="View as"]')).not.toBeNull();
		const simulate = [
			...container.querySelectorAll<HTMLElement>(
				'[aria-label="Mode (Ctrl+Shift+M)"] [role="radio"]',
			),
		].find((t) => t.textContent === "Simulate")!;
		expect(simulate.getAttribute("aria-checked")).toBe("false");
		act(() => simulate.click());
		expect(useUIStore.getState().canvasMode).toBe("simulate");
		expect(container.querySelector('[aria-label^="View as"]')).toBeNull();
		// The location is kept.
		expect(useSelectionStore.getState().location).toBe("HomepageGrid");
	});

	it("toggles with Ctrl+Shift+M", () => {
		function Keys() {
			useKeyboardShortcuts();
			return null;
		}
		render(<Keys />);
		const press = () =>
			act(() => {
				document.body.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "M",
						code: "KeyM",
						ctrlKey: true,
						shiftKey: true,
						bubbles: true,
					}),
				);
			});
		press();
		expect(useUIStore.getState().canvasMode).toBe("simulate");
		press();
		expect(useUIStore.getState().canvasMode).toBe("edit");
	});

	it("doesn't edit the command selected in Simulate from the keyboard", () => {
		function Keys() {
			useKeyboardShortcuts();
			return null;
		}
		render(<Keys />);
		act(() =>
			useSelectionStore
				.getState()
				.selectButtonInContext("HomepageGrid", MAIN, "G", "x.Custom"),
		);
		const count = () =>
			useRibbonStore.getState().ribbons.HomepageGrid!.tabs[0].groups[0].buttons.length;
		const duplicate = () =>
			act(() => {
				document.body.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: "d",
						code: "KeyD",
						ctrlKey: true,
						bubbles: true,
					}),
				);
			});
		act(() => useUIStore.getState().setCanvasMode("simulate"));
		duplicate();
		expect(count()).toBe(4);
		act(() => useUIStore.getState().setCanvasMode("edit"));
		duplicate();
		expect(count()).toBe(5);
	});
});
