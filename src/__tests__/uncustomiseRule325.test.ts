/**
 * #325: "Uncustomise" for an enable or display rule your layer has a copy of, as for commands
 * (#31): the layer's EnableRule / DisplayRule is removed on publish so the original applies again,
 * per scope, read-only until the entity is reloaded, and in the publish summary.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { parseRibbonXml } from "@/services/xmlParser";
import {
	partsFromRibbonTables,
	ownControlIds,
	mergeScopeChanges,
	emptyRibbonDiffParts,
	canUncustomiseRule,
	type RibbonDiffParts,
} from "@/services/ribbonDiffMerge";
import { planScope, type PlanInput } from "@/services/publishPlan";
import { summarizePublish } from "@/services/publishSummary";
import { applyLayerOwnership } from "@/utils/ribbonProvenance";
import { layerSnapshotFromParts } from "@/services/dataverse/ribbonLayerService";
import { useRibbonStore, hasPendingChanges, type RuleKind } from "@/store/ribbonStore";
import { planForScope } from "@/hooks/usePublishPlan";
import { ruleProvenance, isRuleReadOnly } from "@/utils/ruleProvenance";
import { baselineFingerprint, draftWorkspace, readDraft, writeDraft } from "@/services/ribbonDraft";
import type { RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });

let layer: RibbonDiffParts;
vi.mock("@/services/dataverse/ribbonLayerService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonLayerService")>()),
	fetchUnmanagedRibbonParts: vi.fn(async () => layer),
}));

const T = "cbstest_ribbontest";
const MAIN = `Mscrm.HomepageGrid.${T}.MainTab`;
const MGMT = `${MAIN}.Management`;
const DELETE = "Mscrm.DeleteSelectedRecord";
/** A platform rule your layer has a copy of (customised earlier). */
const COUNT = "Mscrm.SelectionCountAtLeastOne";
/** A platform rule your layer doesn't have. */
const PERMISSION = "Mscrm.DeleteSelectedEntityPermission";
/** Another solution's rule your layer has a copy of; no command of your layer uses it. */
const ISV = "isv.Other.Display";
/** Your own rule: your own command uses it, nothing else defines it. */
const OWN = "cbs.Own.Rule";

const DELETE_XML = `<CommandDefinition Id="${DELETE}"><EnableRules><EnableRule Id="${COUNT}"/></EnableRules><DisplayRules><DisplayRule Id="${PERMISSION}"/></DisplayRules><Actions><JavaScriptFunction FunctionName="XrmCore.Commands.Delete.deleteSelectedRecord" Library="$webresource:Main_system_library.js"/></Actions></CommandDefinition>`;
const MINE_XML = `<CommandDefinition Id="cbs.Mine.Command"><EnableRules><EnableRule Id="${OWN}"/></EnableRules><DisplayRules/><Actions><JavaScriptFunction FunctionName="Cbs.mine" Library="$webresource:cbs_/mine.js"/></Actions></CommandDefinition>`;
const ISV_XML = `<CommandDefinition Id="isv.Cmd"><EnableRules/><DisplayRules><DisplayRule Id="${ISV}"/></DisplayRules><Actions><JavaScriptFunction FunctionName="Isv.run" Library="$webresource:isv_/run.js"/></Actions></CommandDefinition>`;

const COUNT_LAYER = `<EnableRule Id="${COUNT}"><SelectionCountRule AppliesTo="SelectedEntity" Minimum="2" /></EnableRule>`;
const ISV_LAYER = `<DisplayRule Id="${ISV}"><FormStateRule State="Existing" /></DisplayRule>`;
const OWN_LAYER = `<EnableRule Id="${OWN}"><CustomRule FunctionName="Cbs.enabled" Library="$webresource:cbs_/mine.js" /></EnableRule>`;

// The merged ribbon returns the layer's copies of the customised rules.
const MERGED = `<RibbonDefinitions><RibbonDefinition><UI><Ribbon><Tabs>
  <Tab Id="${MAIN}" Command="${MAIN}" Sequence="10">
    <Groups Id="${MAIN}.Groups">
      <Group Id="${MGMT}" Sequence="10" Template="Mscrm.Templates.Flexible2">
        <Controls Id="${MGMT}.Controls">
          <Button Id="Mscrm.HomepageGrid.${T}.Delete" Command="${DELETE}" Sequence="30" LabelText="$Resources:Ribbon.HomepageGrid.Delete" ModernImage="Remove" TemplateAlias="o1" />
          <Button Id="isv.Button" Command="isv.Cmd" Sequence="40" LabelText="Run" TemplateAlias="o1" />
          <Button Id="cbs.Mine" Command="cbs.Mine.Command" Sequence="900" LabelText="Mine" TemplateAlias="o1" />
        </Controls>
      </Group>
    </Groups>
  </Tab>
</Tabs></Ribbon></UI>
<CommandDefinitions>${DELETE_XML}${MINE_XML}${ISV_XML}</CommandDefinitions>
<RuleDefinitions>
  <TabDisplayRules/>
  <DisplayRules>
    <DisplayRule Id="${PERMISSION}"><EntityPrivilegeRule PrivilegeType="Delete" PrivilegeDepth="Basic" AppliesTo="SelectedEntity"/></DisplayRule>
    ${ISV_LAYER}
  </DisplayRules>
  <EnableRules>${COUNT_LAYER}${OWN_LAYER}</EnableRules>
</RuleDefinitions>
</RibbonDefinition></RibbonDefinitions>`;

const LAYER_ROWS = {
	diffs: [
		{
			difftype: 0,
			rdx: `<CustomAction Id="cbs.Mine.CustomAction" Location="${MGMT}.Controls._children" Sequence="900"><CommandUIDefinition><Button Id="cbs.Mine" Command="cbs.Mine.Command" Sequence="900" LabelText="Mine" TemplateAlias="o1" /></CommandUIDefinition></CustomAction>`,
		},
	],
	commands: [{ command: "cbs.Mine.Command", commanddefinition: MINE_XML }],
	rules: [
		{ ruleid: COUNT, ruletype: 1, ruledefinition: COUNT_LAYER },
		{ ruleid: OWN, ruletype: 1, ruledefinition: OWN_LAYER },
		{ ruleid: ISV, ruletype: 2, ruledefinition: ISV_LAYER },
	],
};

const layerParts = () => partsFromRibbonTables(LAYER_ROWS);

function load() {
	const parsed = parseRibbonXml(MERGED, "HomepageGrid", T);
	applyLayerOwnership(parsed.ribbon, ownControlIds(layerParts()));
	return parsed;
}
type Parsed = ReturnType<typeof load>;

const empty = (location: RibbonLocation): RibbonDefinition => ({
	location,
	entityLogicalName: T,
	tabs: [],
});

function plan(parsed: Parsed, extra: Partial<PlanInput> = {}) {
	const base = load();
	return planScope({
		locations: [{ current: parsed.ribbon, baseline: base.ribbon }],
		commands: parsed.commands,
		baselineCommands: base.commands,
		enableRules: parsed.enableRules,
		baselineEnableRules: base.enableRules,
		displayRules: parsed.displayRules,
		baselineDisplayRules: base.displayRules,
		layer: layerSnapshotFromParts(layerParts()),
		...extra,
	});
}

async function build(parsed: Parsed, extra: Partial<PlanInput> = {}) {
	const { buildMergedRibbonDiffXml } = await import("@/services/dataverse/publishService");
	const p = plan(parsed, extra);
	const result = await buildMergedRibbonDiffXml({
		entity: { logicalName: T, schemaName: T },
		locations: [{ current: parsed.ribbon, baseline: load().ribbon }],
		commands: parsed.commands,
		enableRules: parsed.enableRules,
		displayRules: parsed.displayRules,
		locLabels: parsed.locLabels,
		plan: p,
		languageCode: 1033,
	});
	return { ...result, plan: p };
}

/** Loads the fixture into the store, as fetchRibbonWorkspace would. */
function loadStore(
	layers: { entity?: RibbonDiffParts | null; application?: RibbonDiffParts | null } = {},
) {
	const parsed = load();
	const snap = (p: RibbonDiffParts | null | undefined) => (p ? layerSnapshotFromParts(p) : null);
	useRibbonStore.getState().loadWorkspace({
		ribbons: {
			HomepageGrid: parsed.ribbon,
			SubGrid: empty("SubGrid"),
			Form: empty("Form"),
			Application: empty("Application"),
		},
		commands: parsed.commands,
		displayRules: parsed.displayRules,
		enableRules: parsed.enableRules,
		locLabels: parsed.locLabels,
		layers: {
			entity: snap("entity" in layers ? layers.entity : layerParts()),
			application: snap(layers.application),
		},
	});
}

const s = () => useRibbonStore.getState();
const provenanceOf = (kind: RuleKind, id: string) =>
	ruleProvenance(kind, id, {
		rules: kind === "enable" ? s().enableRules : s().displayRules,
		baselineRules: kind === "enable" ? s().baselineEnableRules : s().baselineDisplayRules,
		layers: s().layers,
		uncustomisedRuleIds: s().uncustomisedRuleIds,
		reloadRequiredRuleIds: s().reloadRequiredRuleIds,
	});
const storePlan = (scope: "entity" | "application" = "entity") =>
	planForScope(
		s(),
		scope === "entity" ? ["HomepageGrid", "SubGrid", "Form"] : ["Application"],
		scope,
	);

beforeEach(() => {
	layer = layerParts();
});

describe("#325 — what the layer defines", () => {
	it("the layer snapshot lists the rules the layer defines and the ones its commands use", () => {
		const snap = layerSnapshotFromParts(layerParts());
		expect(snap.enableRuleIds).toEqual([COUNT, OWN]);
		expect(snap.displayRuleIds).toEqual([ISV]);
		expect(snap.ruleRefIds).toEqual({ enable: [OWN], display: [] });
	});

	it("a platform rule can always be uncustomised; another rule only when no command of the layer uses it", () => {
		expect(canUncustomiseRule(COUNT, [COUNT])).toBe(true);
		expect(canUncustomiseRule(ISV, [OWN])).toBe(true);
		expect(canUncustomiseRule(OWN, [OWN])).toBe(false);
	});
});

describe("#325 — publish", () => {
	it("removes the layer's copies of the uncustomised rules and nothing else", async () => {
		const parsed = load();
		const p = plan(parsed, {
			uncustomisedEnableRuleIds: [COUNT],
			uncustomisedDisplayRuleIds: [ISV],
		});
		expect(p.hasChanges).toBe(true);
		expect(p.uncustomisedEnableRuleIds).toEqual([COUNT]);
		expect(p.uncustomisedDisplayRuleIds).toEqual([ISV]);
		expect(p.unsupported).toEqual([]);

		const { parts, changedKeys } = await build(parsed, {
			uncustomisedEnableRuleIds: [COUNT],
			uncustomisedDisplayRuleIds: [ISV],
		});
		expect([...parts.enableRules.keys()]).toEqual([OWN]);
		expect([...parts.displayRules.keys()]).toEqual([]);
		expect([...parts.commandDefinitions.keys()]).toEqual(["cbs.Mine.Command"]);
		expect([...parts.customActions.keys()]).toEqual(["ca:cbs.Mine.CustomAction"]);
		// A removal isn't a changed element: the verification reports a copy left behind as unexpected.
		expect(changedKeys).toEqual([]);
	});

	it("keeps the kinds apart: uncustomising an enable rule leaves a display rule with the same id", () => {
		const shared = partsFromRibbonTables({
			...LAYER_ROWS,
			rules: [
				...LAYER_ROWS.rules,
				{
					ruleid: COUNT,
					ruletype: 2,
					ruledefinition: `<DisplayRule Id="${COUNT}"><FormStateRule State="Create" /></DisplayRule>`,
				},
			],
		});
		const merged = mergeScopeChanges(shared, emptyRibbonDiffParts(), {
			uncustomisedEnableRuleIds: [COUNT],
		});
		expect(merged.enableRules.has(COUNT)).toBe(false);
		expect(merged.displayRules.has(COUNT)).toBe(true);
	});

	it("a rule the layer doesn't define plans nothing", () => {
		const p = plan(load(), { uncustomisedDisplayRuleIds: [PERMISSION] });
		expect(p.uncustomisedDisplayRuleIds).toEqual([]);
		expect(p.hasChanges).toBe(false);
	});

	it("an edit of an uncustomised rule is never written", async () => {
		const parsed = load();
		parsed.enableRules.find((r) => r.id === COUNT)!.steps = [
			{ kind: "SelectionCountRule", minimum: 5 },
		];
		const { parts, plan: p } = await build(parsed, { uncustomisedEnableRuleIds: [COUNT] });
		expect(p.editedEnableRuleIds).toEqual([]);
		expect(parts.enableRules.has(COUNT)).toBe(false);
	});

	it("your own rule is reported, refused on publish and never merged", async () => {
		const parsed = load();
		const p = plan(parsed, { uncustomisedEnableRuleIds: [OWN] });
		expect(p.unsupported.join("\n")).toContain(`Uncustomising enable rule ${OWN}`);

		const { buildMergedRibbonDiffXml } = await import("@/services/dataverse/publishService");
		await expect(
			buildMergedRibbonDiffXml({
				entity: { logicalName: T, schemaName: T },
				locations: [{ current: parsed.ribbon, baseline: parsed.ribbon }],
				commands: parsed.commands,
				enableRules: parsed.enableRules,
				displayRules: parsed.displayRules,
				locLabels: parsed.locLabels,
				// Even if the plan's report were ignored, the publish refuses it.
				plan: p,
				languageCode: 1033,
			}),
		).rejects.toThrow(new RegExp(`Can't uncustomise ${OWN.replace(/\./g, "\\.")}`));

		const merged = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			uncustomisedEnableRuleIds: [OWN],
		});
		expect(merged.enableRules.has(OWN)).toBe(true);
	});

	it("a rule a command this publish writes uses is refused, not silently kept (review)", async () => {
		const parsed = load();
		// isv.Cmd is customised: its copy, which uses ISV, is written to the layer this time.
		const extra = { customisedCommandIds: ["isv.Cmd"], uncustomisedDisplayRuleIds: [ISV] };
		expect(plan(parsed, extra).unsupported.join("\n")).toContain(
			`Uncustomising display rule ${ISV}`,
		);
		await expect(build(parsed, extra)).rejects.toThrow(
			`Can't uncustomise ${ISV}: a command this publish writes`,
		);
	});

	it("the publish summary lists each removal", () => {
		const parsed = load();
		const p = plan(parsed, {
			uncustomisedEnableRuleIds: [COUNT],
			uncustomisedDisplayRuleIds: [ISV],
		});
		const rows = summarizePublish({
			locations: [{ current: parsed.ribbon, baseline: load().ribbon }],
			plan: p,
			baselineCommands: parsed.commands,
			baselineEnableRuleIds: parsed.enableRules.map((r) => r.id),
			baselineDisplayRuleIds: parsed.displayRules.map((r) => r.id),
			buttonName: (b) => b.label,
			titleOf: (l) => l,
		});
		expect(rows).toEqual([
			{
				kind: "change",
				action: "Remove your copy of enable rule",
				name: COUNT,
				detail: "(the original applies again)",
			},
			{
				kind: "change",
				action: "Remove your copy of display rule",
				name: ISV,
				detail: "(the original applies again)",
			},
		]);
	});
});

describe("#325 — store and provenance", () => {
	it("tells out-of-the-box, customised and custom rules apart", () => {
		loadStore();
		expect(provenanceOf("display", PERMISSION)).toEqual({ provenance: "oob", scope: "entity" });
		expect(provenanceOf("enable", COUNT)).toEqual({
			provenance: "customised",
			scope: "entity",
		});
		expect(provenanceOf("display", ISV)).toEqual({ provenance: "customised", scope: "entity" });
		expect(provenanceOf("enable", OWN).provenance).toBe("custom");
	});

	it("without layer data only a platform rule can be told apart, and nothing is offered", () => {
		loadStore({ entity: null });
		expect(provenanceOf("enable", COUNT).provenance).toBe("oob");
		expect(provenanceOf("display", ISV).provenance).toBe("oob");
	});

	it("editing a rule the layer doesn't have is customising it; discarding restores the loaded rule", () => {
		loadStore();
		const rule = s().displayRules.find((r) => r.id === PERMISSION)!;
		s().upsertDisplayRule({ ...rule, steps: [] });
		expect(provenanceOf("display", PERMISSION).provenance).toBe("customising");
		expect(storePlan().editedDisplayRuleIds).toEqual([PERMISSION]);
		s().discardRuleChanges("display", PERMISSION);
		expect(provenanceOf("display", PERMISSION).provenance).toBe("oob");
		expect(s().displayRules.find((r) => r.id === PERMISSION)).toBe(
			s().baselineDisplayRules.find((r) => r.id === PERMISSION),
		);
		expect(hasPendingChanges(s())).toBe(false);
	});

	it("uncustomise discards edits, makes the rule read-only and plans the removal; undo and redo", () => {
		loadStore();
		const rule = s().enableRules.find((r) => r.id === COUNT)!;
		s().upsertEnableRule({ ...rule, steps: [] });
		s().uncustomiseRule("enable", COUNT, "entity");
		const info = provenanceOf("enable", COUNT);
		expect(info.provenance).toBe("uncustomising");
		expect(isRuleReadOnly(info)).toBe(true);
		expect(s().enableRules.find((r) => r.id === COUNT)!.steps).toHaveLength(1);
		expect(s().uncustomisedRuleIds.entity.enable).toEqual([COUNT]);
		expect(hasPendingChanges(s())).toBe(true);
		const p = storePlan();
		expect(p.uncustomisedEnableRuleIds).toEqual([COUNT]);
		expect(p.editedEnableRuleIds).toEqual([]);
		// Its id can't change while it's uncustomised.
		expect(s().renameEnableRuleId(COUNT, "Mscrm.Other")).toBe(false);
		expect(s().past.at(-1)).toMatchObject({ op: "uncustomised", target: COUNT });

		s().undo();
		expect(s().uncustomisedRuleIds.entity.enable).toEqual([]);
		expect(s().enableRules.find((r) => r.id === COUNT)!.steps).toEqual([]);
		s().redo();
		expect(s().uncustomisedRuleIds.entity.enable).toEqual([COUNT]);

		s().discardRuleChanges("enable", COUNT);
		expect(provenanceOf("enable", COUNT).provenance).toBe("customised");
		expect(storePlan().hasChanges).toBe(false);
	});

	it("a published uncustomise needs a reload: read-only, and undo doesn't bring it back as pending", () => {
		loadStore();
		s().uncustomiseRule("display", ISV, "entity");
		const published = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			uncustomisedDisplayRuleIds: [ISV],
		});
		s().markPublished(undefined, { entity: published });
		expect(s().uncustomisedRuleIds.entity.display).toEqual([]);
		expect(s().reloadRequiredRuleIds.display).toEqual([ISV]);
		expect(provenanceOf("display", ISV).provenance).toBe("reloadRequired");
		expect(isRuleReadOnly(provenanceOf("display", ISV))).toBe(true);
		// The published layer is the layer now.
		expect(s().layers.entity?.displayRuleIds).toEqual([]);
		expect(hasPendingChanges(s())).toBe(false);
		// Another uncustomise waits for the reload.
		s().uncustomiseRule("display", ISV, "entity");
		expect(s().uncustomisedRuleIds.entity.display).toEqual([]);
		s().undo();
		expect(s().uncustomisedRuleIds.entity.display).toEqual([]);
		// Reloading the entity clears it.
		loadStore();
		expect(s().reloadRequiredRuleIds).toEqual({ enable: [], display: [] });
	});

	it("an edited rule, once published, is a copy in the layer that can be uncustomised", () => {
		loadStore();
		const rule = s().displayRules.find((r) => r.id === PERMISSION)!;
		s().upsertDisplayRule({ ...rule, steps: [] });
		const published = partsFromRibbonTables({
			...LAYER_ROWS,
			rules: [
				...LAYER_ROWS.rules,
				{
					ruleid: PERMISSION,
					ruletype: 2,
					ruledefinition: `<DisplayRule Id="${PERMISSION}" />`,
				},
			],
		});
		s().markPublished(undefined, { entity: published });
		expect(provenanceOf("display", PERMISSION)).toEqual({
			provenance: "customised",
			scope: "entity",
		});
	});

	it("a rule only the application ribbon's layer has is uncustomised there", () => {
		const appLayer = partsFromRibbonTables({
			diffs: [],
			commands: [],
			rules: [
				{
					ruleid: PERMISSION,
					ruletype: 2,
					ruledefinition: `<DisplayRule Id="${PERMISSION}" />`,
				},
			],
		});
		loadStore({ application: appLayer });
		const info = provenanceOf("display", PERMISSION);
		expect(info).toEqual({ provenance: "customised", scope: "application" });
		s().uncustomiseRule("display", PERMISSION, info.scope);
		expect(storePlan("application").uncustomisedDisplayRuleIds).toEqual([PERMISSION]);
		// The entity's layer doesn't have it: nothing for the entity.
		expect(storePlan("entity").uncustomisedDisplayRuleIds).toEqual([]);
	});

	it("is saved with the draft and restored from it", () => {
		loadStore();
		s().uncustomiseRule("enable", COUNT, "entity");
		const key = {
			orgUrl: "https://org.crm.dynamics.com",
			solutionId: "s1",
			entityLogicalName: T,
		};
		expect(writeDraft(key, s())).not.toBeNull();
		const saved = readDraft(key)!;
		expect(saved).not.toBeNull();
		const before = s();
		loadStore();
		expect(draftWorkspace(saved, s()).uncustomisedRuleIds).toEqual(before.uncustomisedRuleIds);
		localStorage.clear();
	});

	it("an application-ribbon copy the entity's commands use isn't offered, and its uncustomise is refused (review)", () => {
		// The entity's layer has a copy of isv.Cmd, which uses ISV; only the application ribbon's
		// layer defines ISV.
		const entity = partsFromRibbonTables({
			...LAYER_ROWS,
			commands: [...LAYER_ROWS.commands, { command: "isv.Cmd", commanddefinition: ISV_XML }],
			rules: LAYER_ROWS.rules.filter((r) => r.ruleid !== ISV),
		});
		const application = partsFromRibbonTables({
			diffs: [],
			commands: [],
			rules: [{ ruleid: ISV, ruletype: 2, ruledefinition: ISV_LAYER }],
		});
		loadStore({ entity, application });
		expect(provenanceOf("display", ISV)).toEqual({
			provenance: "custom",
			scope: "application",
		});
		// Even if it were uncustomised (a draft, say), the application ribbon's plan refuses it.
		s().uncustomiseRule("display", ISV, "application");
		expect(storePlan("application").unsupported.join("\n")).toContain(
			`Uncustomising display rule ${ISV}`,
		);
	});

	it("an undo past a published uncustomise doesn't write the old edit back (review)", () => {
		loadStore();
		const rule = s().enableRules.find((r) => r.id === COUNT)!;
		s().upsertEnableRule({ ...rule, steps: [] });
		s().uncustomiseRule("enable", COUNT, "entity");
		const published = mergeScopeChanges(layerParts(), emptyRibbonDiffParts(), {
			uncustomisedEnableRuleIds: [COUNT],
		});
		s().markPublished(undefined, { entity: published });
		s().undo();
		// The edit is back in the workspace, but the rule waits for a reload: nothing to write.
		expect(s().enableRules.find((r) => r.id === COUNT)!.steps).toEqual([]);
		expect(storePlan().editedEnableRuleIds).toEqual([]);
		expect(storePlan().hasChanges).toBe(false);
	});

	it("drafts saved before #325 still match the loaded ribbon (review)", () => {
		loadStore();
		const state = s();
		const before = {
			...state,
			layers: {
				entity: state.layers.entity && {
					...state.layers.entity,
					enableRuleIds: undefined,
					displayRuleIds: undefined,
					ruleRefIds: undefined,
				},
				application: null,
			},
		};
		expect(baselineFingerprint(before)).toBe(baselineFingerprint(state));
	});
});
