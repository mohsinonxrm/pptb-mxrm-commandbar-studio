/**
 * Creates, updates and deletes JavaScript modern commands (`appaction`, #208).
 *
 * Rows take effect when written: there's no publish step, and Unified Interface shows them once
 * its command metadata refreshes (up to about 25 minutes live, #206). A new row joins the working
 * solution through AddSolutionComponent rather than the `MSCRM.SolutionUniqueName` header, which
 * PPTB asks the user to consent to.
 */
import { useRuntimeLogStore } from "@/store/runtimeLogStore";
import { assertWorkspaceConnection, type WriteGuard } from "@/services/hostConnection";
import { fetchModernComponentTypes } from "@/services/dataverse/modernCommandService";
import { loadWebResourceByName } from "@/services/dataverse/webResourceService";
import {
	appActionRecord,
	groupRecord,
	newModernUniqueName,
	type ModernCommandDraft,
	type ModernWriteContext,
} from "@/services/modernCommandDraft";

function api() {
	return (window as Window & typeof globalThis).dataverseAPI!;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Where the rows go: the entity, the solution and its publisher's prefix. */
export interface ModernWriteTarget {
	entityLogicalName: string;
	entityMetadataId: string;
	solutionUniqueName: string;
	publisherPrefix: string;
	connection: string;
}

/** The library's web resource id: it must exist and be JavaScript. Null for no library. */
export async function resolveLibrary(name: string): Promise<string | null> {
	const trimmed = name.trim().replace(/^\$webresource:/i, "");
	if (!trimmed) return null;
	const wr = await loadWebResourceByName(trimmed);
	if (!wr) throw new Error(`There's no web resource named ${trimmed}.`);
	if (wr.webResourceType !== "js") throw new Error(`${trimmed} isn't a JavaScript web resource.`);
	return wr.id;
}

async function addToSolution(
	id: string,
	target: ModernWriteTarget,
	guard: WriteGuard,
): Promise<void> {
	const types = await fetchModernComponentTypes(target.connection);
	if (!types) throw new Error("The org's component type for modern commands couldn't be read.");
	await guard("Adding the modern command to the solution");
	await api().execute({
		operationName: "AddSolutionComponent",
		operationType: "action",
		parameters: {
			ComponentId: id,
			ComponentType: types.appaction,
			SolutionUniqueName: target.solutionUniqueName,
			AddRequiredComponents: false,
		},
	});
}

const idOf = (result: unknown): string => {
	const id =
		typeof result === "string"
			? result
			: ((result as { id?: string } | undefined)?.id ?? undefined);
	if (!id) throw new Error("Dataverse didn't return the new command's id.");
	return id.toLowerCase();
};

/** The new rows, or the step that failed and what was written before it. */
export type ModernWriteResult =
	{ ok: true; id: string } | { ok: false; error: string; written: string[] };

/**
 * Creates a command and adds it to the solution. A dropdown or split button gets its group too.
 * When a later step fails, the rows already written are reported so the caller can say so.
 */
export async function createModernCommand(
	draft: ModernCommandDraft,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
): Promise<ModernWriteResult> {
	const written: string[] = [];
	try {
		const webResourceId =
			draft.type === "dropdown" ? null : await resolveLibrary(draft.library);
		const ctx: ModernWriteContext = {
			entityLogicalName: target.entityLogicalName,
			entityMetadataId: target.entityMetadataId,
			webResourceId,
		};
		await guard("Creating the modern command");
		const id = idOf(
			await api().create(
				"appaction",
				appActionRecord(draft, ctx, {
					create: true,
					uniqueName: newModernUniqueName(target.publisherPrefix, draft.label),
				}),
			),
		);
		written.push(id);
		await addToSolution(id, target, guard);
		if (draft.type !== "button") {
			await guard("Creating the menu's group");
			const groupId = idOf(
				await api().create(
					"appaction",
					groupRecord(
						draft,
						id,
						ctx,
						newModernUniqueName(target.publisherPrefix, `${draft.label} group`),
					),
				),
			);
			written.push(groupId);
			await addToSolution(groupId, target, guard);
		}
		useRuntimeLogStore
			.getState()
			.logInfo("dataverse", `Created modern command ${draft.label} (${id}).`);
		return { ok: true, id };
	} catch (err) {
		useRuntimeLogStore
			.getState()
			.logWarn(
				"dataverse",
				`Creating modern command ${draft.label} failed: ${errorText(err)}`,
			);
		return { ok: false, error: errorText(err), written };
	}
}

/**
 * Creates the group a dropdown or split button keeps its items in, when it has none: a create
 * whose group step failed, or a menu made elsewhere.
 */
export async function createMenuGroup(
	menuId: string,
	menu: ModernCommandDraft,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
): Promise<ModernWriteResult> {
	try {
		await guard("Creating the menu's group");
		const id = idOf(
			await api().create(
				"appaction",
				groupRecord(
					menu,
					menuId,
					{
						entityLogicalName: target.entityLogicalName,
						entityMetadataId: target.entityMetadataId,
						webResourceId: null,
					},
					newModernUniqueName(target.publisherPrefix, `${menu.label} group`),
				),
			),
		);
		await addToSolution(id, target, guard);
		return { ok: true, id };
	} catch (err) {
		return { ok: false, error: errorText(err), written: [] };
	}
}

/** Saves a command's changes. Its scope, app, location and parent stay as they are. */
export async function updateModernCommand(
	id: string,
	draft: ModernCommandDraft,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
): Promise<ModernWriteResult> {
	try {
		const webResourceId =
			draft.type === "dropdown" ? null : await resolveLibrary(draft.library);
		const record = appActionRecord(
			draft,
			{
				entityLogicalName: target.entityLogicalName,
				entityMetadataId: target.entityMetadataId,
				webResourceId,
			},
			{ create: false },
		);
		await guard("Saving the modern command");
		await api().update("appaction", id, record);
		useRuntimeLogStore
			.getState()
			.logInfo("dataverse", `Saved modern command ${draft.label} (${id}).`);
		return { ok: true, id };
	} catch (err) {
		useRuntimeLogStore
			.getState()
			.logWarn("dataverse", `Saving modern command ${draft.label} failed: ${errorText(err)}`);
		return { ok: false, error: errorText(err), written: [] };
	}
}

/** Deletes a command; Dataverse deletes its menu's group and items with it. */
export async function deleteModernCommand(
	id: string,
	label: string,
	guard: WriteGuard = assertWorkspaceConnection,
): Promise<ModernWriteResult> {
	try {
		await guard("Deleting the modern command");
		await api().delete("appaction", id);
		useRuntimeLogStore
			.getState()
			.logInfo("dataverse", `Deleted modern command ${label} (${id}).`);
		return { ok: true, id };
	} catch (err) {
		useRuntimeLogStore
			.getState()
			.logWarn("dataverse", `Deleting modern command ${label} failed: ${errorText(err)}`);
		return { ok: false, error: errorText(err), written: [] };
	}
}

/** Adds an unmanaged command that's elsewhere to the working solution, so CBS can edit it. */
export async function addModernCommandToSolution(
	id: string,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
): Promise<ModernWriteResult> {
	try {
		await addToSolution(id, target, guard);
		return { ok: true, id };
	} catch (err) {
		return { ok: false, error: errorText(err), written: [] };
	}
}
