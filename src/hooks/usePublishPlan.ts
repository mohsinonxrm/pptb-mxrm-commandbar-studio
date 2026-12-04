import { summarizeModernChanges } from "@/services/modernChanges";
import { useCallback, useMemo } from "react";
import { useDisplayText } from "@/hooks/useDisplayText";
import { planScope, type ScopePlan } from "@/services/publishPlan";
import { summarizePublish, type PublishChange } from "@/services/publishSummary";
import { useRibbonStore, type LayerScope, type RibbonStoreState } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import type { RibbonLocation } from "@/types/ribbon";
import { groupControls } from "@/utils/ribbonMenu";

export const ENTITY_LOCATIONS: RibbonLocation[] = ["HomepageGrid", "SubGrid", "Form"];

/** What a scope's publish plan is computed from: the ribbon store's workspace and what was loaded. */
export type PlanState = Pick<
	RibbonStoreState,
	| "ribbons"
	| "baseline"
	| "commands"
	| "baselineCommands"
	| "enableRules"
	| "baselineEnableRules"
	| "displayRules"
	| "baselineDisplayRules"
	| "locLabels"
	| "baselineLocLabels"
	| "layers"
	| "pendingUnhides"
	| "orphans"
	| "pendingOrphanDeletes"
	| "customisedCommandIds"
	| "uncustomisedCommandIds"
	| "uncustomisedRuleIds"
	| "reloadRequiredCommandIds"
	| "reloadRequiredRuleIds"
	| "removedOverrideIds"
	| "reloadRequiredOverrideIds"
>;

/**
 * The publish plan of one scope of `state` (the entity's locations, or the application ribbon).
 * Pure: the publish dialog also plans other entities' drafts with it (#115).
 */
export function planForScope(
	state: PlanState,
	locations: RibbonLocation[],
	scope: LayerScope,
	excludeCommandIds?: Set<string>,
): ScopePlan {
	return planScope({
		locations: locations.map((l) => ({
			current: state.ribbons[l],
			baseline: state.baseline[l],
		})),
		excludeCommandIds,
		locLabels: state.locLabels,
		baselineLocLabels: state.baselineLocLabels,
		layer: state.layers[scope] ?? undefined,
		unhiddenLayerHideIds: state.pendingUnhides[scope],
		deletedOrphans: state.orphans[scope].filter((o) =>
			state.pendingOrphanDeletes[scope].includes(o.id),
		),
		customisedCommandIds: state.customisedCommandIds,
		// Per scope: uncustomising for the table leaves the application ribbon's copy (#31).
		uncustomisedCommandIds: state.uncustomisedCommandIds[scope],
		uncustomisedEnableRuleIds: state.uncustomisedRuleIds[scope].enable,
		uncustomisedDisplayRuleIds: state.uncustomisedRuleIds[scope].display,
		// An entity's commands can use the application ribbon's rules (#325 review).
		otherLayerRuleRefIds:
			scope === "application" ? (state.layers.entity?.ruleRefIds ?? undefined) : undefined,
		reloadRequiredCommandIds: state.reloadRequiredCommandIds,
		reloadRequiredEnableRuleIds: state.reloadRequiredRuleIds.enable,
		reloadRequiredDisplayRuleIds: state.reloadRequiredRuleIds.display,
		removedOverrideIds: state.removedOverrideIds[scope],
		reloadRequiredOverrideIds: state.reloadRequiredOverrideIds,
		commands: state.commands,
		baselineCommands: state.baselineCommands,
		enableRules: state.enableRules,
		baselineEnableRules: state.baselineEnableRules,
		displayRules: state.displayRules,
		baselineDisplayRules: state.baselineDisplayRules,
	});
}

/**
 * The commands the entity's buttons use. They are published with the entity only: most
 * out-of-the-box commands are shared with the application ribbon, and an edit made for this
 * entity must not reach every entity.
 */
export function entityCommandIds(ribbons: PlanState["ribbons"]): Set<string> {
	const ids = new Set<string>();
	for (const l of ENTITY_LOCATIONS)
		for (const tab of ribbons[l].tabs)
			for (const group of tab.groups)
				for (const button of groupControls(group))
					if (button.commandId) ids.add(button.commandId);
	return ids;
}

/** The publish run's step for the modern commands (#210). */
export const MODERN_SCOPE = "Modern commands";

export interface PublishPlan {
	/** The table's three locations; null without a table. */
	entityPlan: ScopePlan | null;
	appPlan: ScopePlan;
	/** Whether the solution has the Application Ribbons component the application ribbon's import needs. */
	solutionSupportsAppRibbon: boolean;
	includeApplicationRibbon: boolean;
	/** What is published: the table's logical name, "Application ribbon" and / or "Modern commands". */
	scopes: string[];
	unsupported: string[];
	warnings: string[];
	/** What Publish writes, one row per change (#188); the top bar counts them. */
	changes: PublishChange[];
}

/**
 * The publish plan of the loaded table and the application ribbon (#188):
 * the publish dialog publishes it and the top bar counts its changes, so the
 * two never disagree.
 */
export function usePublishPlan(): PublishPlan {
	const ribbons = useRibbonStore((s) => s.ribbons);
	const baseline = useRibbonStore((s) => s.baseline);
	const commands = useRibbonStore((s) => s.commands);
	const displayRules = useRibbonStore((s) => s.displayRules);
	const enableRules = useRibbonStore((s) => s.enableRules);
	const baselineCommands = useRibbonStore((s) => s.baselineCommands);
	const baselineEnableRules = useRibbonStore((s) => s.baselineEnableRules);
	const baselineDisplayRules = useRibbonStore((s) => s.baselineDisplayRules);
	const locLabels = useRibbonStore((s) => s.locLabels);
	const baselineLocLabels = useRibbonStore((s) => s.baselineLocLabels);
	const layers = useRibbonStore((s) => s.layers);
	const pendingUnhides = useRibbonStore((s) => s.pendingUnhides);
	const orphans = useRibbonStore((s) => s.orphans);
	const pendingOrphanDeletes = useRibbonStore((s) => s.pendingOrphanDeletes);
	const customisedCommandIds = useRibbonStore((s) => s.customisedCommandIds);
	const uncustomisedCommandIds = useRibbonStore((s) => s.uncustomisedCommandIds);
	const uncustomisedRuleIds = useRibbonStore((s) => s.uncustomisedRuleIds);
	const reloadRequiredCommandIds = useRibbonStore((s) => s.reloadRequiredCommandIds);
	const reloadRequiredRuleIds = useRibbonStore((s) => s.reloadRequiredRuleIds);
	const removedOverrideIds = useRibbonStore((s) => s.removedOverrideIds);
	const reloadRequiredOverrideIds = useRibbonStore((s) => s.reloadRequiredOverrideIds);
	const modernChanges = useRibbonStore((s) => s.modernChanges);
	const activeEntity = useSessionStore((s) => s.activeEntity);
	const solutionRibbonComponentIds = useSessionStore((s) => s.solutionRibbonComponentIds);
	const captionOf = useDisplayText();

	// Application-ribbon publish needs the solution to contain Application
	// Ribbons (componenttype 50); otherwise Dataverse rejects the import.
	const solutionSupportsAppRibbon =
		Array.isArray(solutionRibbonComponentIds) && solutionRibbonComponentIds.length > 0;

	const planFor = useCallback(
		(
			locations: RibbonLocation[],
			scope: LayerScope,
			excludeCommandIds?: Set<string>,
		): ScopePlan =>
			planForScope(
				{
					ribbons,
					baseline,
					commands,
					baselineCommands,
					enableRules,
					baselineEnableRules,
					displayRules,
					baselineDisplayRules,
					locLabels,
					baselineLocLabels,
					layers,
					pendingUnhides,
					orphans,
					pendingOrphanDeletes,
					customisedCommandIds,
					uncustomisedCommandIds,
					uncustomisedRuleIds,
					reloadRequiredCommandIds,
					reloadRequiredRuleIds,
					removedOverrideIds,
					reloadRequiredOverrideIds,
				},
				locations,
				scope,
				excludeCommandIds,
			),
		[
			ribbons,
			baseline,
			commands,
			baselineCommands,
			enableRules,
			baselineEnableRules,
			displayRules,
			baselineDisplayRules,
			locLabels,
			baselineLocLabels,
			layers,
			pendingUnhides,
			orphans,
			pendingOrphanDeletes,
			customisedCommandIds,
			uncustomisedCommandIds,
			uncustomisedRuleIds,
			reloadRequiredCommandIds,
			reloadRequiredRuleIds,
			removedOverrideIds,
			reloadRequiredOverrideIds,
		],
	);
	const entityPlan = useMemo(
		() => (activeEntity ? planFor(ENTITY_LOCATIONS, "entity") : null),
		[activeEntity, planFor],
	);
	// Commands used by the table's buttons are published with the table only:
	// most out-of-the-box commands are shared with the application ribbon, and
	// an edit made for this table must not reach every table.
	const appPlan = useMemo(
		() =>
			planFor(
				["Application"],
				"application",
				activeEntity ? entityCommandIds(ribbons) : new Set<string>(),
			),
		[planFor, activeEntity, ribbons],
	);
	const includeApplicationRibbon = appPlan.hasChanges && solutionSupportsAppRibbon;

	const changes = useMemo(() => {
		const summarize = (locations: RibbonLocation[], plan: ScopePlan) =>
			summarizePublish({
				locations: locations.map((l) => ({ current: ribbons[l], baseline: baseline[l] })),
				plan,
				baselineCommands,
				baselineEnableRuleIds: baselineEnableRules.map((r) => r.id),
				baselineDisplayRuleIds: baselineDisplayRules.map((r) => r.id),
				buttonName: (b) =>
					captionOf(b.label, locLabels, undefined, b.source?.labelToken) || b.id,
				titleOf: (label) => captionOf(label, locLabels) || label,
			});
		return [
			...(entityPlan?.hasChanges ? summarize(ENTITY_LOCATIONS, entityPlan) : []),
			...(includeApplicationRibbon ? summarize(["Application"], appPlan) : []),
			// After the ribbons, as Publish writes them (#210).
			...(activeEntity ? summarizeModernChanges(modernChanges) : []),
		];
	}, [
		modernChanges,
		activeEntity,
		entityPlan,
		appPlan,
		includeApplicationRibbon,
		ribbons,
		baseline,
		baselineCommands,
		baselineEnableRules,
		baselineDisplayRules,
		locLabels,
		captionOf,
	]);

	return {
		entityPlan,
		appPlan,
		solutionSupportsAppRibbon,
		includeApplicationRibbon,
		scopes: [
			...(activeEntity && entityPlan?.hasChanges ? [activeEntity.logicalName] : []),
			...(includeApplicationRibbon ? ["Application ribbon"] : []),
			...(activeEntity && modernChanges.length > 0 ? [MODERN_SCOPE] : []),
		],
		unsupported: [...(entityPlan?.unsupported ?? []), ...appPlan.unsupported],
		warnings: [...(entityPlan?.warnings ?? []), ...appPlan.warnings],
		changes,
	};
}
