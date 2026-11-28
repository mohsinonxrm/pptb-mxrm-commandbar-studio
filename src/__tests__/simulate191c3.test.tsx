/**
 * #191 phase C3: the Application location in Simulate is the header's global command bar
 * (Mscrm.GlobalTab): Unified Interface's own buttons, then GlobalTab's that pass their rules, as
 * icons. Checked against the application ribbon and Command Checker's Global bar recorded on
 * CRM279420 (2026-11-18).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { SimulateCanvas } from "@/components/ribbon-canvas/SimulateCanvas";
import { WhyItShows } from "@/components/properties-pane/WhyItShows";
import { commandCheckerUrl } from "@/utils/simulation";
import { evaluateStep } from "@/services/uciPreview/rules";
import { commandCheckerCapture, parseRecordedRibbon } from "@/__fixtures__/uci-preview/load";
import { ribbonRules, simulateBar } from "@/services/uciPreview/bar";
import { RECORDED_RULES } from "@/services/uciPreview/recordedRules";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { DEFAULT_SIMULATION, useUIStore } from "@/store/uiStore";
import type {
	CommandDefinition,
	RibbonButton,
	RibbonDefinition,
	RibbonLocation,
	RibbonTab,
} from "@/types/ribbon";

vi.setConfig({ testTimeout: 60_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

describe("#191 C3 the global command bar, against the recordings", () => {
	const parsed = parseRecordedRibbon("application");
	const bar = (ribbonDebug = false) =>
		simulateBar(
			{ tabs: parsed.ribbon.tabs },
			ribbonRules(parsed),
			{
				location: "Global",
				entity: "application",
				selectedCount: 0,
				privileges: "all",
				recorded: RECORDED_RULES,
			},
			{ ribbonDebug },
		);

	it("shows what the header showed: Unified Interface's own buttons, then Connect and share", () => {
		const shown = bar(true)
			.filter((e) => e.verdict.outcome === true)
			.map((e) => e.id);
		// The live header (Sales Hub): Assistant, New, Settings, Help, Connect and share, and
		// Command checker with ribbondebug.
		expect(shown).toEqual([
			"Assistant",
			"CreateNewRecord",
			"Settings",
			"Help",
			"Mscrm.Sales.GlobalTab.Tools.GatherCustomerFeedback",
			"CommandChecker",
		]);
	});

	it("decides every one: the Outlook mail app's buttons are hidden in the browser, as recorded", () => {
		const unknown = bar().filter((e) => e.verdict.outcome === "unknown");
		expect(unknown.map((e) => e.id)).toEqual([]);
		const track = bar().find((e) => e.id === "MailApp.TrackRegarding.Button")!;
		expect(track.verdict.outcome).toBe(false);
		expect(track.verdict.rules.flatMap((r) => r.notes).some((n) => n.basis === "outlook")).toBe(
			true,
		);
	});

	it("takes GlobalTab's controls only, in Command Checker's order where Sequences differ", () => {
		const entries = bar().filter((e) => e.kind === "classic");
		expect(entries.every((e) => e.kind === "classic" && e.tabId === "Mscrm.GlobalTab")).toBe(
			true,
		);
		const recorded = Object.keys(
			commandCheckerCapture().contexts["Global.application.sel0"],
		).filter((id) => !id.includes(".Menu.")); // menu items aren't on the bar
		const sequence = new Map(
			entries.map((e) => [e.id, e.kind === "classic" ? e.button.sequence : 0] as const),
		);
		const groupOf = new Map(entries.map((e) => [e.id, e.kind === "classic" ? e.groupId : ""]));
		const at = new Map(entries.map((e, i) => [e.id, i] as const));
		const ids = recorded.filter((id) => at.has(id));
		expect(ids.length).toBeGreaterThan(20);
		// Unified Interface orders controls of one group with the same Sequence its own way (the
		// Outlook mail app's eight at Sequence 5): all hidden, so the bar doesn't show it.
		for (let i = 0; i < ids.length; i++)
			for (let j = i + 1; j < ids.length; j++) {
				const [a, b] = [ids[i], ids[j]];
				if (groupOf.get(a) === groupOf.get(b) && sequence.get(a) === sequence.get(b))
					continue;
				expect(at.get(a)! < at.get(b)!, `${a} before ${b}`).toBe(true);
			}
	});
});

const button = (id: string, sequence: number, over: Partial<RibbonButton> = {}): RibbonButton => ({
	id,
	label: id,
	kind: "button",
	sequence,
	templateAlias: "o1",
	commandId: `Cmd.${id}`,
	hidden: false,
	oob: false,
	custom: true,
	managed: false,
	origin: "unmanaged",
	...over,
});
const GLOBAL: RibbonTab = {
	id: "Mscrm.GlobalTab",
	label: "Home Tab",
	sequence: 10,
	tabDisplayRules: [],
	groups: [
		{
			id: "Mscrm.GlobalTab.New",
			label: "New",
			sequence: 10,
			template: "Mscrm.Templates.Flexible2",
			buttons: [
				button("my.Launcher", 2010, { modernImage: "Rocket" } as Partial<RibbonButton>),
			],
		},
		{
			id: "Mscrm.GlobalTab.Tools",
			label: "Tools",
			sequence: 20,
			template: "Mscrm.Templates.Flexible2",
			buttons: [button("ms.Share", 55, { oob: true, custom: false, origin: "managed" })],
		},
	],
};
const empty = (location: RibbonLocation): RibbonDefinition => ({
	location,
	entityLogicalName: location === "Application" ? "" : "account",
	tabs: [],
});

let container: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) =>
	act(() => root.render(<FluentProvider theme={webLightTheme}>{node}</FluentProvider>));
const cmd = (id: string) => container.querySelector<HTMLButtonElement>(`[data-simulated="${id}"]`);

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
	window.localStorage.clear();
	const commands: CommandDefinition[] = ["my.Launcher", "ms.Share"].map((id) => ({
		id: `Cmd.${id}`,
		enableRules: [],
		displayRules: [],
		actions: [],
	}));
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: empty("HomepageGrid"),
			SubGrid: empty("SubGrid"),
			Form: empty("Form"),
			Application: { ...empty("Application"), tabs: [GLOBAL] },
		},
		commands,
		displayRules: [],
		enableRules: [],
		locLabels: [],
	} as never);
	useSelectionStore.getState().setLocation("Application");
	useSelectionStore.getState().setTabId("Mscrm.GlobalTab");
	useModernCommandStore.getState().reset();
	useSessionStore.setState({ activeEntity: null });
	useUIStore.setState({
		canvasMode: "simulate",
		simulation: DEFAULT_SIMULATION,
		newButtonGroupId: null,
		newButtonPlace: null,
		announcement: "",
	});
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	document.body.innerHTML = "";
});

describe("#191 C3 Simulate's Application location", () => {
	it("draws the header's bar as icons, each named by its label", () => {
		render(<SimulateCanvas location="Application" />);
		const header = container.querySelector('[aria-label="Global commands"]')!;
		const ids = [...header.querySelectorAll<HTMLElement>("[data-simulated]")].map(
			(b) => b.dataset.simulated,
		);
		expect(ids).toEqual([
			"Assistant",
			"CreateNewRecord",
			"Settings",
			"Help",
			"my.Launcher",
			"ms.Share",
		]);
		// Icons only: the label is the button's text for assistive technology, and its tooltip.
		expect(cmd("my.Launcher")!.textContent).toBe("my.Launcher");
		expect(cmd("my.Launcher")!.title).toBe("my.Launcher");
		expect(container.querySelector('[aria-label="Selected records"]')).toBeNull();
	});

	it("adds a button in GlobalTab's New group wherever the marker is", () => {
		render(<SimulateCanvas location="Application" />);
		// The marker before Microsoft's Share: still the New group, which draws before Tools.
		const gap = [...container.querySelectorAll("[data-simulated]")].findIndex(
			(b) => b === cmd("ms.Share"),
		);
		act(() => container.querySelector<HTMLElement>(`[data-insert-gap="${gap}"]`)!.click());
		expect(useUIStore.getState().newButtonGroupId).toBe("Mscrm.GlobalTab.New");
		expect(useUIStore.getState().newButtonPlace?.sequence).toBeGreaterThan(2010);
	});

	it("moves your own buttons only: Microsoft's global buttons are read-only", () => {
		render(<SimulateCanvas location="Application" />);
		expect(cmd("my.Launcher")!.getAttribute("draggable")).toBe("true");
		expect(cmd("ms.Share")!.getAttribute("draggable")).toBeNull();
		// Moving yours past Microsoft's Tools buttons can't be done, and is said.
		act(() => {
			cmd("my.Launcher")!.dispatchEvent(
				new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }),
			);
		});
		expect(useUIStore.getState().announcement).toMatch(
			/the global command bar takes your buttons only in its New group/,
		);
	});
});

describe("#191 C3 review fixes", () => {
	it("says a control on another application tab isn't on the global command bar", () => {
		const other = { ...button("tmpl.Grid", 10), id: "tmpl.Grid" };
		render(
			<WhyItShows
				target={{
					kind: "classic",
					button: other,
					tabId: "Mscrm.HomepageGrid.{!EntityLogicalName}.MainTab",
				}}
			/>,
		);
		expect(container.textContent).toContain("Hidden here");
		expect(container.textContent).toContain("It isn't on GlobalTab");
	});

	it("names the command it really goes before, past Unified Interface's own items", () => {
		render(<SimulateCanvas location="Application" />);
		// The marker before Assistant: the new button still goes first in New, before yours.
		act(() => container.querySelector<HTMLElement>('[data-insert-gap="0"]')!.click());
		expect(useUIStore.getState().newButtonPlace?.where).toBe("before “my.Launcher”");
	});

	it("draws a Fluent icon in the header's colour, not the theme's dark foreground", () => {
		render(<SimulateCanvas location="Application" />);
		const svg = cmd("my.Launcher")!.querySelector("svg")!;
		expect(svg.style.color).toBe("inherit");
	});

	it("opens Command Checker on the app's home page, no entity", () => {
		expect(
			commandCheckerUrl(
				"https://org.crm.dynamics.com",
				"{!EntityLogicalName}",
				"Global",
				DEFAULT_SIMULATION,
			),
		).toBe("https://org.crm.dynamics.com/main.aspx?ribbondebug=true");
	});

	it("doesn't take the header for a sub-grid, nor an inverted Outlook rule as known", () => {
		const ctx = { location: "Global" as const, entity: "application", selectedCount: 0 };
		expect(
			evaluateStep(
				{ kind: "SelectionCountRule", appliesTo: "PrimaryEntity", minimum: 1 },
				ctx,
			).outcome,
		).toBe(false);
		expect(
			evaluateStep(
				{
					kind: "RelationshipTypeRule",
					relationshipType: "NoRelationship",
					appliesTo: "SelectedEntity",
				} as never,
				ctx,
			).outcome,
		).toBe(true);
		const mail = {
			kind: "CustomRule" as const,
			library: "$webresource:new_MailAppScriptResource",
			functionName: "IsFollowed",
		};
		expect(evaluateStep(mail, ctx).outcome).toBe(false);
		expect(evaluateStep({ ...mail, invertResult: true } as never, ctx).outcome).toBe("unknown");
	});
});
