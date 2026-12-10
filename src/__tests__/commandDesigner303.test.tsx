import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { CommandDesigner } from "@/components/ribbon-canvas/designer/CommandDesigner";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore } from "@/store/uiStore";
import { mapAppActionRows } from "@/services/modernCommands";
import { barOrder, designerBar, planPlacement, type BarInput } from "@/services/uciPreview/bar";
import { placementGoal } from "@/utils/simulation";
import { barEditing } from "@/components/ribbon-canvas/simulate/barCommands";
import { readablePlaceholders, setEntityNames } from "@/utils/displayText";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import type { Solution } from "@/types/solution";
import type { RibbonButton, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

/**
 * #303: Edit's command designer — the bar in Unified Interface's order with the commands that
 * aren't on it kept and marked, a commands list beside it, and a toolbar (New, Duplicate, Hide,
 * Delete, Switch command bar).
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const CONTACT_MD = "608861bc-50a4-4c5f-a02c-21fe1943e2cf";
const SOLUTION_ID = "5a5a5a5a-0000-0000-0000-000000000001";
const MAIN = "Mscrm.HomepageGrid.contact.MainTab";

const button = (id: string, label: string, sequence: number, over: Partial<RibbonButton> = {}) =>
	({
		id,
		label,
		kind: "button",
		sequence,
		templateAlias: "o1",
		commandId: `${id}.Command`,
		hidden: false,
		oob: true,
		custom: false,
		managed: false,
		origin: "oob",
		...over,
	}) as RibbonButton;

const mine = (id: string, label: string, sequence: number, over: Partial<RibbonButton> = {}) =>
	button(id, label, sequence, { oob: false, custom: true, origin: "unmanaged", ...over });

function ribbon(location: RibbonLocation): RibbonDefinition {
	return {
		location,
		entityLogicalName: "contact",
		tabs: [
			{
				id: MAIN,
				label: "Main",
				sequence: 10,
				tabDisplayRules: [],
				groups: [
					{
						id: "G",
						label: "Management",
						sequence: 10,
						template: "Mscrm.Templates.Flexible2",
						buttons: [
							button("Mscrm.HomepageGrid.contact.NewRecord", "New", 10),
							button("Mscrm.HomepageGrid.contact.Hidden", "Gone", 20, {
								hidden: true,
							}),
							mine("cbs.Mine", "Mine", 30),
							button("Mscrm.HomepageGrid.contact.Flyout", "Run Report", 40, {
								kind: "flyout",
								menu: {
									id: "Mscrm.HomepageGrid.contact.Flyout.Menu",
									sections: [
										{
											id: "S",
											title: "",
											sequence: 10,
											displayMode: "Menu16",
											controls: [
												button("Report.One", "First report", 10),
												button("Report.Two", "Second report", 20),
											],
										},
									],
								},
							} as Partial<RibbonButton>),
						],
					},
				],
			},
		],
	};
}

const row = (over: Record<string, unknown>) => ({
	context: 1,
	_contextentity_value: CONTACT_MD,
	contextvalue: "contact",
	location: 1,
	type: 0,
	hidden: false,
	isdisabled: false,
	origin: 0,
	...over,
});

let container: HTMLDivElement;
let root: Root;
function render() {
	act(() =>
		root.render(
			<FluentProvider theme={webLightTheme}>
				<CommandDesigner location={useSelectionStore.getState().location} />
			</FluentProvider>,
		),
	);
}
const bar = () =>
	[...container.querySelectorAll<HTMLElement>("[data-simulated]")].map((b) => b.textContent);
const onBar = (text: string) =>
	[...container.querySelectorAll<HTMLElement>("[data-simulated]")].find(
		(b) => b.textContent === text,
	)!;
const toolbarButton = (name: string) =>
	[...container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find((b) =>
		b.textContent?.trim().startsWith(name),
	)!;
const click = (el: Element) => act(() => (el as HTMLElement).click());
const rows = () => [
	...container.querySelectorAll<HTMLElement>('[aria-label="Commands"] [role="treeitem"]'),
];
const findButton = (id: string) =>
	useRibbonStore
		.getState()
		.ribbons.HomepageGrid.tabs[0].groups[0].buttons.find((b) => b.id === id);

describe("#303 command designer", () => {
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		useRibbonStore.getState().loadWorkspace({
			ribbons: {
				HomepageGrid: ribbon("HomepageGrid"),
				SubGrid: { ...ribbon("SubGrid"), tabs: [] },
				Form: { ...ribbon("Form"), tabs: [] },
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
			activeSolution: {
				id: SOLUTION_ID,
				uniqueName: "CBSLiveTest",
				friendlyName: "CBS Live Test",
				isManaged: false,
				publisherPrefix: "cbstest",
			} as Solution,
		});
		useSelectionStore.getState().setLocation("HomepageGrid");
		useSelectionStore.getState().setTabId(MAIN);
		useSelectionStore.getState().clearSelection();
		const s = useModernCommandStore.getState();
		s.reset();
		s.finishLoad(s.beginLoad("contact"), {
			apps: [],
			commands: mapAppActionRows([
				row({
					appactionid: "aaaaaaaa-0000-0000-0000-000000000001",
					name: "cbstest_Survey",
					uniquename: "cbstest_Survey",
					buttonlabeltext: "Send survey",
					sequence: 500,
					ismanaged: false,
				}),
				row({
					appactionid: "aaaaaaaa-0000-0000-0000-000000000002",
					name: "cbstest_Off",
					uniquename: "cbstest_Off",
					buttonlabeltext: "Switched off",
					sequence: 600,
					hidden: true,
					ismanaged: false,
				}),
			]),
		});
		s.setSolutionCommandIds(
			`${useSessionStore.getState().connectionUrl}|${SOLUTION_ID}`,
			new Set([
				"aaaaaaaa-0000-0000-0000-000000000001",
				"aaaaaaaa-0000-0000-0000-000000000002",
			]),
		);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useSessionStore.setState({ activeSolution: null });
	});

	describe("the bar model", () => {
		const input = (): BarInput => ({
			tabs: useRibbonStore.getState().ribbons.HomepageGrid.tabs,
			modern: useModernCommandStore.getState().commands,
		});

		it("keeps what isn't on the bar, where the ribbon puts it, saying why", () => {
			const entries = designerBar(input(), false);
			expect(entries.map((e) => [e.id, e.verdict.outcome, e.verdict.offBar])).toEqual([
				["Mscrm.HomepageGrid.contact.NewRecord", true, undefined],
				["Mscrm.HomepageGrid.contact.Hidden", false, "hidden"],
				["cbs.Mine", true, undefined],
				["Mscrm.HomepageGrid.contact.Flyout", true, undefined],
				["modern:aaaaaaaa-0000-0000-0000-000000000001", true, undefined],
				["modern:aaaaaaaa-0000-0000-0000-000000000002", false, "modernHidden"],
			]);
			expect(entries.find((e) => e.id.endsWith("Flyout"))?.drawn).toBe("flyout");
			// Simulate's order is unchanged: barOrder alone still leaves them out.
			expect(barOrder(input()).map((e) => e.id)).not.toContain(
				"Mscrm.HomepageGrid.contact.Hidden",
			);
		});

		it("places a button between a hidden command and the next", () => {
			const entries = designerBar(input(), false);
			const tabOf = () => MAIN;
			// The gap after the hidden Gone, before Mine.
			const plan = planPlacement(input(), placementGoal(entries, 2, tabOf));
			expect(plan).toMatchObject({ tabId: MAIN, groupId: "G" });
			expect(plan!.sequence).toBeGreaterThan(20);
			expect(plan!.sequence).toBeLessThan(30);
		});
	});

	describe("review fixes", () => {
		const input = (): BarInput => ({
			tabs: useRibbonStore.getState().ribbons.HomepageGrid.tabs,
			modern: useModernCommandStore.getState().commands,
		});

		it("never places a button in a hidden group", () => {
			const tabs = input().tabs.map((t) => ({
				...t,
				groups: t.groups.map((g) => ({ ...g, hidden: true })),
			}));
			const hidden = { ...input(), tabs };
			const entries = designerBar(hidden, false);
			expect(
				planPlacement(
					hidden,
					placementGoal(entries, 2, () => MAIN),
				),
			).toBeNull();
		});

		it("doesn't move a Microsoft button that isn't on the bar; yours moves", () => {
			const entries = designerBar(input(), false);
			const editing = barEditing({
				location: "HomepageGrid",
				listed: entries,
				input: input(),
				textOf: (e) => e.id,
			});
			const gone = entries.find((e) => e.id === "Mscrm.HomepageGrid.contact.Hidden")!;
			expect(editing.canMove(gone)).toBe(false);
			act(() =>
				useRibbonStore.getState().setButtonProp("HomepageGrid", MAIN, "G", "cbs.Mine", {
					hidden: true,
				}),
			);
			const after = designerBar(input(), false);
			const mineHidden = after.find((e) => e.id === "cbs.Mine")!;
			expect(mineHidden.verdict.outcome).toBe(false);
			expect(
				barEditing({
					location: "HomepageGrid",
					listed: after,
					input: input(),
					textOf: (e) => e.id,
				}).canMove(mineHidden),
			).toBe(true);
		});
	});

	it("draws every command on one wrapped bar, the hidden ones struck, none under ⋮", () => {
		render();
		expect(bar()).toEqual(["New", "Gone", "Mine", "Run Report", "Send survey", "Switched off"]);
		expect(onBar("Gone").getAttribute("aria-description")).toContain("HideCustomAction");
		expect(container.querySelector('[aria-label="More commands"]')).toBeNull();
	});

	it("lists the commands in the bar's order, opens a menu to its items, and finds by search", () => {
		render();
		expect(rows().map((r) => r.querySelector("span")?.textContent)).toHaveLength(6);
		expect(rows()[1].textContent).toContain("Hidden");
		expect(rows()[4].textContent).toContain("Modern");
		// Choosing a menu item selects it, and its menu opens.
		act(() =>
			useSelectionStore
				.getState()
				.selectButtonInContext("HomepageGrid", MAIN, "G", "Report.Two"),
		);
		expect(rows().some((r) => r.textContent?.startsWith("Second report"))).toBe(true);
		// Search: a menu item's text finds its menu too.
		const search = container.querySelector<HTMLInputElement>(
			'input[aria-label="Search commands"]',
		)!;
		act(() => {
			const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
			set.call(search, "first");
			search.dispatchEvent(new Event("input", { bubbles: true }));
		});
		expect(rows().map((r) => r.textContent?.replace(/Actions for.*$/, ""))).toEqual([
			expect.stringContaining("Run Report"),
			expect.stringContaining("First report"),
		]);
	});

	it("chooses a command from the list or the bar, and the toolbar acts on it", () => {
		render();
		expect(toolbarButton("Hide").getAttribute("aria-disabled")).toBe("true");
		click(rows().find((r) => r.textContent?.startsWith("Mine"))!);
		expect(useSelectionStore.getState().selectedButtonId).toBe("cbs.Mine");
		// Yours: hidden straight away, shown again.
		click(toolbarButton("Hide"));
		expect(findButton("cbs.Mine")?.hidden).toBe(true);
		click(toolbarButton("Show"));
		expect(findButton("cbs.Mine")?.hidden).toBe(false);
		// Duplicate.
		click(toolbarButton("Duplicate"));
		expect(
			useRibbonStore.getState().ribbons.HomepageGrid.tabs[0].groups[0].buttons.length,
		).toBe(5);
		// Delete asks first.
		click(onBar("Mine"));
		click(toolbarButton("Delete"));
		const confirm = [...document.querySelectorAll("button")].find(
			(b) => b.textContent === "Delete button",
		)!;
		expect(findButton("cbs.Mine")).toBeDefined();
		click(confirm);
		expect(findButton("cbs.Mine")).toBeUndefined();
	});

	it("Microsoft's button hides through the warning, and can't be deleted", () => {
		render();
		click(onBar("New"));
		expect(toolbarButton("Delete").getAttribute("aria-disabled")).toBe("true");
		click(toolbarButton("Hide"));
		expect(document.body.textContent).toContain("display rule");
		expect(findButton("Mscrm.HomepageGrid.contact.NewRecord")?.hidden).toBe(false);
	});

	it("hides and deletes your modern command as changes to publish", () => {
		render();
		click(onBar("Send survey"));
		expect(useModernCommandStore.getState().selectedCommandId).toBe(
			"aaaaaaaa-0000-0000-0000-000000000001",
		);
		expect(toolbarButton("Duplicate").getAttribute("aria-disabled")).toBe("true");
		click(toolbarButton("Hide"));
		expect(useRibbonStore.getState().modernChanges).toEqual([
			expect.objectContaining({
				kind: "update",
				id: "aaaaaaaa-0000-0000-0000-000000000001",
				draft: expect.objectContaining({ hidden: true }),
			}),
		]);
		click(toolbarButton("Delete"));
		click(
			[...document.querySelectorAll("button")].find(
				(b) => b.textContent === "Delete command",
			)!,
		);
		expect(useRibbonStore.getState().modernChanges.at(-1)).toMatchObject({
			kind: "delete",
			id: "aaaaaaaa-0000-0000-0000-000000000001",
		});
	});

	it("takes a button dragged from Solution elements as your copy, placed where it's dropped", () => {
		render();
		const source = mine("cbs.Elsewhere", "Elsewhere", 10);
		const dataTransfer = {
			types: ["application/x-rw-se"],
			dropEffect: "none",
			getData: (type: string) =>
				type === "application/x-rw-se" ? JSON.stringify({ button: source }) : "",
		};
		for (const type of ["dragover", "drop"]) {
			const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 0 });
			Object.defineProperty(ev, "dataTransfer", { value: dataTransfer });
			// jsdom lays nothing out: the pointer counts as past New's middle, so after it.
			act(() => {
				onBar("New").dispatchEvent(ev);
			});
			expect(ev.defaultPrevented).toBe(true);
		}
		expect(dataTransfer.dropEffect).toBe("copy");
		const copy = useRibbonStore
			.getState()
			.ribbons.HomepageGrid.tabs[0].groups[0].buttons.find((b) => b.label === "Elsewhere")!;
		expect(copy.id).not.toBe("cbs.Elsewhere");
		expect(bar().slice(0, 2)).toEqual(["New", "Elsewhere"]);
		expect(useSelectionStore.getState().selectedButtonId).toBe(copy.id);
	});

	it("New › Button adds after the selected command; Switch command bar changes the location", () => {
		render();
		click(onBar("Mine"));
		click(toolbarButton("New"));
		click(
			[...document.querySelectorAll('[role="menuitem"]')].find((m) =>
				m.textContent?.startsWith("Button"),
			)!,
		);
		const ui = useUIStore.getState();
		expect(ui.newButtonGroupId).toBe("G");
		expect(ui.newButtonPlace?.where).toBe("before “Run Report”");
		expect(ui.newButtonPlace!.sequence).toBeGreaterThan(30);
		expect(ui.newButtonPlace!.sequence).toBeLessThan(40);
		act(() => useUIStore.setState({ newButtonGroupId: null, newButtonPlace: null }));

		click(toolbarButton("Switch command bar"));
		click(
			[...document.querySelectorAll('[role="menuitemradio"]')].find(
				(m) => m.textContent === "Main form",
			)!,
		);
		expect(useSelectionStore.getState().location).toBe("Form");
	});
	it("the list's menu deletes through its confirm (#303 review)", () => {
		render();
		const row = rows().find((r) => r.textContent?.startsWith("Mine"))!;
		act(() => {
			row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
		});
		click(
			[...document.querySelectorAll('[role="menuitem"]')].find(
				(m) => m.textContent === "Delete…",
			)!,
		);
		const confirm = [...document.querySelectorAll("button")].find(
			(b) => b.textContent === "Delete button",
		);
		expect(confirm).toBeDefined();
		click(confirm!);
		expect(findButton("cbs.Mine")).toBeUndefined();
	});

	it("New › Button with nothing selected falls back to the first group when the bar ends in modern commands", () => {
		render();
		click(toolbarButton("New"));
		click(
			[...document.querySelectorAll('[role="menuitem"]')].find((m) =>
				m.textContent?.startsWith("Button"),
			)!,
		);
		expect(useUIStore.getState().newButtonGroupId).toBe("G");
		act(() => useUIStore.setState({ newButtonGroupId: null, newButtonPlace: null }));
	});

	it("a menu item selected: the toolbar says to change it in its menu", () => {
		render();
		act(() =>
			useSelectionStore
				.getState()
				.selectButtonInContext("HomepageGrid", MAIN, "G", "Report.Two"),
		);
		const hide = toolbarButton("Hide");
		expect(hide.getAttribute("aria-disabled")).toBe("true");
		const tip = hide.getAttribute("aria-describedby");
		expect(tip && document.getElementById(tip)?.textContent).toMatch(/A menu item/);
	});

	it("a Solution elements drop on the bar's blank space goes after the last button a Sequence can reach", () => {
		render();
		const fill = container.querySelector<HTMLElement>(
			'[role="toolbar"][aria-label="Main grid command bar"]',
		)!;
		const source = mine("cbs.Elsewhere", "Elsewhere", 10);
		const dataTransfer = {
			types: ["application/x-rw-se"],
			dropEffect: "none",
			getData: (type: string) =>
				type === "application/x-rw-se" ? JSON.stringify({ button: source }) : "",
		};
		for (const type of ["dragover", "drop"]) {
			const ev = new MouseEvent(type, { bubbles: true, cancelable: true });
			Object.defineProperty(ev, "dataTransfer", { value: dataTransfer });
			act(() => {
				fill.dispatchEvent(ev);
			});
			expect(ev.defaultPrevented).toBe(true);
		}
		expect(
			useRibbonStore
				.getState()
				.ribbons.HomepageGrid.tabs[0].groups[0].buttons.some(
					(b) => b.label === "Elsewhere",
				),
		).toBe(true);
	});

	describe("UX review", () => {
		it("right-clicking a bar command opens the button's full menu, with add and move first", () => {
			render();
			act(() => {
				onBar("Mine").dispatchEvent(
					new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
				);
			});
			const items = [...document.querySelectorAll('[role="menuitem"]')].map(
				(m) => m.textContent,
			);
			expect(items.slice(0, 2)).toEqual(["Add a button before", "Add a button after"]);
			expect(items).toContain("Edit properties");
			expect(items).toContain("Delete…");
			expect(useSelectionStore.getState().selectedButtonId).toBe("cbs.Mine");
		});

		it("a Fluent glyph on Dynamics 365's light bar takes the bar's colour, not the theme's", () => {
			act(() =>
				root.render(
					<FluentProvider theme={webLightTheme}>
						<span style={{ color: "rgb(1, 2, 3)" }}>
							<RibbonButtonIcon button={mine("x", "X", 10)} size={16} light />
						</span>
					</FluentProvider>,
				),
			);
			expect(container.querySelector("svg")?.getAttribute("style")).toContain(
				"color: inherit",
			);
		});

		it("{!EntityDisplayName:task} reads as the entity's name", () => {
			setEntityNames((name) => (name === "task" ? "Task" : undefined));
			expect(readablePlaceholders("{!EntityDisplayName:task}")).toBe("Task");
			expect(readablePlaceholders("{!EntityDisplayName:fax}")).toBe("Fax");
			expect(readablePlaceholders("{!EntityDisplayName:cbs_thing}")).toBe("cbs_thing");
		});
	});
});
