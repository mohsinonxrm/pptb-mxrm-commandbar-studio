/**
 * #323: hide a tab or group that isn't yours, as Microsoft documents for any ribbon element: a
 * HideCustomAction at its id. Showing it again (after a publish) removes the hide.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { GroupContextMenu } from "@/components/shared/GroupContextMenu";
import { parseRibbonDiffParts, type RibbonDiffParts } from "@/services/ribbonDiffMerge";
import { layerSnapshotFromParts } from "@/services/dataverse/ribbonLayerService";
import { summarizePublish } from "@/services/publishSummary";
import { barOrder, classicOffBar, inHiddenContainer } from "@/services/uciPreview/bar";
import { useRibbonStore, hasPendingChanges } from "@/store/ribbonStore";
import { planForScope } from "@/hooks/usePublishPlan";
import type { RibbonButton, RibbonDefinition, RibbonLocation, RibbonTab } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let layer: RibbonDiffParts;
vi.mock("@/services/dataverse/ribbonLayerService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonLayerService")>()),
	fetchUnmanagedRibbonParts: vi.fn(async () => layer),
}));

const T = "account";
const MAIN = `Mscrm.HomepageGrid.${T}.MainTab`;
const COLLAB = `${MAIN}.Collaborate`;
const WORKFLOW = `${MAIN}.Workflow`;
const EMPTY_LAYER = `<RibbonDiffXml><CustomActions/><Templates><RibbonTemplates Id="Mscrm.Templates"/></Templates><CommandDefinitions/><RuleDefinitions><TabDisplayRules/><DisplayRules/><EnableRules/></RuleDefinitions><LocLabels/></RibbonDiffXml>`;

const button = (id: string, sequence: number): RibbonButton =>
	({
		id,
		label: id.split(".").pop(),
		kind: "button",
		sequence,
		templateAlias: "o1",
		commandId: `Mscrm.${id.split(".").pop()}`,
		hidden: false,
		oob: true,
		custom: false,
		managed: false,
		origin: "oob",
	}) as RibbonButton;
const mainTab = (): RibbonTab => ({
	id: MAIN,
	label: "Account",
	sequence: 10,
	tabDisplayRules: [],
	groups: [
		{
			id: COLLAB,
			label: "Collaborate",
			sequence: 10,
			template: "Mscrm.Templates.Flexible2",
			buttons: [button(`${COLLAB}.Assign`, 10), button(`${COLLAB}.Share`, 20)],
		},
		{
			id: WORKFLOW,
			label: "Workflow",
			sequence: 20,
			template: "Mscrm.Templates.Flexible2",
			buttons: [button(`${WORKFLOW}.RunWorkflow`, 10)],
		},
	],
});
const def = (location: RibbonLocation, tabs: RibbonTab[] = []): RibbonDefinition => ({
	location,
	entityLogicalName: location === "Application" ? "" : T,
	tabs,
});

function loadStore() {
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: def("HomepageGrid", [mainTab()]),
			SubGrid: def("SubGrid"),
			Form: def("Form"),
			Application: def("Application"),
		},
		commands: [],
		displayRules: [],
		enableRules: [],
		locLabels: [],
		layers: {
			entity: layerSnapshotFromParts(parseRibbonDiffParts(EMPTY_LAYER)),
			application: null,
		},
	} as never);
}

const s = () => useRibbonStore.getState();
const plan = () => planForScope(s(), ["HomepageGrid", "SubGrid", "Form"], "entity");
const groupNow = (id: string) => s().ribbons.HomepageGrid.tabs[0].groups.find((g) => g.id === id)!;

async function build() {
	const { buildMergedRibbonDiffXml } = await import("@/services/dataverse/publishService");
	return buildMergedRibbonDiffXml({
		entity: { logicalName: T, schemaName: T },
		locations: (["HomepageGrid", "SubGrid", "Form"] as const).map((l) => ({
			current: s().ribbons[l],
			baseline: s().baseline[l],
		})),
		commands: s().commands,
		enableRules: s().enableRules,
		displayRules: s().displayRules,
		locLabels: s().locLabels,
		plan: plan(),
		languageCode: 1033,
	});
}

beforeEach(() => {
	layer = parseRibbonDiffParts(EMPTY_LAYER);
	loadStore();
});

describe("#323 — hiding a tab or group", () => {
	it("hides a loaded group with a HideCustomAction at its id, one undo step", async () => {
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		expect(groupNow(COLLAB).hidden).toBe(true);
		expect(s().past.at(-1)).toMatchObject({ op: "hid", target: COLLAB });
		expect(hasPendingChanges(s())).toBe(true);
		const p = plan();
		expect(p.hiddenContainerIds).toEqual([COLLAB]);
		expect(p.hasChanges).toBe(true);
		expect(p.unsupported).toEqual([]);

		const { xml } = await build();
		expect(xml).toMatch(
			new RegExp(
				`<HideCustomAction HideActionId="${COLLAB}\\.HideAction"\\s+Location="${COLLAB}"`,
			),
		);
		// Its buttons aren't hidden one by one: the group's hide covers them.
		expect(xml).not.toContain(`Location="${COLLAB}.Assign"`);

		s().undo();
		expect(groupNow(COLLAB).hidden).toBeUndefined();
		expect(plan().hasChanges).toBe(false);
	});

	it("hides a loaded tab the same way", async () => {
		s().setContainerHidden("HomepageGrid", MAIN, null, true);
		expect(plan().hiddenContainerIds).toEqual([MAIN]);
		expect((await build()).xml).toContain(`Location="${MAIN}"`);
	});

	it("doesn't hide a new group: it's deleted instead", () => {
		const newGroup = (hidden?: boolean) =>
			useRibbonStore.setState((st) => {
				const ribbons = structuredClone(st.ribbons);
				const groups = ribbons.HomepageGrid.tabs[0].groups.filter(
					(g) => g.id !== "new.Other",
				);
				groups.push({
					id: "new.Other",
					label: "Other",
					sequence: 30,
					template: "Mscrm.Templates.Flexible2",
					buttons: [],
					...(hidden ? { hidden } : {}),
				});
				ribbons.HomepageGrid.tabs[0].groups = groups;
				return { ribbons };
			});
		// The store doesn't hide a group that isn't loaded…
		newGroup();
		s().setContainerHidden("HomepageGrid", MAIN, "new.Other", true);
		expect(groupNow("new.Other").hidden).toBeUndefined();
		// …and a hidden new group from elsewhere (a draft, say) is reported.
		newGroup(true);
		expect(plan().unsupported.join("\n")).toContain(
			'Hiding new group "Other" (new.Other) — it isn\'t published yet; delete it instead',
		);
	});

	it("showing a group hidden by an earlier publish removes the layer's hide", async () => {
		layer = parseRibbonDiffParts(
			EMPTY_LAYER.replace(
				"<CustomActions/>",
				`<CustomActions><HideCustomAction HideActionId="${COLLAB}.HideAction" Location="${COLLAB}"/></CustomActions>`,
			),
		);
		// As after publishing the hide: hidden in the workspace and the baseline.
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		s().markPublished();
		expect(s().baseline.HomepageGrid.tabs[0].groups[0].hidden).toBe(true);
		expect(plan().hasChanges).toBe(false);

		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, false);
		const p = plan();
		expect(p.unhiddenContainerIds).toEqual([COLLAB]);
		expect(p.hasChanges).toBe(true);
		const { parts } = await build();
		expect([...parts.customActions.values()].join()).not.toContain("HideCustomAction");
	});

	it("the publish summary lists the hidden group and the shown tab", () => {
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		const p = { ...plan(), unhiddenContainerIds: [MAIN] };
		const rows = summarizePublish({
			locations: [{ current: s().ribbons.HomepageGrid, baseline: s().baseline.HomepageGrid }],
			plan: p,
			baselineCommands: [],
			baselineEnableRuleIds: [],
			baselineDisplayRuleIds: [],
			buttonName: (b) => b.label,
			titleOf: (l) => l,
		});
		expect(rows).toEqual([
			{ kind: "hide", action: "Hide group", name: "Collaborate", detail: "on the main grid" },
			{ kind: "show", action: "Show tab", name: "Account", detail: "again on the main grid" },
		]);
	});
});

describe("#323 — Simulate", () => {
	it("leaves a hidden group's and a hidden tab's controls off the bar, and says why", () => {
		const tab = mainTab();
		tab.groups[0].hidden = true;
		const ids = barOrder({ tabs: [tab] }).map((e) => e.id);
		expect(ids).toEqual([`${WORKFLOW}.RunWorkflow`]);
		expect(inHiddenContainer([tab], MAIN, `${COLLAB}.Assign`)).toBe(true);
		expect(inHiddenContainer([tab], MAIN, `${WORKFLOW}.RunWorkflow`)).toBe(false);
		expect(classicOffBar(tab.groups[0].buttons[0], MAIN, [], true)).toBe("hiddenContainer");

		const hiddenTab = { ...mainTab(), hidden: true };
		expect(barOrder({ tabs: [hiddenTab] })).toEqual([]);
		expect(inHiddenContainer([hiddenTab], MAIN, `${WORKFLOW}.RunWorkflow`)).toBe(true);
	});
});

describe("#323 review", () => {
	it("Simulate puts a modern command naming a hidden group's slot last, as after a reload", () => {
		const tab = mainTab();
		tab.groups[0].hidden = true;
		const modern = { id: "m1", sequence: 10.0101, hidden: false, disabled: false } as never;
		const ids = barOrder({ tabs: [tab], modern: [modern] }).map((e) => e.id);
		expect(ids).toEqual([`${WORKFLOW}.RunWorkflow`, "modern:m1"]);
	});

	it("an un-hide from the hidden list shows the container on the canvas again once published", () => {
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		s().markPublished();
		s().setLayerHideUnhidden("entity", COLLAB, true);
		s().markPublished();
		expect(groupNow(COLLAB).hidden).toBeUndefined();
		expect(s().baseline.HomepageGrid.tabs[0].groups[0].hidden).toBeUndefined();
	});

	it("doesn't hide the global command bar or its groups", () => {
		useRibbonStore.setState((st) => {
			const tab = { ...mainTab(), id: "Mscrm.GlobalTab" };
			tab.groups = tab.groups.map((g) => ({
				...g,
				id: g.id.replace(MAIN, "Mscrm.GlobalTab"),
			}));
			return {
				ribbons: { ...st.ribbons, Application: def("Application", [tab]) },
				baseline: {
					...st.baseline,
					Application: def("Application", [structuredClone(tab)]),
				},
			};
		});
		s().setContainerHidden(
			"Application",
			"Mscrm.GlobalTab",
			"Mscrm.GlobalTab.Collaborate",
			true,
		);
		s().setContainerHidden("Application", "Mscrm.GlobalTab", null, true);
		const tab = s().ribbons.Application.tabs[0];
		expect(tab.hidden).toBeUndefined();
		expect(tab.groups[0].hidden).toBeUndefined();
	});

	it("warns that a button added to a hidden group won't show", () => {
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		useRibbonStore.setState((st) => {
			const ribbons = structuredClone(st.ribbons);
			ribbons.HomepageGrid.tabs[0].groups[0].buttons.push({
				...button("new.Added", 30),
				origin: "unmanaged",
			});
			return { ribbons };
		});
		expect(plan().warnings.join("\n")).toContain(
			`"Added" (new.Added) is in hidden group ${COLLAB}, so it won't show`,
		);
	});

	it("a duplicated group isn't hidden", () => {
		s().setContainerHidden("HomepageGrid", MAIN, COLLAB, true);
		s().duplicateGroup("HomepageGrid", MAIN, COLLAB);
		const groups = s().ribbons.HomepageGrid.tabs[0].groups;
		expect(groups.length).toBe(3);
		expect(groups.filter((g) => g.hidden).map((g) => g.id)).toEqual([COLLAB]);
	});
});

describe("#323 — the group menu", () => {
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
		document.body.innerHTML = "";
	});
	const open = (groupId: string) =>
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<GroupContextMenu
						location="HomepageGrid"
						tab={s().ribbons.HomepageGrid.tabs[0]}
						target={{ group: groupNow(groupId), anchor: document.body }}
						onClose={() => {}}
					/>
				</FluentProvider>,
			),
		);
	const item = (name: string) =>
		[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
			(m) => m.textContent?.trim() === name,
		);

	it("offers Hide group, then Show group", () => {
		open(COLLAB);
		act(() => item("Hide group")!.click());
		expect(groupNow(COLLAB).hidden).toBe(true);
		open(COLLAB);
		expect(item("Show group")).toBeDefined();
		act(() => item("Show group")!.click());
		expect(groupNow(COLLAB).hidden).toBeUndefined();
	});
});
