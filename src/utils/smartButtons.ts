import type { ActionParameter, CommandDefinition, RibbonLocation, UrlAction } from "@/types/ribbon";

/**
 * Smart-button templates, phase 1 (#38): a new button's command starts with a ready-made action
 * instead of none. Only `Url` actions, so no extra files: open a page, or open a web resource.
 * A command's actions can only be JavaScriptFunction, Url or OutlookCommand (RibbonTypes.xsd), so
 * the JavaScript-backed templates (run a report, call a Custom API, …) are phase 2.
 */
export type ButtonTemplate = "none" | "url" | "webResource";

export interface TemplateInput {
	template: ButtonTemplate;
	/** An https:// address for "url", a web resource's name for "webResource". */
	target: string;
	/** Pass the selected record (a grid) or the open record (a form) as id and typename. */
	passRecord: boolean;
	/** Where the button goes: a grid passes the selected record, a form its own. */
	location: RibbonLocation;
}

/** Microsoft's enable rule for "exactly one record selected", in every entity's ribbon. */
export const EXACTLY_ONE_SELECTED = "Mscrm.SelectionCountExactlyOne";

/**
 * The record's id and logical name as query string parameters a web resource reads (`id`,
 * `typename`, WEB_RESOURCE_URL_PARAMETERS). A form passes its own record; a grid its selected one.
 */
export function recordParameters(location: RibbonLocation): ActionParameter[] {
	const onForm = location === "Form";
	return [
		{
			kind: "CrmParameter",
			name: "id",
			value: onForm ? "FirstPrimaryItemId" : "FirstSelectedItemId",
		},
		{
			kind: "CrmParameter",
			name: "typename",
			value: onForm ? "PrimaryEntityTypeName" : "SelectedEntityTypeName",
		},
	];
}

/** What's wrong with the template's input, if anything (blocks Create button). */
export function templateProblem(input: TemplateInput): string | undefined {
	const target = input.target.trim();
	if (input.template === "url") {
		if (!target || /^https?:\/\/$/i.test(target)) return "Enter the address to open.";
		if (/\s/.test(target)) return "An address can't contain spaces: encode them as %20.";
		// "//host/x" is another host, not a relative address
		if (!/^https:\/\/[^/]/i.test(target) && !/^\/(?!\/)/.test(target))
			return "Use an https:// address, or a relative one that starts with /.";
	}
	if (input.template === "webResource" && !target.replace(/^\$webresource:/i, "").trim())
		return "Pick the web resource to open.";
	return undefined;
}

/** The command a template gives a new button (no actions for "none", as before). */
export function templateCommand(id: string, input: TemplateInput): CommandDefinition {
	const command: CommandDefinition = { id, enableRules: [], displayRules: [], actions: [] };
	if (input.template === "none") return command;
	const name = input.target
		.trim()
		.replace(/^\$webresource:/i, "")
		.trim();
	const action: UrlAction = {
		kind: "url",
		address: input.template === "webResource" ? `$webresource:${name}` : input.target.trim(),
		params: input.passRecord ? recordParameters(input.location) : [],
	};
	command.actions = [action];
	// On a grid the record is the selected one: the button needs exactly one selected (it's hidden
	// otherwise, as Unified Interface hides a disabled command). A form always has its record.
	if (input.passRecord && input.location !== "Form" && input.location !== "Application")
		command.enableRules = [EXACTLY_ONE_SELECTED];
	return command;
}
