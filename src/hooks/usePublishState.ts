import { useMemo } from "react";
import { draftKeyFor, useDraftStore } from "@/store/draftStore";
import { hasPendingChanges, useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore } from "@/store/uiStore";
import { usePublishPlan } from "@/hooks/usePublishPlan";
import { hasDraft } from "@/services/ribbonDraft";

export interface PublishState {
	/** The changes Publish writes, as the publish dialog lists them (#188). */
	count: number;
	/** Whether the loaded entity, or another entity's draft (#115), has anything to publish. */
	canPublish: boolean;
}

/**
 * What the Publish button says and whether it works (#179, #195). The count is
 * the publish dialog's list of changes (#188), not the number of edits: five
 * edits of one label are one change. The dialog also opens for edits it can't
 * publish yet, to say why. The edit counter alone can't tell after a partial
 * publish (#16 review), so with no edits counted the workspace is compared
 * with its baseline; that comparison only runs while the counter is 0. With
 * nothing to publish here, it still opens when another entity of the solution
 * has a draft, which the dialog can publish (#115).
 */
export function usePublishState(): PublishState {
	const loaded = useDraftStore((s) => s.target !== null);
	const { changes, unsupported } = usePublishPlan();
	const edited = useRibbonStore((s) => s.mutationsSincePublish > 0);
	const pending = useRibbonStore((s) => s.mutationsSincePublish === 0 && hasPendingChanges(s));
	const here = loaded && (changes.length > 0 || unsupported.length > 0 || edited || pending);
	const otherDrafts = useOtherDrafts(!here);
	return { count: changes.length, canPublish: here || otherDrafts };
}

/**
 * Whether another entity of the solution has a draft: read when the loaded entity or the
 * solution changes, and when the publish dialog closes (a publish deletes drafts). Only while
 * `needed`: with changes here, Publish works anyway.
 */
function useOtherDrafts(needed: boolean): boolean {
	const entities = useSessionStore((s) => s.entities);
	const solutionId = useSessionStore((s) => s.activeSolution?.id);
	const active = useSessionStore((s) => s.activeEntity?.logicalName);
	const dialogOpen = useUIStore((s) => s.bulkPublishOpen);
	// A switch that keeps the changes as a draft saves it as the load starts.
	const target = useDraftStore((s) => s.target);
	return useMemo(
		() =>
			needed &&
			!!solutionId &&
			!dialogOpen &&
			entities.some((e) => e.logicalName !== active && hasDraft(draftKeyFor(e.logicalName))),
		// target: re-read once the next entity has loaded.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[needed, entities, solutionId, active, dialogOpen, target],
	);
}
