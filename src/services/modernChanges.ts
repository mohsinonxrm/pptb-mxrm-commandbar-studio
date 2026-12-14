/**
 * Pending modern-command changes (#210): what Publish writes for modern commands, kept in the
 * workspace with the ribbon changes, so undo, history and drafts cover them too.
 *
 * Pure: the store keeps the list (`modernChanges`), the publish dialog writes it
 * (`publishModernChanges`), and the canvas draws the loaded commands with it applied.
 */
import {
	draftIcon,
	sameCustomisation,
	serializeModernParameters,
	type ModernCommandDraft,
} from "@/services/modernCommandDraft";
import type { PublishChange } from "@/services/publishSummary";
import type { ModernCommand } from "@/types/modernCommand";

/** A pending change to a modern command. Ids of commands not created yet start with `new:`. */
export type ModernChange =
	| { kind: "create"; id: string; draft: ModernCommandDraft }
	| {
			kind: "update";
			id: string;
			draft: ModernCommandDraft;
			/** The label it had, for the publish list. */
			label: string;
			/** `versionnumber` when it was loaded: a different one at Publish means someone changed it. */
			version?: string;
			/** The icon's web resource name as loaded (#369): Publish writes the icon only if it changed. */
			iconWas?: string;
			/**
			 * A managed command's values as loaded (#209): the change is a customisation, an Active
			 * layer with only what differs from these, and the command joins the solution.
			 */
			original?: ModernCommandDraft;
	  }
	/** Removes a managed command's Active layer, then takes it out of the solution (#209). */
	| {
			kind: "revert";
			id: string;
			label: string;
			version?: string;
			/** It has an Active layer to remove; without one, only its pending customisations go. */
			layered: boolean;
	  }
	| {
			kind: "delete";
			id: string;
			label: string;
			version?: string;
			/** Loaded commands inside it (a menu's group and items): pending changes to them go with it. */
			inside?: string[];
	  }
	| { kind: "addToSolution"; id: string; label: string; ids: string[] }
	/** The group of a loaded menu that has none (a create elsewhere that stopped half way). */
	| { kind: "createGroup"; id: string; menuId: string; menu: ModernCommandDraft };

/** The prefix of commands Publish hasn't created yet. */
export const NEW_PREFIX = "new:";

/** A new command's id until Publish creates it. */
export function newPendingId(random: () => string = () => Math.random().toString(36).slice(2, 10)) {
	return `${NEW_PREFIX}${random()}`;
}

/** The group a new menu gets: created with it at Publish. */
export function groupIdOf(menuId: string): string {
	return `${menuId}#group`;
}

/** Not in Dataverse yet: a new command, or a group Publish adds (`groupIdOf`). */
export const isPendingId = (id: string) => id.startsWith(NEW_PREFIX) || id.endsWith("#group");

/** A key for a change, unique in the list: one change per command and kind. */
export function modernChangeKey(change: ModernChange): string {
	return `${change.kind}:${change.id}`;
}

/** Ids of a pending command and everything in it (a new menu's group and items). */
function pendingFamily(changes: readonly ModernChange[], id: string): Set<string> {
	const family = new Set([id, groupIdOf(id)]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const c of changes)
			if (
				c.kind === "create" &&
				c.draft.parentId &&
				family.has(c.draft.parentId) &&
				!family.has(c.id)
			) {
				family.add(c.id);
				family.add(groupIdOf(c.id));
				grew = true;
			}
	}
	return family;
}

/**
 * A restored draft's changes with today's fields (#369 review): a draft saved before an icon could
 * be chosen has none, which is no icon.
 */
export function normalizeModernChanges(changes: readonly ModernChange[]): ModernChange[] {
	const fill = (d: ModernCommandDraft): ModernCommandDraft =>
		typeof d.iconWebResource === "string" ? d : { ...d, iconWebResource: "" };
	return changes.map((c) => {
		switch (c.kind) {
			case "create":
				return { ...c, draft: fill(c.draft) };
			case "update":
				return {
					...c,
					draft: fill(c.draft),
					...(c.original ? { original: fill(c.original) } : {}),
				};
			case "createGroup":
				return { ...c, menu: fill(c.menu) };
			default:
				return c;
		}
	});
}

/**
 * The list with one more change, folded into what's there: editing a command that isn't created
 * yet changes its create, deleting it drops the create and its items, and a second edit of a
 * loaded command replaces the first. The version is the one the command was loaded at for the
 * latest edit: after a conflict, reloading the entity and editing again takes the new one.
 */
export function stageModernChange(
	changes: readonly ModernChange[],
	change: ModernChange,
): ModernChange[] {
	if (change.kind === "update") {
		const create = changes.find(
			(c): c is Extract<ModernChange, { kind: "create" }> =>
				c.kind === "create" && c.id === change.id,
		);
		if (create)
			return changes.map((c) =>
				c === create
					? { ...create, draft: { ...change.draft, parentId: create.draft.parentId } }
					: c,
			) as ModernChange[];
		const earlier = changes.find((c) => c.kind === "update" && c.id === change.id);
		// A customisation back to what the command was is no change (#209 review).
		const original =
			(earlier?.kind === "update" ? earlier.original : undefined) ?? change.original;
		if (original && sameCustomisation(change.draft, original))
			return changes.filter((c) => c !== earlier);
		if (earlier && earlier.kind === "update")
			return changes.map((c) =>
				c === earlier
					? {
							...change,
							label: earlier.label,
							version: change.version ?? earlier.version,
							// As loaded, before the first edit: the command on screen has it applied.
							iconWas: earlier.iconWas ?? change.iconWas,
							// What it was before the first customisation.
							original: earlier.original ?? change.original,
						}
					: c,
			);
		return [...changes, change];
	}
	if (change.kind === "revert") {
		// The pending customisations go; the revert itself only when there's a layer to remove.
		const without = changes.filter((c) => !(c.kind === "update" && c.id === change.id));
		if (!change.layered || without.some((c) => c.kind === "revert" && c.id === change.id))
			return without;
		return [...without, change];
	}
	if (change.kind === "delete") {
		if (isPendingId(change.id)) {
			const family = pendingFamily(changes, change.id);
			return changes.filter(
				(c) => !(family.has(c.id) || (c.kind === "createGroup" && family.has(c.menuId))),
			);
		}
		const earlier = changes.find((c) => c.kind === "update" && c.id === change.id);
		// It and what's inside it: its group (loaded, or one Publish would add) and its items.
		const gone = new Set([change.id, groupIdOf(change.id), ...(change.inside ?? [])]);
		for (const c of changes) if (c.kind === "createGroup" && gone.has(c.menuId)) gone.add(c.id);
		let grew = true;
		while (grew) {
			grew = false;
			for (const c of changes)
				if (
					c.kind === "create" &&
					c.draft.parentId &&
					gone.has(c.draft.parentId) &&
					!gone.has(c.id)
				) {
					gone.add(c.id);
					gone.add(groupIdOf(c.id));
					grew = true;
				}
		}
		return [
			...changes.filter((c) => !gone.has(c.id)),
			earlier && earlier.kind === "update" && change.version === undefined
				? { ...change, version: earlier.version }
				: change,
		];
	}
	if (changes.some((c) => modernChangeKey(c) === modernChangeKey(change))) return [...changes];
	return [...changes, change];
}

/**
 * The pending changes after a Publish created some commands (#210 review): what still refers to
 * them by their pending id (an item of a new menu, say) refers to their new id.
 */
export function remapModernChanges(
	changes: readonly ModernChange[],
	created: ReadonlyMap<string, string>,
): ModernChange[] {
	if (created.size === 0) return changes as ModernChange[];
	const real = (id: string) => created.get(id) ?? id;
	return changes.map((c): ModernChange => {
		switch (c.kind) {
			case "create":
				return c.draft.parentId && created.has(c.draft.parentId)
					? { ...c, draft: { ...c.draft, parentId: real(c.draft.parentId) } }
					: c;
			case "createGroup":
				return created.has(c.menuId) ? { ...c, menuId: real(c.menuId) } : c;
			case "addToSolution":
				return c.ids.some((id) => created.has(id)) ? { ...c, ids: c.ids.map(real) } : c;
			default:
				return c;
		}
	});
}

/** The commands as Publish will leave them: the loaded ones with the pending changes applied. */
export function applyModernChanges(
	loaded: readonly ModernCommand[],
	changes: readonly ModernChange[],
	entity: { logicalName: string; metadataId?: string },
): ModernCommand[] {
	if (changes.length === 0) return loaded as ModernCommand[];
	const deleted = new Set<string>();
	for (const c of changes) if (c.kind === "delete") deleted.add(c.id);
	// What's inside a deleted command goes too.
	let grew = true;
	while (grew) {
		grew = false;
		for (const cmd of loaded)
			if (cmd.parentId && deleted.has(cmd.parentId) && !deleted.has(cmd.id)) {
				deleted.add(cmd.id);
				grew = true;
			}
	}
	const updates = new Map<string, ModernCommandDraft>();
	for (const c of changes) if (c.kind === "update") updates.set(c.id, c.draft);
	const reverted = new Set<string>();
	for (const c of changes) if (c.kind === "revert") reverted.add(c.id);
	const out: ModernCommand[] = loaded
		.filter((cmd) => !deleted.has(cmd.id))
		.map((cmd) => {
			const draft = updates.get(cmd.id);
			if (draft) return { ...applyDraft(cmd, draft), pending: "update" as const };
			// What Microsoft's layer holds isn't known until Publish reverts it.
			return reverted.has(cmd.id) ? { ...cmd, pending: "revert" as const } : cmd;
		});
	for (const c of changes) {
		if (c.kind === "create") {
			out.push(commandOfDraft(c.id, c.draft, entity));
			if (c.draft.type !== "button")
				out.push(groupOfDraft(groupIdOf(c.id), c.id, c.draft, entity));
		} else if (c.kind === "createGroup" && !deleted.has(c.menuId))
			out.push(groupOfDraft(c.id, c.menuId, c.menu, entity));
	}
	return out;
}

/** A loaded command with a draft's editable fields. */
function applyDraft(cmd: ModernCommand, draft: ModernCommandDraft): ModernCommand {
	const text = (s: string) => (s.trim() ? s.trim() : undefined);
	const action = draft.type !== "dropdown" && !!draft.library.trim();
	return {
		...cmd,
		name: draft.name.trim(),
		label: draft.label.trim(),
		tooltipTitle: text(draft.tooltipTitle),
		tooltipDescription: text(draft.tooltipDescription),
		accessibilityText: text(draft.accessibilityText),
		fontIcon: text(draft.fontIcon),
		iconWebResourceName: draftIcon(draft) || undefined,
		iconWebResourceId:
			draftIcon(draft) && draftIcon(draft) === cmd.iconWebResourceName
				? cmd.iconWebResourceId
				: undefined,
		sequence: draft.sequence,
		hidden: draft.hidden,
		disabled: draft.disabled,
		action: action ? "javascript" : "none",
		jsWebResourceName: action ? draft.library.trim() : undefined,
		jsWebResourceId:
			action && draft.library.trim() === cmd.jsWebResourceName
				? cmd.jsWebResourceId
				: undefined,
		jsFunctionName: action ? draft.functionName.trim() : undefined,
		jsParameters: action
			? draft.parametersLocked
				? cmd.jsParameters
				: serializeModernParameters(draft.parameters)
			: undefined,
	};
}

/** A command Publish will create, as the canvas draws it. */
function commandOfDraft(
	id: string,
	draft: ModernCommandDraft,
	entity: { logicalName: string; metadataId?: string },
): ModernCommand {
	const base: ModernCommand = {
		id,
		name: draft.name.trim(),
		uniqueName: "",
		label: draft.label.trim(),
		appModuleId: draft.appModuleId,
		scope: draft.scope,
		contextValue: draft.scope === "entity" ? entity.logicalName : undefined,
		contextEntityId: draft.scope === "entity" ? entity.metadataId?.toLowerCase() : undefined,
		location: draft.location,
		type: draft.type,
		sequence: draft.sequence,
		hidden: draft.hidden,
		disabled: false,
		origin: "default",
		managed: false,
		layer: "unmanaged",
		parentId: draft.parentId,
		groupTitleHidden: true,
		action: "none",
		visibility: "none",
		classicRules: [],
		pending: "create",
	};
	return applyDraft(base, draft);
}

function groupOfDraft(
	id: string,
	menuId: string,
	menu: ModernCommandDraft,
	entity: { logicalName: string; metadataId?: string },
): ModernCommand {
	return {
		...commandOfDraft(
			id,
			{ ...menu, type: "button", library: "", iconWebResource: "", parentId: menuId },
			entity,
		),
		name: `${menu.name.trim()}.Group`,
		type: "group",
		sequence: 10,
		hidden: false,
	};
}

/** Commands that will be in the solution after Publish: the new ones, and the ones added to it. */
export function pendingSolutionIds(changes: readonly ModernChange[]): Set<string> {
	const ids = new Set<string>();
	for (const c of changes) {
		if (c.kind === "create") {
			ids.add(c.id);
			ids.add(groupIdOf(c.id));
		} else if (c.kind === "createGroup") ids.add(c.id);
		else if (c.kind === "addToSolution") for (const id of c.ids) ids.add(id);
		// A customised managed command joins it with its layer (#209).
		else if (c.kind === "update" && c.original) ids.add(c.id);
	}
	return ids;
}

const TYPE_WORD = { button: "button", dropdown: "dropdown", split: "split button" } as const;

/** What a customisation changes, in a few words (#209). */
function customisationText(was: ModernCommandDraft, now: ModernCommandDraft): string | undefined {
	const parts: string[] = [];
	if (now.label.trim() !== was.label.trim()) parts.push(`to “${now.label.trim()}”`);
	if (now.hidden !== was.hidden) parts.push(now.hidden ? "hidden" : "shown");
	if (now.disabled !== was.disabled)
		parts.push(now.disabled ? "the classic button instead" : "the modern command again");
	const appearance =
		now.tooltipTitle.trim() !== was.tooltipTitle.trim() ||
		now.tooltipDescription.trim() !== was.tooltipDescription.trim() ||
		now.accessibilityText.trim() !== was.accessibilityText.trim() ||
		now.fontIcon.trim() !== was.fontIcon.trim() ||
		draftIcon(now) !== draftIcon(was) ||
		now.sequence !== was.sequence;
	if (appearance) parts.push(parts.length ? "and more" : "its appearance or order");
	return parts.length ? parts.join(", ") : undefined;
}

/** The publish list's rows for the modern changes (#210): one per change. */
export function summarizeModernChanges(changes: readonly ModernChange[]): PublishChange[] {
	return changes.map((c): PublishChange => {
		switch (c.kind) {
			case "create":
				return {
					kind: "new",
					action: c.draft.parentId
						? "Add modern menu item"
						: `Create modern ${TYPE_WORD[c.draft.type]}`,
					name: c.draft.label.trim(),
					detail: c.draft.scope === "all" ? "for every entity" : undefined,
				};
			case "update":
				return c.original
					? {
							kind: "change",
							action: "Customise modern command",
							name: c.label,
							detail: customisationText(c.original, c.draft),
						}
					: {
							kind: "change",
							action: "Change modern command",
							name: c.label,
							detail:
								c.draft.label.trim() !== c.label
									? `to “${c.draft.label.trim()}”`
									: undefined,
						};
			case "revert":
				return {
					kind: "change",
					action: "Revert modern command",
					name: c.label,
					detail: "to its managed layer",
				};
			case "delete":
				return { kind: "delete", action: "Delete modern command", name: c.label };
			case "addToSolution":
				return {
					kind: "change",
					action: "Add modern command",
					name: c.label,
					detail: "to the solution",
				};
			case "createGroup":
				return {
					kind: "new",
					action: "Add the group of modern menu",
					name: c.menu.label.trim(),
				};
		}
	});
}
