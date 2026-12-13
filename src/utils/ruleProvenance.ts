import type { DisplayRule, EnableRule } from "@/types/ribbon";
import type { LayerScope, RuleIds, RuleKind } from "@/store/ribbonStore";
import type { LayerSnapshot } from "@/services/dataverse/ribbonLayerService";
import { canUncustomiseRule } from "@/services/ribbonDiffMerge";
import { isSystemRibbonId } from "@/utils/ribbonProvenance";
import type { CommandProvenance } from "@/utils/commandProvenance";

/**
 * Where a rule's definition comes from (#325), in the same terms as a command's (#31):
 *  - "oob"            — out of the box or another solution; your layer doesn't define it
 *  - "customising"    — edited this session: copied into your layer on publish
 *  - "customised"     — your layer has a copy of an out-of-the-box / other solution's rule
 *  - "uncustomising"  — your layer's copy is removed on publish
 *  - "custom"         — your own rule (your layer's commands use it, or created this session)
 *  - "reloadRequired" — uncustomised and published: reload the entity to load the original
 * Unlike a command, a rule needs no Customise step: editing it is what copies it.
 */
export type RuleProvenance = CommandProvenance;

export interface RuleProvenanceInput {
	rules: (EnableRule | DisplayRule)[];
	baselineRules: (EnableRule | DisplayRule)[];
	layers: Record<LayerScope, LayerSnapshot | null>;
	uncustomisedRuleIds: Record<LayerScope, RuleIds>;
	reloadRequiredRuleIds: RuleIds;
}

export interface RuleProvenanceInfo {
	provenance: RuleProvenance;
	/**
	 * The layer whose copy Uncustomise removes: the entity's when it has one (it applies to this
	 * entity), else the application ribbon's (every entity). For "uncustomising", the layer whose
	 * copy is removed.
	 */
	scope: LayerScope;
}

const SCOPES: LayerScope[] = ["entity", "application"];

export function ruleProvenance(
	kind: RuleKind,
	ruleId: string,
	input: RuleProvenanceInput,
): RuleProvenanceInfo {
	if (input.reloadRequiredRuleIds[kind].includes(ruleId))
		return { provenance: "reloadRequired", scope: "entity" };
	for (const scope of SCOPES)
		if (input.uncustomisedRuleIds[scope][kind].includes(ruleId))
			return { provenance: "uncustomising", scope };

	const defines = (scope: LayerScope) => {
		const layer = input.layers[scope];
		const ids = kind === "enable" ? layer?.enableRuleIds : layer?.displayRuleIds;
		return ids?.includes(ruleId) ?? false;
	};
	const scope = SCOPES.find(defines);
	if (scope) {
		// Only a copy of a rule defined elsewhere is "customised": a rule your layer's own commands
		// use that isn't a platform rule may have no other definition (as for commands, #31).
		// The entity's commands can use an application-ribbon rule too (#325 review).
		const layersUsing = scope === "application" ? SCOPES : [scope];
		const hasOriginal =
			isSystemRibbonId(ruleId) ||
			layersUsing.every((at) => {
				const refs = input.layers[at]?.ruleRefIds?.[kind];
				return !!refs && canUncustomiseRule(ruleId, refs);
			});
		return { provenance: hasOriginal ? "customised" : "custom", scope };
	}

	const loaded = input.baselineRules.find((r) => r.id === ruleId);
	if (!loaded) return { provenance: "custom", scope: "entity" };
	const current = input.rules.find((r) => r.id === ruleId);
	const edited = !!current && JSON.stringify(current) !== JSON.stringify(loaded);
	return { provenance: edited ? "customising" : "oob", scope: "entity" };
}

/** True when the rule editor must not change the rule (#325): uncustomised, or needing a reload. */
export function isRuleReadOnly(info: RuleProvenanceInfo | null): boolean {
	return info?.provenance === "uncustomising" || info?.provenance === "reloadRequired";
}
