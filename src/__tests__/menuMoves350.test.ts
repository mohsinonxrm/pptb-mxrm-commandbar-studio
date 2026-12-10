/**
 * #350: moving controls into, out of and within flyout and split button menus, as publish can
 * write them. Your own moves; Microsoft's item re-orders within its menu (the menu's override,
 * #112); anything else moves as your copy with the original hidden (#26).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseRibbonXml } from "@/services/xmlParser";
import { generateRibbonDiffXml } from "@/services/xmlGenerator";
import { planScope } from "@/services/publishPlan";
import { summarizePublish } from "@/services/publishSummary";
import { controlMoveInPlace, controlMovePlan, useRibbonStore } from "@/store/ribbonStore";
import { groupControls, menuItemsOf } from "@/utils/ribbonMenu";
import type { RibbonButton, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

const OOB = readFileSync(
	resolve(__dirname, "../__fixtures__/ribbon/contact-homepage-menus.xml"),
	"utf-8",
);
const TAB = "Mscrm.HomepageGrid.contact.MainTab";
const COLLABORATE = `${TAB}.Collaborate`;
const MANAGEMENT = `${TAB}.Management`;
const SEND = "Mscrm.HomepageGrid.contact.Send";
const SEND_SECTION = `${SEND}.MenuSection`;
const COPY = "Mscrm.HomepageGrid.contact.Copy";
const COPY_SECTION = `${COPY}.MenuSection`;
const DETECT = "Mscrm.HomepageGrid.contact.Detect";

const parsed = () => parseRibbonXml(OOB, "HomepageGrid", "contact");
/** Everything loaded is Microsoft's, as provenance marks it. */
function asMicrosoft(def: RibbonDefinition): RibbonDefinition {
	for (const t of def.tabs)
		for (const g of t.groups)
			for (const b of groupControls(g)) {
				b.origin = "oob";
				b.oob = true;
				b.custom = false;
			}
	return def;
}
function load(edit?: (def: RibbonDefinition) => void) {
	const p = parsed();
	const ribbon = asMicrosoft(p.ribbon);
	edit?.(ribbon);
	const empty = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: "contact",
		tabs: [],
	});
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: ribbon,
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
const store = () => useRibbonStore.getState();
const cur = () => store().ribbons.HomepageGrid;
const base = () => store().baseline.HomepageGrid;
const all = (def: RibbonDefinition) => def.tabs.flatMap((t) => t.groups.flatMap(groupControls));
const ctl = (def: RibbonDefinition, id: string) => all(def).find((b) => b.id === id);
const itemsOf = (id: string) => menuItemsOf(ctl(cur(), id)!).map((b) => b.id);
const src = (groupId: string, buttonId: string) => ({
	location: "HomepageGrid" as const,
	tabId: TAB,
	groupId,
	buttonId,
});
const into = (groupId: string, parentId: string, sectionId: string, beforeId?: string) => ({
	location: "HomepageGrid" as const,
	tabId: TAB,
	groupId,
	menu: { parentId, sectionId },
	...(beforeId ? { beforeId } : {}),
});
function publish() {
	const p = parsed();
	const xml = generateRibbonDiffXml({
		current: cur(),
		baseline: base(),
		commands: store().commands,
		enableRules: store().enableRules,
		displayRules: store().displayRules,
		locLabels: store().locLabels,
		entityLogicalName: "contact",
		location: "HomepageGrid",
	});
	const plan = planScope({
		locations: [{ current: cur(), baseline: base() }],
		commands: store().commands,
		baselineCommands: p.commands,
		enableRules: [],
		baselineEnableRules: [],
		displayRules: [],
		baselineDisplayRules: [],
	});
	const doc = new DOMParser().parseFromString(xml, "application/xml");
	return { xml, doc, plan };
}
const actionAt = (doc: Document, location: string) =>
	Array.from(doc.querySelectorAll("CustomActions > CustomAction")).find(
		(c) => c.getAttribute("Location") === location,
	);
const hides = (doc: Document) =>
	Array.from(doc.querySelectorAll("HideCustomAction"), (h) => h.getAttribute("Location"));

beforeEach(() => load());

describe("#350 Microsoft's item within its own menu", () => {
	it("re-orders in place, published as the menu's override with the new order", () => {
		const plan = controlMovePlan(
			store(),
			src(COLLABORATE, `${SEND}.View`),
			into(COLLABORATE, SEND, SEND_SECTION, `${SEND}.Selected`),
		);
		expect(plan).toEqual({ how: "move" });
		expect(
			store().moveControl(
				src(COLLABORATE, `${SEND}.View`),
				into(COLLABORATE, SEND, SEND_SECTION, `${SEND}.Selected`),
			),
		).toBe(`${SEND}.View`);
		const items = ctl(cur(), SEND)!.menu!.sections[0].controls;
		expect([...items].sort((a, b) => a.sequence - b.sequence).map((b) => b.id)).toEqual([
			`${SEND}.View`,
			`${SEND}.Selected`,
		]);
		const { doc, plan: published } = publish();
		expect(published.unsupported).toEqual([]);
		const ids = Array.from(
			actionAt(doc, SEND)?.querySelectorAll("Menu Controls > *") ?? [],
			(c) => c.getAttribute("Id"),
		);
		expect(ids).toEqual([`${SEND}.View`, `${SEND}.Selected`]);
		expect(hides(doc)).toEqual([]);
	});
});

describe("#350 anything else that isn't yours moves as your copy", () => {
	it("an item into another menu: your copy there, the original hidden, one undo step", () => {
		const before = store().past.length;
		const moved = store().moveControl(
			src(COLLABORATE, `${COPY}.View`),
			into(COLLABORATE, SEND, SEND_SECTION),
		);
		expect(moved).toMatch(/\.Mscrm\.HomepageGrid\.contact\.Copy\.View$/);
		expect(itemsOf(SEND)).toContain(moved);
		expect(ctl(cur(), `${COPY}.View`)!.hidden).toBe(true);
		const { doc, plan } = publish();
		expect(plan.unsupported).toEqual([]);
		expect(actionAt(doc, `${SEND}.Controls._children`)).toBeDefined();
		expect(hides(doc)).toEqual([`${COPY}.View`]);
		// Neither menu is rewritten whole.
		expect(actionAt(doc, SEND)).toBeUndefined();
		expect(actionAt(doc, COPY)).toBeUndefined();
		expect(store().past.length).toBe(before + 1);
		store().undo();
		expect(itemsOf(SEND)).not.toContain(moved);
		expect(ctl(cur(), `${COPY}.View`)!.hidden).toBe(false);
	});

	it("a bar button into a menu, and a menu item out to the bar", () => {
		const bar = ctl(cur(), "Mscrm.HomepageGrid.contact.AddListMember")
			? "Mscrm.HomepageGrid.contact.AddListMember"
			: all(cur()).find(
					(b) =>
						b.kind === "button" &&
						!menuItemsOf(ctl(cur(), SEND)!).includes(b) &&
						cur()
							.tabs[0].groups.find((g) => g.id === COLLABORATE)
							?.buttons.includes(b),
				)!.id;
		const into1 = store().moveControl(
			src(COLLABORATE, bar),
			into(COLLABORATE, SEND, SEND_SECTION),
		);
		expect(into1).toBeTruthy();
		expect(itemsOf(SEND)).toContain(into1);
		expect(ctl(cur(), bar)!.hidden).toBe(true);

		const out = store().moveControl(src(COLLABORATE, `${COPY}.Selected`), {
			location: "HomepageGrid",
			tabId: TAB,
			groupId: COLLABORATE,
			beforeId: COPY,
		});
		expect(out).toBeTruthy();
		const group = cur().tabs[0].groups.find((g) => g.id === COLLABORATE)!;
		expect(group.buttons.map((b) => b.id)).toContain(out);
		expect(ctl(cur(), `${COPY}.Selected`)!.hidden).toBe(true);
		const { doc, plan } = publish();
		expect(plan.unsupported).toEqual([]);
		expect(hides(doc).sort()).toEqual([bar, `${COPY}.Selected`].sort());
		expect(actionAt(doc, `${COLLABORATE}.Controls._children`)).toBeDefined();
	});
});

describe("#350 yours moves itself", () => {
	it("a new item moves between menus as itself, and publishes where it went", () => {
		store().addMenuItem({
			location: "HomepageGrid",
			tabId: TAB,
			groupId: COLLABORATE,
			parentId: SEND,
			sectionId: SEND_SECTION,
			item: { id: "cbs.MyItem", label: "Mine", commandId: "cbs.MyItem.Command" },
		});
		expect(
			store().moveControl(
				src(COLLABORATE, "cbs.MyItem"),
				into(COLLABORATE, COPY, COPY_SECTION, `${COPY}.View`),
			),
		).toBe("cbs.MyItem");
		expect(itemsOf(COPY)).toEqual([`${COPY}.Selected`, "cbs.MyItem", `${COPY}.View`]);
		expect(itemsOf(SEND)).not.toContain("cbs.MyItem");
		const { doc, plan } = publish();
		expect(plan.unsupported).toEqual([]);
		const action = actionAt(doc, `${COPY}.Controls._children`)!;
		const seq = Number(action.getAttribute("Sequence"));
		expect(seq).toBeGreaterThan(10);
		expect(seq).toBeLessThan(20);
		expect(hides(doc)).toEqual([]);
	});

	it("a published item of yours moves as itself: its CustomAction is moved", () => {
		load((def) => {
			const mine = ctl(def, `${DETECT}.All`)!;
			mine.origin = "unmanaged";
			mine.oob = false;
			mine.custom = true;
		});
		expect(
			controlMovePlan(
				store(),
				src(MANAGEMENT, `${DETECT}.All`),
				into(COLLABORATE, COPY, COPY_SECTION),
			),
		).toEqual({ how: "move" });
		store().moveControl(
			src(MANAGEMENT, `${DETECT}.All`),
			into(COLLABORATE, COPY, COPY_SECTION),
		);
		expect(itemsOf(COPY)).toContain(`${DETECT}.All`);
		const { plan } = publish();
		expect(plan.unsupported).toEqual([]);
		expect(plan.movedButtons).toEqual([
			expect.objectContaining({
				id: `${DETECT}.All`,
				controlsId: `${COPY}.Controls`,
			}),
		]);
	});
});

describe("#350 what doesn't move, and why", () => {
	const blockedWhy = (s: ReturnType<typeof src>, d: Parameters<typeof controlMovePlan>[2]) => {
		const plan = controlMovePlan(store(), s, d);
		return "blocked" in plan ? plan.blocked : plan.how;
	};
	it("a split button or Microsoft's flyout into a menu; a menu into itself; a hidden one", () => {
		expect(blockedWhy(src(COLLABORATE, COPY), into(COLLABORATE, SEND, SEND_SECTION))).toMatch(
			/only buttons and flyouts/,
		);
		expect(blockedWhy(src(MANAGEMENT, DETECT), into(COLLABORATE, SEND, SEND_SECTION))).toMatch(
			/has a menu/,
		);
		store().setButtonProp("HomepageGrid", TAB, COLLABORATE, `${COPY}.View`, { hidden: true });
		expect(
			blockedWhy(src(COLLABORATE, `${COPY}.View`), into(COLLABORATE, SEND, SEND_SECTION)),
		).toMatch(/hidden/);
		// Your own flyout into its own menu.
		store().addMenuItem({
			location: "HomepageGrid",
			tabId: TAB,
			groupId: COLLABORATE,
			parentId: SEND,
			sectionId: SEND_SECTION,
			item: { id: "cbs.Fly", label: "Fly", commandId: "cbs.Fly.Command", kind: "flyout" },
		});
		const fly = ctl(cur(), "cbs.Fly") as RibbonButton;
		if (fly.menu)
			expect(
				blockedWhy(
					src(COLLABORATE, "cbs.Fly"),
					into(COLLABORATE, "cbs.Fly", fly.menu.sections[0].id),
				),
			).toMatch(/inside itself/);
	});

	it("a dynamic menu takes no items; the store refuses what the plan blocks", () => {
		load((def) => {
			ctl(def, SEND)!.source!.attributes["PopulateDynamically"] = "true";
		});
		expect(
			blockedWhy(src(COLLABORATE, `${COPY}.View`), into(COLLABORATE, SEND, SEND_SECTION)),
		).toMatch(/filled when it opens/);
		const snapshot = JSON.stringify(cur());
		expect(
			store().moveControl(
				src(COLLABORATE, `${COPY}.View`),
				into(COLLABORATE, SEND, SEND_SECTION),
			),
		).toBeNull();
		expect(JSON.stringify(cur())).toBe(snapshot);
	});
});

describe("#350 review", () => {
	it("a drop where it already is changes nothing: no history, no override", () => {
		const before = store().past.length;
		const [first, second] = itemsOf(SEND);
		// Before itself, and before the one after it.
		for (const beforeId of [first, second]) {
			expect(
				controlMoveInPlace(
					store(),
					src(COLLABORATE, first),
					into(COLLABORATE, SEND, SEND_SECTION, beforeId),
				),
			).toBe(true);
			expect(
				store().moveControl(
					src(COLLABORATE, first),
					into(COLLABORATE, SEND, SEND_SECTION, beforeId),
				),
			).toBeNull();
		}
		expect(store().past.length).toBe(before);
		expect(actionAt(publish().doc, SEND)).toBeUndefined();
	});

	it("your item doesn't leave a menu your layer overrides; it moves within it", () => {
		load((def) => {
			ctl(def, SEND)!.overridden = true;
			const mine = ctl(def, `${SEND}.View`)!;
			mine.origin = "unmanaged";
			mine.oob = false;
			mine.custom = true;
		});
		const out = controlMovePlan(
			store(),
			src(COLLABORATE, `${SEND}.View`),
			into(COLLABORATE, COPY, COPY_SECTION),
		);
		expect("blocked" in out && out.blocked).toMatch(/your layer overrides/);
		expect(
			controlMovePlan(
				store(),
				src(COLLABORATE, `${SEND}.View`),
				into(COLLABORATE, SEND, SEND_SECTION, `${SEND}.Selected`),
			),
		).toEqual({ how: "move" });
	});

	it("an item with an override made this session isn't offered as a copy", () => {
		// What Create override leaves: the current control is yours to edit, the loaded one isn't.
		store().setButtonProp("HomepageGrid", TAB, COLLABORATE, `${COPY}.View`, {
			origin: "unmanaged",
		});
		const plan = controlMovePlan(
			store(),
			src(COLLABORATE, `${COPY}.View`),
			into(COLLABORATE, SEND, SEND_SECTION),
		);
		expect("blocked" in plan && plan.blocked).toMatch(/override made this session/);
	});
});

describe("#350 review — publish wording", () => {
	it("an unhide is on the location its id names, not where a copy of the id was found", () => {
		const sub: RibbonDefinition = {
			location: "SubGrid",
			entityLogicalName: "contact",
			tabs: [
				{
					id: "Mscrm.SubGrid.contact.MainTab",
					label: "Main",
					sequence: 10,
					tabDisplayRules: [],
					groups: [
						{
							id: "Mscrm.SubGrid.contact.MainTab.G",
							label: "G",
							sequence: 10,
							template: "t",
							buttons: [
								{
									...(ctl(cur(), `${SEND}.View`) as RibbonButton),
									id: "Mscrm.HomepageGrid.contact.Hidden",
								},
							],
						},
					],
				},
			],
		};
		const rows = summarizePublish({
			locations: [
				{ current: cur(), baseline: base() },
				{ current: sub, baseline: sub },
			],
			plan: {
				...planScope({
					locations: [{ current: cur(), baseline: base() }],
					commands: [],
					baselineCommands: [],
					enableRules: [],
					baselineEnableRules: [],
					displayRules: [],
					baselineDisplayRules: [],
				}),
				unhiddenButtonIds: ["Mscrm.HomepageGrid.contact.Hidden"],
			},
			baselineCommands: [],
			baselineEnableRuleIds: [],
			baselineDisplayRuleIds: [],
			buttonName: (b) => b.label,
			titleOf: (l) => l,
		});
		expect(rows.find((r) => r.kind === "show")?.detail).toBe("again on the main grid");
	});
});
