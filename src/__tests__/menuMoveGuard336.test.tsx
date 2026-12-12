/**
 * #336: a flyout or split button that isn't yours could be moved in place (a drag in Group
 * cards or Classic, Move to): moveButton's copy-and-hide path skips controls with a menu, so it
 * fell through to an in-place move, and publish then refused it ("Moving or re-ordering … only
 * your own unmanaged buttons"), naming a button the user never meant to move. It isn't moved.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { GroupCards } from "@/components/ribbon-canvas/GroupCards";
import { ButtonContextMenu } from "@/components/shared/ButtonContextMenu";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseRibbonXml } from "@/services/xmlParser";
import { planScope } from "@/services/publishPlan";
import { useRibbonStore } from "@/store/ribbonStore";
import { groupControls } from "@/utils/ribbonMenu";
import type { RibbonDefinition, RibbonLocation } from "@/types/ribbon";

const OOB = readFileSync(
	resolve(__dirname, "../__fixtures__/ribbon/contact-homepage-menus.xml"),
	"utf-8",
);
const TAB = "Mscrm.HomepageGrid.contact.MainTab";
const MANAGEMENT = `${TAB}.Management`;
const COLLABORATE = `${TAB}.Collaborate`;
const DETECT = "Mscrm.HomepageGrid.contact.Detect";

function load() {
	const p = parseRibbonXml(OOB, "HomepageGrid", "contact");
	for (const t of p.ribbon.tabs)
		for (const g of t.groups)
			for (const b of groupControls(g)) {
				b.origin = "oob";
				b.oob = true;
				b.custom = false;
				b.managed = false;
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
const s = () => useRibbonStore.getState();
const plan = () =>
	planScope({
		locations: [{ current: s().ribbons.HomepageGrid, baseline: s().baseline.HomepageGrid }],
		commands: [],
		baselineCommands: [],
		enableRules: [],
		baselineEnableRules: [],
		displayRules: [],
		baselineDisplayRules: [],
	});

beforeEach(load);

describe("#336 a menu that isn't yours isn't moved in place", () => {
	it("a drag of Microsoft's flyout to another place in its group changes nothing", () => {
		const group = s().ribbons.HomepageGrid.tabs[0].groups.find((g) => g.id === MANAGEMENT)!;
		const first = [...group.buttons].sort((a, b) => a.sequence - b.sequence)[0];
		const snapshot = JSON.stringify(s().ribbons);
		const moved = s().moveButton(
			{ location: "HomepageGrid", tabId: TAB, groupId: MANAGEMENT, buttonId: DETECT },
			{ location: "HomepageGrid", tabId: TAB, groupId: MANAGEMENT, beforeButtonId: first.id },
		);
		expect(moved).toBeNull();
		expect(JSON.stringify(s().ribbons)).toBe(snapshot);
		expect(plan().unsupported).toEqual([]);
	});

	it("nor into another group", () => {
		const snapshot = JSON.stringify(s().ribbons);
		expect(
			s().moveButton(
				{ location: "HomepageGrid", tabId: TAB, groupId: MANAGEMENT, buttonId: DETECT },
				{ location: "HomepageGrid", tabId: TAB, groupId: COLLABORATE },
			),
		).toBeNull();
		expect(JSON.stringify(s().ribbons)).toBe(snapshot);
		expect(plan().unsupported).toEqual([]);
	});

	it("your own flyout still moves", () => {
		load();
		// Yours: added this session.
		s().createButton({
			location: "HomepageGrid",
			tabId: TAB,
			groupId: MANAGEMENT,
			button: {
				id: "cbs.MyFlyout",
				label: "Mine",
				kind: "flyout",
				templateAlias: "o1",
				commandId: "cbs.MyFlyout.Command",
				hidden: false,
				oob: false,
				custom: true,
				managed: false,
			},
		});
		expect(
			s().moveButton(
				{
					location: "HomepageGrid",
					tabId: TAB,
					groupId: MANAGEMENT,
					buttonId: "cbs.MyFlyout",
				},
				{ location: "HomepageGrid", tabId: TAB, groupId: COLLABORATE },
			),
		).toBe("cbs.MyFlyout");
	});
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

describe("#336 the UI doesn't offer the move", () => {
	let container: HTMLDivElement;
	let root: Root;
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});
	const tab = () => s().ribbons.HomepageGrid.tabs[0];

	it("Group cards: Microsoft's flyout can't be dragged; Microsoft's plain button can", () => {
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<GroupCards tab={tab()} location="HomepageGrid" />
				</FluentProvider>,
			),
		);
		const row = (id: string) =>
			container.querySelector<HTMLElement>(`[data-card-button="${id}"]`) ??
			[...container.querySelectorAll<HTMLElement>("[data-card-button]")].find((r) =>
				r.outerHTML.includes(id),
			);
		const flyout = row(DETECT);
		expect(flyout).toBeTruthy();
		expect(flyout!.getAttribute("aria-roledescription")).not.toBe("draggable button");
		const plain = row("Mscrm.HomepageGrid.contact.Edit");
		if (plain) expect(plain.getAttribute("aria-roledescription")).toBe("draggable button");
	});

	it("its menu's Move to is off, saying why", () => {
		const group = tab().groups.find((g) => g.id === MANAGEMENT)!;
		const button = group.buttons.find((b) => b.id === DETECT)!;
		const anchor = document.createElement("button");
		document.body.appendChild(anchor);
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<ButtonContextMenu
						location="HomepageGrid"
						tab={tab()}
						target={{ button, groupId: MANAGEMENT, anchor }}
						onClose={() => {}}
					/>
				</FluentProvider>,
			),
		);
		const moveTo = [...document.querySelectorAll('[role="menuitem"]')].find((m) =>
			m.textContent?.startsWith("Move to"),
		)!;
		expect(moveTo.getAttribute("aria-disabled")).toBe("true");
		expect(moveTo.textContent).toContain("Its menu isn't yours");
		anchor.remove();
	});
});
