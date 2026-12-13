/**
 * #112: Properties says when an override of a Microsoft flyout or split button carries its whole
 * menu, and warns about a Microsoft control Unified Interface never draws (Mscrm.HideOnModern).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { ButtonNotices } from "@/components/properties-pane/ButtonNotices";
import { useRibbonStore } from "@/store/ribbonStore";
import type { RibbonButton, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MAIN = "Mscrm.HomepageGrid.account.MainTab";
const GROUP = `${MAIN}.Collaborate`;
const control = (over: Partial<RibbonButton>): RibbonButton =>
	({
		id: "Mscrm.HomepageGrid.account.Send",
		label: "Email a Link",
		kind: "splitButton",
		sequence: 10,
		templateAlias: "o1",
		commandId: "Mscrm.SendShortcutSelected",
		hidden: false,
		oob: true,
		custom: false,
		managed: false,
		origin: "oob",
		menu: {
			id: "Mscrm.HomepageGrid.account.Send.Menu",
			sections: [
				{
					id: "Mscrm.HomepageGrid.account.Send.MenuSection",
					sequence: 10,
					controlsId: "Mscrm.HomepageGrid.account.Send.Controls",
					controls: [],
				},
			],
		},
		...over,
	}) as RibbonButton;
const detect = (over: Partial<RibbonButton> = {}): RibbonButton =>
	control({
		id: "Mscrm.HomepageGrid.account.Detect",
		label: "Detect",
		kind: "button",
		commandId: "Mscrm.DetectDuplicates",
		menu: undefined,
		...over,
	});
const def = (location: RibbonLocation, tabs: RibbonDefinition["tabs"] = []): RibbonDefinition => ({
	location,
	entityLogicalName: location === "Application" ? "" : "account",
	tabs,
});

let container: HTMLDivElement;
let root: Root;
const render = (ui: React.ReactElement) =>
	act(() => root.render(<FluentProvider theme={webLightTheme}>{ui}</FluentProvider>));
const bars = () => [...document.body.querySelectorAll(".fui-MessageBar")].map((b) => b.textContent);
const notices = (b: RibbonButton) => (
	<ButtonNotices button={b} location="HomepageGrid" tabId={MAIN} groupId={GROUP} overrides={[]} />
);

beforeEach(() => {
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: def("HomepageGrid", [
				{
					id: MAIN,
					label: "Account",
					sequence: 10,
					tabDisplayRules: [],
					groups: [
						{
							id: GROUP,
							label: "Collaborate",
							sequence: 10,
							template: "Mscrm.Templates.Flexible2",
							buttons: [control({}), detect()],
						},
					],
				},
			]),
			SubGrid: def("SubGrid"),
			Form: def("Form"),
			Application: def("Application"),
		},
		commands: [
			{
				id: "Mscrm.DetectDuplicates",
				enableRules: [],
				displayRules: ["Mscrm.HideOnModern"],
				actions: [],
			},
		],
		displayRules: [],
		enableRules: [],
		locLabels: [],
	} as never);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	document.body.innerHTML = "";
});

describe("#112 Properties notices", () => {
	it("says an override of a Microsoft split button includes its menu", () => {
		// After Create override, the current control is marked as yours; the loaded one isn't.
		render(notices(control({ origin: "unmanaged", oob: false, custom: true })));
		expect(bars().some((t) => t?.includes("Your override includes the menu"))).toBe(true);
		expect(bars().some((t) => t?.includes("Out-of-the-box button"))).toBe(false);
	});

	it("says nothing of the kind for the split button as loaded, or for your own flyout", () => {
		render(notices(control({})));
		expect(bars().some((t) => t?.includes("Your override includes the menu"))).toBe(false);
		// Your own (loaded as yours): the layer merges its menu, no copy is made.
		useRibbonStore.setState((s) => {
			const base = structuredClone(s.baseline);
			base.HomepageGrid.tabs[0].groups[0].buttons[0].origin = "unmanaged";
			return { baseline: base };
		});
		render(notices(control({ origin: "unmanaged" })));
		expect(bars().some((t) => t?.includes("Your override includes the menu"))).toBe(false);
	});

	it("says your customizations already override a split button, loaded that way", () => {
		useRibbonStore.setState((st) => {
			const base = structuredClone(st.baseline);
			base.HomepageGrid.tabs[0].groups[0].buttons[0].overridden = true;
			return { baseline: base };
		});
		render(notices(control({ overridden: true })));
		// One notice at a time: the out-of-the-box one leads (it has Create override), this one follows.
		const more = [...document.body.querySelectorAll("button")].find((b) =>
			/^\+\d+ more$/.test(b.textContent?.trim() ?? ""),
		);
		act(() => more?.click());
		expect(bars().some((t) => t?.includes("Your customizations override this control"))).toBe(
			true,
		);
	});

	it("warns that Unified Interface doesn't draw a Microsoft control with Mscrm.HideOnModern", () => {
		render(notices(detect()));
		expect(bars().some((t) => t?.includes("Not shown in Unified Interface"))).toBe(true);
		// Overridden this session: still Microsoft's as loaded, still warned.
		render(notices(detect({ origin: "unmanaged" })));
		expect(bars().some((t) => t?.includes("Not shown in Unified Interface"))).toBe(true);
	});
});
