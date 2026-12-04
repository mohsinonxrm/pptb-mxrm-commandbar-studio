/**
 * Publishing other entities' drafts with the loaded one (#115). A draft is saved per entity (#16),
 * so several can wait at once; the publish dialog lists the solution's other drafts and publishes
 * the ticked ones after the loaded entity, one import each, as if each were opened, restored and
 * published: its ribbon is loaded afresh, the draft goes on top, and the same plan, check and
 * verification run. Nothing here touches the ribbon store, which keeps the loaded entity.
 */
import { fetchRibbonWorkspace } from "@/services/dataverse/ribbonService";
import { fetchRibbonProvenance } from "@/services/dataverse/ribbonProvenanceService";
import { annotateRecentPublish } from "@/services/layerOrphans";
import type { ScopePlan } from "@/services/publishPlan";
import {
	baselineFingerprint,
	draftSavedAt,
	draftWorkspace,
	readDraft,
	type DraftKey,
} from "@/services/ribbonDraft";
import { ENTITY_LOCATIONS, entityCommandIds, planForScope } from "@/hooks/usePublishPlan";
import {
	hasPendingChanges,
	loadedState,
	restoredChange,
	type RibbonStoreState,
} from "@/store/ribbonStore";
import type { EntityMetadata } from "@/types/entity";
import { applyProvenanceToRibbons, type ButtonProvenance } from "@/utils/ribbonProvenance";
import { recentPublishOf } from "@/utils/recentPublish";

/** Another entity of the solution with a draft waiting. */
export interface OtherDraft {
	entity: EntityMetadata;
	key: DraftKey;
	/** When the draft was saved (ISO), "" when unknown. */
	savedAt: string;
}

/** The solution's entities, other than `activeLogicalName`, that have a usable draft. */
export function otherDrafts(
	entities: EntityMetadata[],
	activeLogicalName: string | undefined,
	keyFor: (entityLogicalName: string) => DraftKey,
): OtherDraft[] {
	const out: OtherDraft[] = [];
	for (const entity of entities) {
		if (entity.logicalName === activeLogicalName) continue;
		const key = keyFor(entity.logicalName);
		const savedAt = draftSavedAt(key);
		if (savedAt !== null) out.push({ entity, key, savedAt });
	}
	return out.sort((a, b) =>
		(a.entity.displayName || a.entity.logicalName).localeCompare(
			b.entity.displayName || b.entity.logicalName,
		),
	);
}

/** A draft that can't be published from here: open the entity to publish it. */
export class DraftNotPublishableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "DraftNotPublishableError";
	}
}

/** Another entity's draft, rebuilt over its fresh load and planned. */
export interface PreparedDraft {
	/** The entity's workspace with the draft on top: what its publish reads. */
	state: RibbonStoreState;
	/** The entity's three locations. `hasChanges` false: the server already has it all (the draft is as loaded). */
	plan: ScopePlan;
}

/**
 * Loads `draft.entity`'s ribbon afresh, puts its draft on top and plans its publish. Throws
 * DraftNotPublishableError for a draft only its entity's own publish can handle: its ribbon
 * changed on the server since it was saved (the restore asks about that), it changes the
 * application ribbon too (one publish run imports that once, from the loaded entity), it holds
 * changes that can't be published yet, or the layer or base language couldn't be read.
 */
export async function prepareDraftPublish(
	draft: OtherDraft,
	connectionUrl: string,
): Promise<PreparedDraft> {
	const saved = readDraft(draft.key);
	if (!saved)
		throw new DraftNotPublishableError(
			"Its draft is gone: it may have been published or discarded.",
		);
	const name = draft.entity.logicalName;
	const [workspace, provenance] = await Promise.all([
		fetchRibbonWorkspace(name),
		fetchRibbonProvenance(name).catch(() => new Map<string, ButtonProvenance>()),
	]);
	if (workspace.layerReadError)
		throw new DraftNotPublishableError(
			`Its unmanaged ribbon customizations couldn't be read (${workspace.layerReadError}). Open the entity to publish it.`,
		);
	if (workspace.baseLanguageCode === undefined)
		throw new DraftNotPublishableError(
			"The organization's base language couldn't be read. Open the entity to publish it.",
		);
	// As the entity's own load does (App): which managed solutions add its controls.
	const own = new Set([
		...(workspace.layers?.entity?.controlIds ?? []),
		...(workspace.layers?.application?.controlIds ?? []),
	]);
	applyProvenanceToRibbons(workspace.ribbons, provenance, own);
	const loaded = loadedState({
		ribbons: workspace.ribbons,
		commands: workspace.commands,
		displayRules: workspace.displayRules,
		enableRules: workspace.enableRules,
		locLabels: workspace.locLabels,
		layers: workspace.layers,
		baseLanguageCode: workspace.baseLanguageCode,
		orphans: {
			entity: annotateRecentPublish(
				workspace.orphans ?? [],
				recentPublishOf(connectionUrl, name),
			),
		},
	});
	if (saved.baselineFingerprint !== baselineFingerprint(loaded))
		throw new DraftNotPublishableError(
			"Its ribbon changed on the server since the draft was saved. Open the entity to check your changes, then publish.",
		);
	const state: RibbonStoreState = {
		...loaded,
		...restoredChange(loaded, draftWorkspace(saved, loaded)),
	};
	// Modern commands are written from the entity's own workspace (#210).
	if (state.modernChanges.length > 0)
		throw new DraftNotPublishableError(
			"Its draft also changes modern commands. Open the entity to publish it.",
		);
	const appPlan = planForScope(
		state,
		["Application"],
		"application",
		entityCommandIds(state.ribbons),
	);
	// Also an application-ribbon change that can't be published yet: the draft keeps it (#115 review).
	if (appPlan.hasChanges || appPlan.unsupported.length > 0)
		throw new DraftNotPublishableError(
			"Its draft also changes the application ribbon. Open the entity to publish it.",
		);
	const plan = planForScope(state, ENTITY_LOCATIONS, "entity");
	if (plan.unsupported.length > 0)
		throw new DraftNotPublishableError(
			`It has ${plan.unsupported.length === 1 ? "a change" : `${plan.unsupported.length} changes`} that can't be published yet: ${plan.unsupported[0].replace(/\.?$/, ".")} Open the entity to undo ${plan.unsupported.length === 1 ? "it" : "them"}.`,
		);
	// Nothing to import, yet the workspace differs from the load: something the plan doesn't
	// write. The entity's own autosave keeps such a draft, so it is kept here too.
	if (!plan.hasChanges && hasPendingChanges(state))
		throw new DraftNotPublishableError(
			"Its draft has changes CBS can't publish from here. Open the entity to see them.",
		);
	return { state, plan };
}
