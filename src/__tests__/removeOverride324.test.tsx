/**
 * #324: "Remove override" for a control your layer overrides (a CustomAction at the control's own
 * id, #112). Publishing removes that CustomAction, menu included, so the original control shows
 * again; the control stays as loaded and read-only until the entity is reloaded.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { ButtonNotices } from "@/components/properties-pane/ButtonNotices";
import {
	mergeScopeChanges,
	emptyRibbonDiffParts,
	parseRibbonDiffParts,
	type RibbonDiffParts,
} from "@/services/ribbonDiffMerge";
import { layerSnapshotFromParts } from "@/services/dataverse/ribbonLayerService";
import { summarizePublish } from "@/services/publishSummary";
import {
	useRibbonStore,
	hasPendingChanges,
	isOverrideLocked,
	restoredChange,
	workspaceOf,
} from "@/store/ribbonStore";
import { planForScope } from "@/hooks/usePublishPlan";
import { baselineFingerprint, draftWorkspace, readDraft, writeDraft } from "@/services/ribbonDraft";
import type { RibbonButton, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

let layer: RibbonDiffParts;
vi.mock("@/services/dataverse/ribbonLayerService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonLayerService")>()),
	fetchUnmanagedRibbonParts: vi.fn(async () => layer),
}));

const T = "account";
const MAIN = `Mscrm.HomepageGrid.${T}.MainTab`;
const GROUP = `${MAIN}.Collaborate`;
const SEND = `Mscrm.HomepageGrid.${T}.Send`;
const DETECT = `Mscrm.HomepageGrid.${T}.Detect`;

// Your layer: an override of Microsoft's Email a Link split button (its own label, command and
// a menu item of yours), and a button of your own.
const LAYER_XML = `<RibbonDiffXml>
  <CustomActions>
    <CustomAction Id="new.Send.Override" Location="${SEND}" Sequence="10">
      <CommandUIDefinition>
        <SplitButton Id="${SEND}" Command="new.Send.Command" LabelText="$LocLabels:new.Send.Label" Sequence="10" TemplateAlias="o1">
          <Menu Id="${SEND}.Menu"><MenuSection Id="${SEND}.MenuSection" Sequence="10"><Controls Id="${SEND}.Controls">
            <Button Id="new.Send.Item" Command="new.Send.Command" LabelText="$LocLabels:new.Send.Item.Label" Sequence="10" TemplateAlias="o1"/>
          </Controls></MenuSection></Menu>
        </SplitButton>
      </CommandUIDefinition>
    </CustomAction>
    <CustomAction Id="new.Mine.CustomAction" Location="${GROUP}.Controls._children" Sequence="900">
      <CommandUIDefinition><Button Id="new.Mine" Command="new.Mine.Command" LabelText="$LocLabels:new.Mine.Label" Sequence="900" TemplateAlias="o1"/></CommandUIDefinition>
    </CustomAction>
  </CustomActions>
  <Templates><RibbonTemplates Id="Mscrm.Templates"/></Templates>
  <CommandDefinitions>
    <CommandDefinition Id="new.Send.Command"><EnableRules/><DisplayRules/><Actions><JavaScriptFunction FunctionName="New.send" Library="$webresource:new_/send.js"/></Actions></CommandDefinition>
    <CommandDefinition Id="new.Mine.Command"><EnableRules/><DisplayRules/><Actions><JavaScriptFunction FunctionName="New.mine" Library="$webresource:new_/mine.js"/></Actions></CommandDefinition>
  </CommandDefinitions>
  <RuleDefinitions><TabDisplayRules/><DisplayRules/><EnableRules/></RuleDefinitions>
  <LocLabels>
    <LocLabel Id="new.Send.Label"><Titles><Title languagecode="1033" description="Send it"/></Titles></LocLabel>
    <LocLabel Id="new.Send.Item.Label"><Titles><Title languagecode="1033" description="Send to ERP"/></Titles></LocLabel>
    <LocLabel Id="new.Mine.Label"><Titles><Title languagecode="1033" description="Mine"/></Titles></LocLabel>
  </LocLabels>
</RibbonDiffXml>`;
const layerParts = () => parseRibbonDiffParts(LAYER_XML);

const control = (over: Partial<RibbonButton>): RibbonButton =>
	({
		id: SEND,
		label: "Send it",
		kind: "splitButton",
		sequence: 10,
		templateAlias: "o1",
		commandId: "new.Send.Command",
		hidden: false,
		oob: true,
		custom: false,
		managed: false,
		origin: "oob",
		overridden: true,
		menu: {
			id: `${SEND}.Menu`,
			sections: [
				{
					id: `${SEND}.MenuSection`,
					sequence: 10,
					controlsId: `${SEND}.Controls`,
					controls: [
						{
							id: "new.Send.Item",
							label: "Send to ERP",
							kind: "button",
							sequence: 10,
							templateAlias: "o1",
							commandId: "new.Send.Command",
							hidden: false,
							oob: false,
							custom: true,
							managed: false,
							origin: "oob",
						} as RibbonButton,
					],
				},
			],
		},
		...over,
	}) as RibbonButton;
const detect = control({
	id: DETECT,
	label: "Detect",
	kind: "button",
	commandId: "Mscrm.DetectDuplicates",
	overridden: false,
	menu: undefined,
});
const mine = control({
	id: "new.Mine",
	label: "Mine",
	kind: "button",
	commandId: "new.Mine.Command",
	origin: "unmanaged",
	oob: false,
	custom: true,
	overridden: false,
	menu: undefined,
});
const def = (location: RibbonLocation, buttons: RibbonButton[] = []): RibbonDefinition => ({
	location,
	entityLogicalName: location === "Application" ? "" : T,
	tabs: buttons.length
		? [
				{
					id: location === "Application" ? "Mscrm.GlobalTab" : MAIN,
					label: "Main",
					sequence: 10,
					tabDisplayRules: [],
					groups: [
						{
							id: location === "Application" ? "Mscrm.GlobalTab.Collaborate" : GROUP,
							label: "Collaborate",
							sequence: 10,
							template: "Mscrm.Templates.Flexible2",
							buttons,
						},
					],
				},
			]
		: [],
});

function loadStore(opts: { send?: Partial<RibbonButton>; application?: RibbonButton[] } = {}) {
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: def("HomepageGrid", [control(opts.send ?? {}), detect, mine]),
			SubGrid: def("SubGrid"),
			Form: def("Form"),
			Application: def("Application", opts.application ?? []),
		},
		commands: [
			{ id: "new.Send.Command", enableRules: [], displayRules: [], actions: [] },
			{ id: "new.Mine.Command", enableRules: [], displayRules: [], actions: [] },
			{ id: "Mscrm.DetectDuplicates", enableRules: [], displayRules: [], actions: [] },
		],
		displayRules: [],
		enableRules: [],
		locLabels: [],
		layers: { entity: layerSnapshotFromParts(layerParts()), application: null },
	} as never);
}

const s = () => useRibbonStore.getState();
const sendNow = () =>
	s().ribbons.HomepageGrid.tabs[0].groups[0].buttons.find((b) => b.id === SEND)!;
const plan = (scope: "entity" | "application" = "entity") =>
	planForScope(
		s(),
		scope === "entity" ? ["HomepageGrid", "SubGrid", "Form"] : ["Application"],
		scope,
	);

beforeEach(() => {
	layer = layerParts();
	localStorage.clear();
});

describe("#324 — the layer and the merge", () => {
	it("the layer snapshot lists the controls the layer overrides", () => {
		expect(layerSnapshotFromParts(layerParts()).overriddenIds).toEqual([SEND]);
	});

	it("removes the override, menu included, and the labels only it used; your own button stays", () => {
		const merged = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			removedOverrideIds: [SEND],
		});
		expect([...merged.customActions.keys()]).toEqual(["ca:new.Mine.CustomAction"]);
		expect([...merged.locLabels.keys()]).toEqual(["new.Mine.Label"]);
		expect(merged.commandDefinitions.has("new.Mine.Command")).toBe(true);
	});

	it("leaves a _children CustomAction of your own alone even if its id were listed", () => {
		const merged = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			removedOverrideIds: ["new.Mine"],
		});
		expect(merged.customActions.has("ca:new.Mine.CustomAction")).toBe(true);
	});
});

describe("#324 — store, plan and publish", () => {
	it("is offered only for a loaded override of a control that isn't yours", () => {
		loadStore();
		expect(s().removeOverride("HomepageGrid", DETECT)).toBe(false);
		expect(s().removeOverride("HomepageGrid", "new.Mine")).toBe(false);
		// Published this session: its origin before the override isn't known until a reload.
		loadStore({ send: { origin: "unmanaged" } });
		expect(s().removeOverride("HomepageGrid", SEND)).toBe(false);
		expect(s().removedOverrideIds.entity).toEqual([]);
	});

	it("puts the control back as loaded, plans the removal and is one undo step", () => {
		loadStore();
		s().customizeOobButton("HomepageGrid", MAIN, GROUP, SEND);
		s().setButtonProp("HomepageGrid", MAIN, GROUP, SEND, { label: "Changed" });
		expect(s().removeOverride("HomepageGrid", SEND)).toBe(true);
		expect(sendNow()).toEqual(s().baseline.HomepageGrid.tabs[0].groups[0].buttons[0]);
		expect(s().removedOverrideIds.entity).toEqual([SEND]);
		expect(isOverrideLocked(s(), SEND)).toBe(true);
		expect(hasPendingChanges(s())).toBe(true);
		const p = plan();
		expect(p.removedOverrideIds).toEqual([SEND]);
		expect(p.hasChanges).toBe(true);
		expect(p.unsupported).toEqual([]);
		expect(s().past.at(-1)).toMatchObject({ op: "removed override", target: SEND });

		s().undo();
		expect(s().removedOverrideIds.entity).toEqual([]);
		expect(sendNow().label).toBe("Changed");
		s().redo();
		expect(s().removedOverrideIds.entity).toEqual([SEND]);

		s().keepOverride("entity", SEND);
		expect(s().removedOverrideIds.entity).toEqual([]);
		expect(plan().hasChanges).toBe(false);
		expect(hasPendingChanges(s())).toBe(false);
	});

	it("can't be overridden or changed again while its removal is pending", () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		s().customizeOobButton("HomepageGrid", MAIN, GROUP, SEND);
		expect(sendNow().origin).toBe("oob");
		// A change from elsewhere (hiding it) is reported instead of writing a new override.
		s().setButtonProp("HomepageGrid", MAIN, GROUP, SEND, { hidden: true });
		expect(plan().unsupported.join("\n")).toContain(
			`Changes to "Send it" (${SEND}) — its override is removed on publish`,
		);
	});

	it("a published removal waits for a reload, and undo doesn't bring it back as pending", () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		const published = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			removedOverrideIds: [SEND],
		});
		s().markPublished(undefined, { entity: published });
		expect(s().removedOverrideIds.entity).toEqual([]);
		expect(s().reloadRequiredOverrideIds).toEqual([SEND]);
		expect(sendNow().overridden).toBe(false);
		expect(s().layers.entity?.overriddenIds).toEqual([]);
		expect(hasPendingChanges(s())).toBe(false);
		expect(s().removeOverride("HomepageGrid", SEND)).toBe(false);
		s().undo();
		expect(s().removedOverrideIds.entity).toEqual([]);
		// An edit now is refused: it would write a new override over the original.
		s().setButtonProp("HomepageGrid", MAIN, GROUP, SEND, { hidden: true });
		expect(plan().unsupported.join("\n")).toContain("reload the entity before changing it");
		loadStore();
		expect(s().reloadRequiredOverrideIds).toEqual([]);
	});

	it("publishing removes the override from the layer, and the summary says so", async () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		const p = plan();
		const { buildMergedRibbonDiffXml } = await import("@/services/dataverse/publishService");
		const result = await buildMergedRibbonDiffXml({
			entity: { logicalName: T, schemaName: T },
			locations: (["HomepageGrid", "SubGrid", "Form"] as const).map((l) => ({
				current: s().ribbons[l],
				baseline: s().baseline[l],
			})),
			commands: s().commands,
			enableRules: s().enableRules,
			displayRules: s().displayRules,
			locLabels: s().locLabels,
			plan: p,
			languageCode: 1033,
		});
		expect(result.parts.customActions.has("ca:new.Send.Override")).toBe(false);
		expect(result.parts.customActions.has("ca:new.Mine.CustomAction")).toBe(true);
		expect(result.xml).not.toContain(`Location="${SEND}"`);

		const rows = summarizePublish({
			locations: [{ current: s().ribbons.HomepageGrid, baseline: s().baseline.HomepageGrid }],
			plan: p,
			baselineCommands: s().baselineCommands,
			baselineEnableRuleIds: [],
			baselineDisplayRuleIds: [],
			buttonName: (b) => b.label,
			titleOf: (l) => l,
		});
		expect(rows).toEqual([
			{
				kind: "change",
				action: "Remove your override of",
				name: "Send it",
				detail: "(the original shows again)",
			},
		]);
	});

	it("an override on the application ribbon is removed from its layer", () => {
		loadStore({ application: [control({ id: "Mscrm.GlobalTab.Send" })] });
		useRibbonStore.setState({
			layers: {
				...s().layers,
				application: { ...s().layers.entity!, overriddenIds: ["Mscrm.GlobalTab.Send"] },
			},
		});
		expect(s().removeOverride("Application", "Mscrm.GlobalTab.Send")).toBe(true);
		expect(s().removedOverrideIds).toEqual({
			entity: [],
			application: ["Mscrm.GlobalTab.Send"],
		});
		expect(plan("application").removedOverrideIds).toEqual(["Mscrm.GlobalTab.Send"]);
		expect(plan("entity").removedOverrideIds).toEqual([]);
	});

	it("is saved with the draft, and older drafts still match", () => {
		loadStore();
		const fingerprint = baselineFingerprint({
			...s(),
			layers: {
				entity: { ...s().layers.entity!, overriddenIds: undefined },
				application: null,
			},
		});
		expect(fingerprint).toBe(baselineFingerprint(s()));
		s().removeOverride("HomepageGrid", SEND);
		const key = {
			orgUrl: "https://org.crm.dynamics.com",
			solutionId: "s1",
			entityLogicalName: T,
		};
		expect(writeDraft(key, s())).not.toBeNull();
		const saved = readDraft(key)!;
		loadStore();
		expect(draftWorkspace(saved, s()).removedOverrideIds).toEqual({
			entity: [SEND],
			application: [],
		});
	});
});

describe("#324 review", () => {
	it("puts a moved override back in its loaded place", () => {
		loadStore();
		// Moved in place to another group of the tab, as moveButton does for a flyout or split button.
		useRibbonStore.setState((st) => {
			const ribbons = structuredClone(st.ribbons);
			const tab = ribbons.HomepageGrid.tabs[0];
			const send = tab.groups[0].buttons.shift()!;
			tab.groups.push({
				id: `${MAIN}.Other`,
				label: "Other",
				sequence: 20,
				template: "Mscrm.Templates.Flexible2",
				buttons: [send],
			});
			return { ribbons };
		});
		expect(s().removeOverride("HomepageGrid", SEND)).toBe(true);
		const tab = s().ribbons.HomepageGrid.tabs[0];
		expect(tab.groups[0].buttons.map((b) => b.id)).toEqual([SEND, DETECT, "new.Mine"]);
		expect(tab.groups[1].buttons).toEqual([]);
		expect(plan().unsupported).toEqual([]);
	});

	it("no copy or move of the control while its removal is pending", () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		expect(s().customiseButton("HomepageGrid", MAIN, GROUP, SEND, "new")).toBeNull();
		expect(
			s().moveButton(
				{ location: "HomepageGrid", tabId: MAIN, groupId: GROUP, buttonId: SEND },
				{
					location: "HomepageGrid",
					tabId: MAIN,
					groupId: GROUP,
					beforeButtonId: "new.Mine",
				},
			),
		).toBeNull();
		expect(plan().unsupported).toEqual([]);
	});

	it("isn't offered for a menu item's override: its menu's override carries it too", () => {
		loadStore();
		useRibbonStore.setState((st) => {
			const baseline = structuredClone(st.baseline);
			baseline.HomepageGrid.tabs[0].groups[0].buttons[0].menu!.sections[0].controls[0].overridden = true;
			return { baseline };
		});
		expect(s().removeOverride("HomepageGrid", "new.Send.Item")).toBe(false);
	});

	it("leaves a hide of the same control in the layer", () => {
		const hidden = parseRibbonDiffParts(
			LAYER_XML.replace(
				"</CustomActions>",
				`<HideCustomAction HideActionId="new.Send.Hide" Location="${SEND}"/></CustomActions>`,
			),
		);
		const merged = mergeScopeChanges(hidden, emptyRibbonDiffParts(), {
			removedOverrideIds: [SEND],
		});
		expect([...merged.customActions.values()].join()).toContain("HideCustomAction");
		expect([...merged.customActions.values()].join()).not.toContain('Id="new.Send.Override"');
	});

	it("a restored draft drops the removal of an override the layer no longer has", () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		const saved = workspaceOf(s());
		loadStore();
		useRibbonStore.setState({
			layers: { ...s().layers, entity: { ...s().layers.entity!, overriddenIds: [] } },
		});
		expect(restoredChange(s(), saved).removedOverrideIds.entity).toEqual([]);
	});
});

describe("#324 — Properties", () => {
	let container: HTMLDivElement;
	let root: Root;
	const render = () =>
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<ButtonNotices
						button={sendNow()}
						location="HomepageGrid"
						tabId={MAIN}
						groupId={GROUP}
						overrides={[]}
					/>
				</FluentProvider>,
			),
		);
	const text = () => document.body.textContent ?? "";
	const buttonNamed = (name: string) =>
		[...document.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.textContent?.trim() === name,
		);
	/** One notice shows at a time: open the others. */
	const showAll = () => {
		const more = [...document.querySelectorAll("button")].find((b) =>
			/^\+\d+ more$/.test(b.textContent?.trim() ?? ""),
		);
		act(() => more?.click());
	};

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

	it("offers Remove override, then Keep override while it's pending", () => {
		loadStore();
		render();
		showAll();
		expect(text()).toContain("Your customizations override this control");
		// Its override is edited, not a second one created (1.0.0-beta.5).
		expect(buttonNamed("Create override")).toBeUndefined();
		expect(buttonNamed("Edit override")).toBeDefined();
		act(() => buttonNamed("Remove override")!.click());
		expect(s().removedOverrideIds.entity).toEqual([SEND]);
		render();
		showAll();
		expect(text()).toContain("Override removed on publish");
		expect(buttonNamed("Create override")).toBeUndefined();
		expect(buttonNamed("Customise button")).toBeUndefined();
		act(() => buttonNamed("Keep override")!.click());
		expect(s().removedOverrideIds.entity).toEqual([]);
	});

	it("asks before discarding your unpublished changes to the control", () => {
		loadStore();
		s().customizeOobButton("HomepageGrid", MAIN, GROUP, SEND);
		s().setButtonProp("HomepageGrid", MAIN, GROUP, SEND, { label: "Changed" });
		render();
		showAll();
		act(() => buttonNamed("Remove override")!.click());
		expect(text()).toContain("Discard unpublished changes?");
		expect(s().removedOverrideIds.entity).toEqual([]);
		const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")]
			.filter((b) => b.textContent?.trim() === "Remove override")
			.at(-1)!;
		act(() => confirm.click());
		expect(s().removedOverrideIds.entity).toEqual([SEND]);
		expect(sendNow().label).toBe("Send it");
	});

	it("says a published removal waits for a reload, and that one published this session does too", () => {
		loadStore();
		s().removeOverride("HomepageGrid", SEND);
		s().markPublished(undefined, {
			entity: mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
				removedOverrideIds: [SEND],
			}),
		});
		render();
		showAll();
		expect(text()).toContain("Override removed");
		expect(text()).toContain("reload the entity to see the original");
		expect(buttonNamed("Remove override")).toBeUndefined();

		loadStore({ send: { origin: "unmanaged" } });
		render();
		showAll();
		expect(text()).toContain("To remove it, reload the entity first.");
		expect(buttonNamed("Remove override")).toBeUndefined();
	});
});
