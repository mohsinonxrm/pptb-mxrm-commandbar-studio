/**
 * Writing JavaScript modern commands (#208): the editable view of a command, its parameters and the
 * `appaction` record a create or an update sends. Pure: the Dataverse calls are in
 * `dataverse/modernCommandWriteService.ts`.
 *
 * Columns and lookups as read from the org (#208): navigation properties are `ContextEntity`,
 * `AppModuleId`, `ParentAppActionId` and `OnClickEventJavaScriptWebResourceId`, capitalised.
 */
import type { RibbonLocation } from "@/types/ribbon";
import { APP_ACTION_LOCATION, type ModernCommand } from "@/types/modernCommand";

/**
 * A JavaScript parameter of a modern command (`onclickeventjavascriptparameters`, a JSON array
 * of `{ type, value }`). The `type` numbers aren't documented: each one here was matched against
 * the classic command of 53 migrated commands (#208), and only those are offered.
 */
export type ModernJsParameter =
	| { kind: "crm"; type: number; value: null }
	| { kind: "bool"; type: 18; value: boolean }
	| { kind: "int"; type: 20; value: number }
	| { kind: "string"; type: 21; value: string };

export interface ModernParameterKind {
	type: number;
	label: string;
	kind: ModernJsParameter["kind"];
}

/** The parameter types CBS offers, by their `type` number. */
export const MODERN_PARAMETER_KINDS: readonly ModernParameterKind[] = [
	{ type: 5, label: "PrimaryControl", kind: "crm" },
	{ type: 12, label: "SelectedControl", kind: "crm" },
	{ type: 4, label: "FirstPrimaryItemId", kind: "crm" },
	{ type: 10, label: "FirstSelectedItemId", kind: "crm" },
	{ type: 23, label: "SelectedControlSelectedItemIds", kind: "crm" },
	{ type: 24, label: "SelectedControlSelectedItemReferences", kind: "crm" },
	{ type: 2, label: "PrimaryEntityTypeName", kind: "crm" },
	{ type: 1, label: "PrimaryEntityTypeCode", kind: "crm" },
	{ type: 8, label: "SelectedEntityTypeName", kind: "crm" },
	{ type: 7, label: "SelectedEntityTypeCode", kind: "crm" },
	{ type: 21, label: "Text", kind: "string" },
	{ type: 20, label: "Whole number", kind: "int" },
	{ type: 18, label: "Yes or no", kind: "bool" },
];

const KIND_BY_TYPE = new Map(MODERN_PARAMETER_KINDS.map((k) => [k.type, k]));

/** A new parameter of a type, with its default value. */
export function newModernParameter(type: number): ModernJsParameter {
	const kind = KIND_BY_TYPE.get(type)?.kind ?? "crm";
	if (kind === "bool") return { kind, type: 18, value: false };
	if (kind === "int") return { kind, type: 20, value: 0 };
	if (kind === "string") return { kind, type: 21, value: "" };
	return { kind: "crm", type, value: null };
}

/**
 * Reads a command's parameters. Undefined when the JSON can't be read or holds a type CBS doesn't
 * know: editing those would lose them, so the command's parameters stay as they are.
 */
export function parseModernParameters(json: string | undefined): ModernJsParameter[] | undefined {
	if (!json?.trim()) return [];
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch {
		return undefined;
	}
	if (!Array.isArray(raw)) return undefined;
	const out: ModernJsParameter[] = [];
	for (const p of raw as { type?: unknown; value?: unknown }[]) {
		const kind = typeof p?.type === "number" ? KIND_BY_TYPE.get(p.type) : undefined;
		if (!kind) return undefined;
		if (kind.kind === "crm") out.push({ kind: "crm", type: kind.type, value: null });
		else if (kind.kind === "bool" && typeof p.value === "boolean")
			out.push({ kind: "bool", type: 18, value: p.value });
		else if (kind.kind === "int" && Number.isInteger(p.value))
			out.push({ kind: "int", type: 20, value: p.value as number });
		else if (kind.kind === "string" && typeof p.value === "string")
			out.push({ kind: "string", type: 21, value: p.value });
		else return undefined;
	}
	return out;
}

export function serializeModernParameters(params: readonly ModernJsParameter[]): string {
	return JSON.stringify(params.map((p) => ({ type: p.type, value: p.value })));
}

/** The kinds of command CBS creates. A dropdown or split button gets a group for its items. */
export type ModernDraftType = "button" | "dropdown" | "split";

/** What the command dialog edits (#208). */
export interface ModernCommandDraft {
	type: ModernDraftType;
	label: string;
	tooltipTitle: string;
	tooltipDescription: string;
	accessibilityText: string;
	/** `fonticon`, such as `$clientsvg:Add`. */
	fontIcon: string;
	/**
	 * The icon's web resource name (`iconwebresourceid`, an SVG), or empty for none (#369). The
	 * dialog keeps it and the font icon apart: choosing one clears the other.
	 */
	iconWebResource: string;
	/** The `name`: commands of a narrower scope with the same name override this one. */
	name: string;
	scope: "entity" | "all";
	/** Null: every app with the entity. */
	appModuleId: string | null;
	/** `appaction.location`: 0 form, 1 main grid, 2 subgrid, 3 associated grid. */
	location: number;
	sequence: number;
	hidden: boolean;
	/**
	 * `isdisabled`: the modern command is off and its classic button shows instead (#209). Only a
	 * migrated command has one.
	 */
	disabled: boolean;
	/** The JavaScript web resource's name; empty for no action. */
	library: string;
	functionName: string;
	parameters: ModernJsParameter[];
	/**
	 * The command's parameters use a kind CBS doesn't know: an update leaves them as they are
	 * (#208 review).
	 */
	parametersLocked?: boolean;
	/** The group a menu item goes in. */
	parentId: string | null;
}

/** `appaction.type` of a draft. */
const TYPE_CODE: Record<ModernDraftType, number> = { button: 0, dropdown: 1, split: 2 };

/** The modern locations a CBS location can create in, the first being its own (#208). */
export function writableLocationsFor(location: RibbonLocation): number[] {
	switch (location) {
		case "HomepageGrid":
			return [APP_ACTION_LOCATION.MainGrid];
		case "SubGrid":
			return [APP_ACTION_LOCATION.SubGrid, APP_ACTION_LOCATION.AssociatedGrid];
		case "Form":
			return [APP_ACTION_LOCATION.Form];
		case "Application":
			return [];
	}
}

/** A name of letters, digits, dots and underscores, from a label. */
function slug(label: string): string {
	const s = label
		.normalize("NFKD")
		.replace(/[^A-Za-z0-9]+/g, " ")
		.trim()
		.split(/\s+/)
		.map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
		.join("");
	return s || "Command";
}

/** A new command's `name`: `<prefix>.<Label>` (#208). */
export function defaultModernName(prefix: string, label: string): string {
	return `${prefix || "new"}.${slug(label)}`;
}

/**
 * A unique name for a new row: `<prefix>_<Label>_<random>`. The random part keeps two commands
 * of one name (an override, or the same label twice) apart.
 */
export function newModernUniqueName(
	prefix: string,
	label: string,
	random: () => string = () => Math.random().toString(36).slice(2, 8),
): string {
	return `${prefix || "new"}_${slug(label)}_${random()}`;
}

/**
 * The next order after the location's top-level commands, or the order Microsoft's migrated
 * commands start at when there are none.
 */
export function nextModernSequence(commands: readonly ModernCommand[], location: number): number {
	const top = commands.filter((c) => c.location === location && !c.parentId);
	if (top.length === 0) return 1000100010;
	return Math.max(...top.map((c) => c.sequence)) + 10;
}

/** A new, empty draft. */
export function emptyModernDraft(input: {
	prefix: string;
	location: number;
	sequence: number;
	appModuleId: string | null;
	parentId?: string | null;
	label?: string;
}): ModernCommandDraft {
	const label = input.label ?? "New command";
	return {
		type: "button",
		label,
		tooltipTitle: "",
		tooltipDescription: "",
		accessibilityText: "",
		fontIcon: "",
		iconWebResource: "",
		name: defaultModernName(input.prefix, label),
		scope: "entity",
		appModuleId: input.appModuleId,
		location: input.location,
		sequence: input.sequence,
		hidden: false,
		disabled: false,
		library: "",
		functionName: "",
		parameters: [],
		parentId: input.parentId ?? null,
	};
}

/**
 * A draft of an existing command. Its parameters are undefined when CBS can't read them all: the
 * dialog then leaves them as they are.
 */
export function draftOfCommand(cmd: ModernCommand): {
	draft: ModernCommandDraft;
	parametersReadable: boolean;
} {
	const parameters = parseModernParameters(cmd.jsParameters);
	return {
		draft: {
			type: cmd.type === "dropdown" || cmd.type === "split" ? cmd.type : "button",
			label: cmd.label,
			tooltipTitle: cmd.tooltipTitle ?? "",
			tooltipDescription: cmd.tooltipDescription ?? "",
			accessibilityText: cmd.accessibilityText ?? "",
			fontIcon: cmd.fontIcon ?? "",
			iconWebResource: cmd.iconWebResourceName ?? "",
			name: cmd.name,
			scope: cmd.scope,
			appModuleId: cmd.appModuleId,
			location: cmd.location,
			sequence: cmd.sequence,
			hidden: cmd.hidden,
			disabled: cmd.disabled,
			library: cmd.action === "javascript" ? (cmd.jsWebResourceName ?? "") : "",
			functionName: cmd.jsFunctionName ?? "",
			parameters: parameters ?? [],
			parametersLocked: parameters === undefined,
			parentId: cmd.parentId,
		},
		parametersReadable: parameters !== undefined,
	};
}

/**
 * What a draft needs before it can be saved, in a few words; empty when it can be. A name the
 * command already has is kept as it is, whatever it holds.
 */
export function draftProblems(
	draft: ModernCommandDraft,
	existingName?: string,
	/** A customisation's original (#209): its action isn't edited, so it isn't checked. */
	original?: ModernCommandDraft,
): string[] {
	const problems: string[] = [];
	if (!draft.label.trim()) problems.push("Enter a label.");
	if (!draft.name.trim()) problems.push("Enter a name.");
	else if (draft.name !== existingName && !/^[A-Za-z0-9_.{}!-]+$/.test(draft.name.trim()))
		problems.push("The name can have letters, digits, dots, hyphens and underscores only.");
	if (!Number.isFinite(draft.sequence) || draft.sequence < 0)
		problems.push("Enter an order of 0 or more.");
	const action =
		draft.type !== "dropdown" &&
		!(
			original &&
			draft.library.trim() === original.library.trim() &&
			draft.functionName.trim() === original.functionName.trim()
		);
	if (action && !!draft.library.trim() !== !!draft.functionName.trim())
		problems.push("Enter both the library and the function, or neither.");
	return problems;
}

/** Whether a customisation changes nothing: Hide then Show, say (#209 review). */
export function sameCustomisation(a: ModernCommandDraft, b: ModernCommandDraft): boolean {
	const key = (d: ModernCommandDraft) =>
		JSON.stringify([
			d.label.trim(),
			d.tooltipTitle.trim(),
			d.tooltipDescription.trim(),
			d.accessibilityText.trim(),
			d.fontIcon.trim(),
			draftIcon(d),
			d.sequence,
			d.hidden,
			d.disabled,
			d.library.trim(),
			d.functionName.trim(),
			d.parametersLocked ? "locked" : d.parameters,
		]);
	return key(a) === key(b);
}

/** Where a new command's rows come from: the entity and the web resource, resolved. */
export interface ModernWriteContext {
	entityLogicalName: string;
	entityMetadataId: string;
	/** The library's web resource id, or null for no action (or a dropdown). */
	webResourceId: string | null;
	/** The icon's web resource id (#369), or null for none. */
	iconWebResourceId?: string | null;
}

const bind = (set: string, id: string) => `/${set}(${id})`;

const ICON_BIND = "IconWebResourceId@odata.bind";

/**
 * A draft's icon web resource, trimmed. A draft saved in the browser before #369 has none (review):
 * it reads as no icon.
 */
export const draftIcon = (d: ModernCommandDraft): string => (d.iconWebResource ?? "").trim();

/**
 * The icon's lookup (#369), sent only when it changes: bound to the new web resource, or cleared
 * when a command that had one no longer does. `was` is the icon the row has; unknown, an update
 * never clears.
 */
function iconField(
	draft: ModernCommandDraft,
	ctx: ModernWriteContext,
	create: boolean,
	was?: string,
): Record<string, unknown> {
	const now = draftIcon(draft);
	if (!create && now === (was ?? "").trim()) return {};
	if (now)
		return ctx.iconWebResourceId
			? { [ICON_BIND]: bind("webresourceset", ctx.iconWebResourceId) }
			: {};
	return !create && was?.trim() ? { [ICON_BIND]: null } : {};
}

/**
 * The `appaction` record of a draft. A create sends scope, app, location, parent and unique name
 * too; an update leaves those as they are (CBS doesn't move a command between scopes).
 */
export function appActionRecord(
	draft: ModernCommandDraft,
	ctx: ModernWriteContext,
	opts: {
		create: boolean;
		uniqueName?: string;
		/**
		 * The command as it was (#209): an update sends only what differs from it, so a customised
		 * managed command's layer holds just the changes and the rest stays Microsoft's.
		 */
		original?: ModernCommandDraft;
		/** The icon's web resource name the row has now, for an update (#369). */
		iconWas?: string;
	},
): Record<string, unknown> {
	if (!opts.create && opts.original) {
		const was = appActionRecord(opts.original, ctx, { create: false });
		const now = appActionRecord(draft, ctx, { create: false });
		const changed = Object.fromEntries(
			Object.entries(now).filter(
				([k, v]) => k !== ICON_BIND && JSON.stringify(v) !== JSON.stringify(was[k]),
			),
		);
		// The icon by its name: both sides were built with the new one's id.
		Object.assign(changed, iconField(draft, ctx, false, draftIcon(opts.original)));
		return changed;
	}
	const text = (s: string) => (s.trim() ? s.trim() : null);
	const withAction = draft.type !== "dropdown" && !!ctx.webResourceId;
	const record: Record<string, unknown> = {
		name: draft.name.trim(),
		buttonlabeltext: draft.label.trim(),
		buttontooltiptitle: text(draft.tooltipTitle),
		buttontooltipdescription: text(draft.tooltipDescription),
		buttonaccessibilitytext: text(draft.accessibilityText),
		fonticon: text(draft.fontIcon),
		sequence: draft.sequence,
		hidden: draft.hidden,
		isdisabled: draft.disabled,
		onclickeventtype: withAction ? 2 : 0,
		onclickeventjavascriptfunctionname: withAction ? draft.functionName.trim() : null,
	};
	// Parameters CBS can't read stay as they are.
	if (!(withAction && draft.parametersLocked))
		record.onclickeventjavascriptparameters = withAction
			? serializeModernParameters(draft.parameters)
			: null;
	if (withAction)
		record["OnClickEventJavaScriptWebResourceId@odata.bind"] = bind(
			"webresourceset",
			ctx.webResourceId!,
		);
	Object.assign(record, iconField(draft, ctx, opts.create, opts.iconWas));
	// An update leaves the command's visibility (its classic rules, say) as it is.
	if (!opts.create) return record;
	record.visibilitytype = 0;
	record.type = TYPE_CODE[draft.type];
	record.uniquename = opts.uniqueName;
	record.location = draft.location;
	// A new command is on: Override copies a command that may be turned off (#209 review).
	record.isdisabled = false;
	record.context = draft.scope === "all" ? 0 : 1;
	if (draft.scope === "entity") {
		record.contextvalue = ctx.entityLogicalName;
		record["ContextEntity@odata.bind"] = bind("entities", ctx.entityMetadataId);
	}
	if (draft.appModuleId) record["AppModuleId@odata.bind"] = bind("appmodules", draft.appModuleId);
	if (draft.parentId) record["ParentAppActionId@odata.bind"] = bind("appactions", draft.parentId);
	return record;
}

/**
 * The group row of a new dropdown or split button: the platform puts menu items in a group
 * (type 3), never straight under the menu (#206).
 */
export function groupRecord(
	parent: ModernCommandDraft,
	parentId: string,
	ctx: ModernWriteContext,
	uniqueName: string,
): Record<string, unknown> {
	const record: Record<string, unknown> = {
		name: `${parent.name.trim()}.Group`,
		uniquename: uniqueName,
		buttonlabeltext: parent.label.trim(),
		type: 3,
		location: parent.location,
		sequence: 10,
		hidden: false,
		isdisabled: false,
		isgrouptitlehidden: true,
		visibilitytype: 0,
		onclickeventtype: 0,
		context: parent.scope === "all" ? 0 : 1,
		"ParentAppActionId@odata.bind": bind("appactions", parentId),
	};
	if (parent.scope === "entity") {
		record.contextvalue = ctx.entityLogicalName;
		record["ContextEntity@odata.bind"] = bind("entities", ctx.entityMetadataId);
	}
	if (parent.appModuleId)
		record["AppModuleId@odata.bind"] = bind("appmodules", parent.appModuleId);
	return record;
}

/**
 * Whether a global command can be overridden for the entity (#208): a copy can carry a JavaScript
 * action with parameters CBS reads, not Power Fx. Null when it can, or why not.
 */
export function overrideBlocker(cmd: ModernCommand): string | null {
	if (cmd.action === "formula" || cmd.visibility === "formula")
		return "It uses Power Fx, which a copy can't carry.";
	if (cmd.action === "javascript" && parseModernParameters(cmd.jsParameters) === undefined)
		return "Its parameters use a kind Command Bar Studio doesn't know.";
	return null;
}

/**
 * Whether CBS can customise a managed command (#209): an Active layer over Microsoft's or another
 * solution's command, which Revert removes. Not Power Fx, and not a menu's group.
 */
export function modernCustomisability(
	cmd: ModernCommand,
): { customisable: true } | { customisable: false; reason: string } {
	if (cmd.layer === "unmanaged")
		return { customisable: false, reason: "It's an unmanaged command: edit it." };
	if (cmd.action === "formula" || cmd.visibility === "formula")
		return {
			customisable: false,
			reason: "It uses Power Fx. Customise it in the command designer.",
		};
	if (cmd.type === "group")
		return {
			customisable: false,
			reason: "It's a menu's group. Customise the menu or its items.",
		};
	return { customisable: true };
}

/** Whether CBS can change a command, and if not, why (#208). */
export function modernEditability(
	cmd: ModernCommand,
	inSolution: boolean,
	solutionName: string | undefined,
): { editable: true } | { editable: false; reason: string } {
	if (cmd.action === "formula" || cmd.visibility === "formula")
		return {
			editable: false,
			reason: "It uses Power Fx. Edit it in the command designer.",
		};
	if (cmd.layer !== "unmanaged")
		return {
			editable: false,
			reason: "It's a managed command, from Microsoft or another solution: customise it instead.",
		};
	if (cmd.type === "group")
		return { editable: false, reason: "It's a menu's group. Edit the menu or its items." };
	if (!inSolution)
		return {
			editable: false,
			reason: `It isn't in ${solutionName ?? "your solution"}. Add it there to edit it here.`,
		};
	return { editable: true };
}
