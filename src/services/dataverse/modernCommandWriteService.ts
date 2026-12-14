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
import { withBusyRetry, type BusyWaitOptions } from "@/services/dataverse/environmentService";
import { loadWebResourceByName } from "@/services/dataverse/webResourceService";
import {
	groupIdOf,
	isPendingId,
	modernChangeKey,
	type ModernChange,
} from "@/services/modernChanges";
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

/** Web resource types an icon can be (#369): SVG, PNG, JPG, GIF and ICO. */
const ICON_TYPES = new Set(["svg", "png", "jpg", "gif", "ico"]);

/** The icon's web resource id (#369): it must exist and be an image. Null for no icon. */
export async function resolveIcon(name: string): Promise<string | null> {
	const trimmed = name.trim().replace(/^\$webresource:/i, "");
	if (!trimmed) return null;
	const wr = await loadWebResourceByName(trimmed);
	if (!wr) throw new Error(`There's no web resource named ${trimmed}.`);
	if (!ICON_TYPES.has(wr.webResourceType))
		throw new Error(`${trimmed} isn't an image web resource, so it can't be an icon.`);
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
	{ ok: true; id: string; groupId?: string } | { ok: false; error: string; written: string[] };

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
			iconWebResourceId: await resolveIcon(draft.iconWebResource),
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
		return { ok: true, id, groupId: written[1] };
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

/**
 * Saves a command's changes. Its scope, app, location and parent stay as they are. With
 * `original`, a managed command is customised (#209): only what differs is written, which puts an
 * Active layer over it, and it joins the solution so the layer goes with it.
 */
export async function updateModernCommand(
	id: string,
	draft: ModernCommandDraft,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
	original?: ModernCommandDraft,
	/** The icon's web resource name the row has (#369); a customisation's is in `original`. */
	iconWas?: string,
): Promise<ModernWriteResult> {
	try {
		// A customisation that keeps the library needn't look it up: both sides of the diff match.
		const keepsLibrary = !!original && draft.library.trim() === original.library.trim();
		const webResourceId =
			draft.type === "dropdown"
				? null
				: keepsLibrary
					? original!.library.trim()
						? "unchanged"
						: null
					: await resolveLibrary(draft.library);
		// The icon is looked up only when it changes to another one (#369).
		const iconBefore = (original ? original.iconWebResource : iconWas) ?? "";
		const iconWebResourceId =
			draft.iconWebResource.trim() && draft.iconWebResource.trim() !== iconBefore.trim()
				? await resolveIcon(draft.iconWebResource)
				: null;
		const record = appActionRecord(
			draft,
			{
				entityLogicalName: target.entityLogicalName,
				entityMetadataId: target.entityMetadataId,
				webResourceId,
				iconWebResourceId,
			},
			{ create: false, original, iconWas },
		);
		// Into the solution first: it doesn't change the row, so if the PATCH fails a retry still
		// finds the version it was loaded at (#209 review).
		if (original) await addToSolution(id, target, guard);
		if (Object.keys(record).length > 0) {
			await guard("Saving the modern command");
			await api().update("appaction", id, record);
		}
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

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reverts a customised managed command (#209): RemoveActiveCustomizations removes its Active layer,
 * then it leaves the solution. The function takes a Guid that PPTB's execute would send as a
 * string, so it's called by its URL. While another metadata job holds the customization lock it's
 * tried again (withBusyRetry).
 */
export async function revertModernCommand(
	id: string,
	label: string,
	target: ModernWriteTarget,
	guard: WriteGuard = assertWorkspaceConnection,
	busy: BusyWaitOptions = {},
	signal?: AbortSignal,
): Promise<ModernWriteResult> {
	try {
		if (!GUID.test(id)) throw new Error(`${id} isn't a command id.`);
		// Out of the solution first: it doesn't change the row, so if the revert fails a retry
		// still finds the version it was loaded at (#209 review).
		const types = await fetchModernComponentTypes(target.connection);
		const solution = (await api().queryData(
			`solutions?$select=solutionid&$filter=uniquename eq '${target.solutionUniqueName.replace(/'/g, "''")}'`,
		)) as { value?: { solutionid?: string }[] };
		const solutionId = solution.value?.[0]?.solutionid;
		if (types && solutionId) {
			const member = (await api().queryData(
				`solutioncomponents?$select=solutioncomponentid&$filter=_solutionid_value eq ${solutionId} and objectid eq ${id}`,
			)) as { value?: unknown[] };
			if ((member.value?.length ?? 0) > 0) {
				await guard("Taking the modern command out of the solution");
				await api().execute({
					operationName: "RemoveSolutionComponent",
					operationType: "action",
					parameters: {
						SolutionComponent: {
							"@odata.type": "Microsoft.Dynamics.CRM.solutioncomponent",
							solutioncomponentid: id,
						},
						ComponentType: types.appaction,
						SolutionUniqueName: target.solutionUniqueName,
					},
				});
			}
		}
		await withBusyRetry(
			`Reverting ${label}`,
			async () => {
				if (signal?.aborted) throw new Error("Not reverted: you cancelled the publish.");
				await guard("Reverting the modern command");
				await api().queryData(
					`RemoveActiveCustomizations(SolutionComponentName='appaction',ComponentId=${id})`,
				);
			},
			{ cause: "another metadata job holds Dataverse's customization lock", ...busy },
		);
		useRuntimeLogStore
			.getState()
			.logInfo("dataverse", `Reverted modern command ${label} (${id}).`);
		return { ok: true, id };
	} catch (err) {
		useRuntimeLogStore
			.getState()
			.logWarn("dataverse", `Reverting modern command ${label} failed: ${errorText(err)}`);
		return { ok: false, error: errorText(err), written: [] };
	}
}

/**
 * Checks a command is as it was loaded (#210): its `versionnumber` is read again right before the
 * write. PPTB asks the user to consent to custom headers, so this stands in for If-Match. Returns
 * false when the row is gone.
 */
export async function checkModernVersion(
	id: string,
	version: string | undefined,
	label: string,
): Promise<boolean> {
	const r = (await api().queryData(
		`appactions?$select=versionnumber&$filter=appactionid eq ${id}`,
	)) as { value?: { versionnumber?: unknown }[] };
	const row = r.value?.[0];
	if (!row) return false;
	if (version !== undefined && String(row.versionnumber) !== version)
		throw new Error(
			`${label} was changed in Dataverse after it was loaded. Reload the entity to see that change, then make yours again.`,
		);
	return true;
}

/** What Publish wrote of the modern changes (#210). */
export interface ModernPublishResult {
	/** Keys (`modernChangeKey`) of the changes written. */
	done: string[];
	/** Commands created, by the id they had while pending. */
	created: Map<string, string>;
	/** Commands updated, with the version they had: a read back shows the write once it's newer. */
	updated: Map<string, string | undefined>;
	/** The change that failed: it and the ones after it stay pending. */
	error?: { key: string; message: string };
	cancelled?: boolean;
}

/**
 * Writes the pending modern changes in order (#210). A failure stops the run: the changes after
 * it stay pending, and publishing again retries them. A command created whose next step failed
 * (adding it to the solution, its menu's group) counts as written, so a retry doesn't create it
 * twice: Add to solution or Add item finishes it.
 */
export async function publishModernChanges(
	changes: readonly ModernChange[],
	target: ModernWriteTarget,
	guard: WriteGuard,
	opts: { signal?: AbortSignal; progress?: (message: string) => void } = {},
): Promise<ModernPublishResult> {
	const done: string[] = [];
	const created = new Map<string, string>();
	const updated = new Map<string, string | undefined>();
	const real = (id: string) => created.get(id) ?? id;
	for (const change of changes) {
		const key = modernChangeKey(change);
		if (opts.signal?.aborted) return { done, created, updated, cancelled: true };
		const fail = (message: string): ModernPublishResult => ({
			done,
			created,
			updated,
			error: { key, message },
		});
		switch (change.kind) {
			case "create": {
				const parentId = change.draft.parentId ? real(change.draft.parentId) : null;
				if (parentId && isPendingId(parentId))
					return fail(`${change.draft.label}: its menu wasn't created.`);
				opts.progress?.(`Creating modern command ${change.draft.label}…`);
				const result = await createModernCommand(
					{ ...change.draft, parentId },
					target,
					guard,
				);
				if (result.ok) {
					created.set(change.id, result.id);
					if (result.groupId) created.set(groupIdOf(change.id), result.groupId);
					done.push(key);
					break;
				}
				if (result.written.length > 0) {
					created.set(change.id, result.written[0]);
					if (result.written[1]) created.set(groupIdOf(change.id), result.written[1]);
					done.push(key);
					return fail(
						`${change.draft.label} was created, but then this failed: ${result.error} Select it, then use Add to ${target.solutionUniqueName} or Add item to finish it.`,
					);
				}
				return fail(`${change.draft.label}: ${result.error}`);
			}
			case "update": {
				opts.progress?.(`Saving modern command ${change.label}…`);
				try {
					if (!(await checkModernVersion(change.id, change.version, change.label))) {
						// Deleted elsewhere: there's nothing to change, and it mustn't hold up the rest.
						useRuntimeLogStore
							.getState()
							.logWarn(
								"publish",
								`${change.label} isn't in Dataverse any more, so its changes weren't written.`,
							);
						done.push(key);
						break;
					}
				} catch (err) {
					return fail(errorText(err));
				}
				const result = await updateModernCommand(
					change.id,
					change.draft,
					target,
					guard,
					change.original,
					change.iconWas,
				);
				if (!result.ok) return fail(`${change.label}: ${result.error}`);
				updated.set(change.id, change.version);
				done.push(key);
				break;
			}
			case "revert": {
				opts.progress?.(`Reverting modern command ${change.label}…`);
				try {
					if (!(await checkModernVersion(change.id, change.version, change.label))) {
						done.push(key);
						break;
					}
				} catch (err) {
					return fail(errorText(err));
				}
				const result = await revertModernCommand(
					change.id,
					change.label,
					target,
					guard,
					{ onProgress: opts.progress },
					opts.signal,
				);
				if (!result.ok) return fail(`${change.label}: ${result.error}`);
				updated.set(change.id, change.version);
				done.push(key);
				break;
			}
			case "delete": {
				opts.progress?.(`Deleting modern command ${change.label}…`);
				try {
					// Already gone: nothing to delete.
					if (!(await checkModernVersion(change.id, change.version, change.label))) {
						done.push(key);
						break;
					}
				} catch (err) {
					return fail(errorText(err));
				}
				const result = await deleteModernCommand(change.id, change.label, guard);
				if (!result.ok) return fail(`${change.label}: ${result.error}`);
				done.push(key);
				break;
			}
			case "addToSolution": {
				opts.progress?.(`Adding modern command ${change.label} to the solution…`);
				for (const id of change.ids) {
					const result = await addModernCommandToSolution(real(id), target, guard);
					if (!result.ok) return fail(`${change.label}: ${result.error}`);
				}
				done.push(key);
				break;
			}
			case "createGroup": {
				opts.progress?.(`Adding the group of modern menu ${change.menu.label}…`);
				const result = await createMenuGroup(
					real(change.menuId),
					change.menu,
					target,
					guard,
				);
				if (!result.ok) return fail(`${change.menu.label}: ${result.error}`);
				created.set(change.id, result.id);
				done.push(key);
				break;
			}
		}
	}
	return { done, created, updated };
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
