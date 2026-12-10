/**
 * #350 in the UI: the menu panel's drag, Alt+↑/↓ and Move to, and dragging between menus in
 * the command designer's Commands list.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { parseRibbonXml } from "@/services/xmlParser";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { FlyoutMenuPanel } from "@/components/ribbon-canvas/FlyoutMenuPanel";
import { CommandDesigner } from "@/components/ribbon-canvas/designer/CommandDesigner";
import { groupControls, menuItemsOf } from "@/utils/ribbonMenu";
import type { RibbonDefinition, RibbonLocation } from "@/types/ribbon";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const OOB = readFileSync(
	resolve(__dirname, "../__fixtures__/ribbon/contact-homepage-menus.xml"),
	"utf-8",
);
const TAB = "Mscrm.HomepageGrid.contact.MainTab";
const COLLABORATE = `${TAB}.Collaborate`;
const SEND = "Mscrm.HomepageGrid.contact.Send";
const COPY = "Mscrm.HomepageGrid.contact.Copy";

function load() {
	const p = parseRibbonXml(OOB, "HomepageGrid", "contact");
	for (const t of p.ribbon.tabs)
		for (const g of t.groups)
			for (const b of groupControls(g)) {
				b.origin = "oob";
				b.oob = true;
				b.custom = false;
			}
	const empty = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: "contact",
		tabs: [],
	});
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: p.ribbon,
			SubGrid: empty("SubGrid"),
			Form: empty("Form"),
			Application: { location: "Application", entityLogicalName: "", tabs: [] },
		},
		commands: p.commands,
		displayRules: p.displayRules,
		enableRules: p.enableRules,
		locLabels: p.locLabels,
	});
}
const cur = () => useRibbonStore.getState().ribbons.HomepageGrid;
const ctl = (id: string) =>
	cur()
		.tabs.flatMap((t) => t.groups.flatMap(groupControls))
		.find((b) => b.id === id)!;
const itemsOf = (id: string) =>
	[...ctl(id).menu!.sections[0].controls]
		.sort((a, b) => a.sequence - b.sequence)
		.map((b) => b.id);

let container: HTMLDivElement;
let root: Root;
const render = (ui: React.ReactNode) =>
	act(() => root.render(<FluentProvider theme={webLightTheme}>{ui}</FluentProvider>));
/** A drag's data, as the browser carries it between dragstart and drop. */
function dataTransfer() {
	const data = new Map<string, string>();
	return {
		get types() {
			return [...data.keys()];
		},
		effectAllowed: "all",
		dropEffect: "none",
		setData: (t: string, v: string) => void data.set(t, v),
		getData: (t: string) => data.get(t) ?? "",
	};
}
function fire(el: Element, type: string, dt: ReturnType<typeof dataTransfer>, clientY = 0) {
	const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
	Object.defineProperty(ev, "dataTransfer", { value: dt });
	act(() => {
		el.dispatchEvent(ev);
	});
	return ev;
}

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
	load();
	useSessionStore.setState({
		activeEntity: {
			metadataId: "608861bc-50a4-4c5f-a02c-21fe1943e2cf",
			logicalName: "contact",
			displayName: "Contact",
			isCustomEntity: false,
			isIntersect: false,
		},
	});
	useModernCommandStore.getState().reset();
	useSelectionStore.getState().setLocation("HomepageGrid");
	useSelectionStore.getState().selectButtonInContext("HomepageGrid", TAB, COLLABORATE, SEND);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

const panel = () => {
	const tab = cur().tabs.find((t) => t.id === TAB)!;
	render(<FlyoutMenuPanel tab={tab} location="HomepageGrid" />);
};
/** The panel's item buttons, in the menu's order. */
const itemButtons = () => [
	...container.querySelectorAll<HTMLButtonElement>("button[aria-label^='Menu item']"),
];

describe("#350 the menu panel", () => {
	it("Alt+↑ moves an item one place earlier in its menu", () => {
		panel();
		const [first, second] = itemsOf(SEND);
		act(() => {
			itemButtons()[1].dispatchEvent(
				new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }),
			);
		});
		expect(itemsOf(SEND)).toEqual([second, first]);
	});

	it("an item dragged onto another's upper half goes before it", () => {
		panel();
		const [first, second] = itemsOf(SEND);
		const dt = dataTransfer();
		fire(itemButtons()[1], "dragstart", dt);
		const row = itemButtons()[0].parentElement!;
		// jsdom lays nothing out: clientY 0 is the row's upper half.
		const over = fire(row, "dragover", dt, -1);
		expect(over.defaultPrevented).toBe(true);
		fire(row, "drop", dt, -1);
		expect(itemsOf(SEND)).toEqual([second, first]);
	});

	it("Move to lists other menus and the bar; another menu takes your copy", () => {
		const [first] = itemsOf(SEND);
		useSelectionStore.getState().selectButtonInContext("HomepageGrid", TAB, COLLABORATE, first);
		panel();
		const trigger = [...container.querySelectorAll("button")].find(
			(b) => b.getAttribute("aria-label") === "Move to another menu, or to the bar",
		)!;
		act(() => trigger.click());
		const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
		expect(items[0].textContent).toMatch(/^The bar, after/);
		// Copy's split button, by its resolved label.
		const copyTarget = items.find((m, i) => i > 0 && /^Copy/.test(m.textContent ?? ""))!;
		expect(copyTarget.getAttribute("aria-disabled")).not.toBe("true");
		act(() => copyTarget.click());
		expect(ctl(first).hidden).toBe(true);
		expect(menuItemsOf(ctl(COPY)).some((b) => b.id.endsWith(first))).toBe(true);
	});
});

describe("#350 the command designer's Commands list", () => {
	it("a menu item dragged onto another flyout's row goes into its menu, as your copy", () => {
		render(<CommandDesigner location="HomepageGrid" />);
		const rows = () => [
			...container.querySelectorAll<HTMLElement>('[aria-label="Commands"] [role="treeitem"]'),
		];
		const rowOf = (key: string) => rows().find((r) => r.dataset.commandKey === key)!;
		// Choosing an item opens its menu in the list.
		act(() =>
			useSelectionStore
				.getState()
				.selectButtonInContext("HomepageGrid", TAB, COLLABORATE, `${COPY}.View`),
		);
		const dragged = rowOf(`c:${COPY}/${COPY}.View`);
		expect(dragged.getAttribute("draggable")).toBe("true");
		const dt = dataTransfer();
		fire(dragged, "dragstart", dt);
		const sendRow = rowOf(`c:${SEND}`);
		// The lower part of a flyout's row: into its menu.
		const over = fire(sendRow, "dragover", dt, 1);
		expect(over.defaultPrevented).toBe(true);
		expect(sendRow.dataset.drop).toBe("into");
		fire(sendRow, "drop", dt, 1);
		expect(ctl(`${COPY}.View`).hidden).toBe(true);
		expect(menuItemsOf(ctl(SEND)).some((b) => b.id.endsWith(`${COPY}.View`))).toBe(true);
	});
});
