import React from "react";
import { useRibbonStore, type RuleKind } from "@/store/ribbonStore";
import { ruleProvenance, type RuleProvenanceInfo } from "@/utils/ruleProvenance";

/** Where the rule comes from and what Uncustomise would do (#325). */
export function useRuleProvenance(kind: RuleKind, ruleId: string): RuleProvenanceInfo | null {
	const rules = useRibbonStore((s) => (kind === "enable" ? s.enableRules : s.displayRules));
	const baselineRules = useRibbonStore((s) =>
		kind === "enable" ? s.baselineEnableRules : s.baselineDisplayRules,
	);
	const layers = useRibbonStore((s) => s.layers);
	const uncustomisedRuleIds = useRibbonStore((s) => s.uncustomisedRuleIds);
	const reloadRequiredRuleIds = useRibbonStore((s) => s.reloadRequiredRuleIds);
	return React.useMemo(
		() =>
			rules.some((r) => r.id === ruleId)
				? ruleProvenance(kind, ruleId, {
						rules,
						baselineRules,
						layers,
						uncustomisedRuleIds,
						reloadRequiredRuleIds,
					})
				: null,
		[kind, ruleId, rules, baselineRules, layers, uncustomisedRuleIds, reloadRequiredRuleIds],
	);
}
