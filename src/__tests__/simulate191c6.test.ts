/**
 * #191 phase C6: Simulate side by side with the live pages (CRM279420, Sales Hub, 2026-11-27).
 * What the comparison found, pinned against the recordings.
 */
import { describe, it, expect } from "vitest";
import { parseRecordedRibbon } from "@/__fixtures__/uci-preview/load";
import { ribbonRules, simulateBar, standInVerdict } from "@/services/uciPreview/bar";
import { RECORDED_RULES } from "@/services/uciPreview/recordedRules";
import { fillEntityNames } from "@/services/uciPreview/labels";
import { mapAppActionRow, CLASSIC_RULES_NAV } from "@/services/modernCommands";
import { groupControls } from "@/utils/ribbonMenu";
import type { RibbonButton } from "@/types/ribbon";

const parsed = parseRecordedRibbon("contact");
const rules = ribbonRules(parsed);
const form = {
	location: "Form" as const,
	entity: "contact",
	formState: "Existing" as const,
	selectedCount: 0,
	privileges: "all" as const,
	recorded: RECORDED_RULES,
};
const control = (id: string): RibbonButton =>
	parsed.ribbon.tabs
		.flatMap((t) => t.groups.flatMap((g) => groupControls(g)))
		.find((b) => b.id === id)!;

/** Sales Hub's migrated Email a Link on the contact form, as its appaction row reads live. */
const emailALink = mapAppActionRow({
	appactionid: "3a16e283-883d-4807-9905-7b0cc5bc9d59",
	name: "Mscrm.Form.contact.SendSelected",
	uniquename: "msdyn_Mscrm.Form.contact.SendSelected!contact!0",
	buttonlabeltext: "Email a Link",
	context: 1,
	contextvalue: "contact",
	_contextentity_value: "608861bc-50a4-4c5f-a02c-21fe1943e2cf",
	location: 0,
	type: 0,
	sequence: 100100064,
	hidden: false,
	isdisabled: false,
	origin: 1,
	visibilitytype: 2,
	onclickeventtype: 2,
	[CLASSIC_RULES_NAV]: [
		{
			appactionruleid: "00000000-0000-0000-0000-000000000001",
			uniquename: "msdyn_Mscrm.OutlookRenderTypeWeb!1",
			type: 1,
		},
		{
			appactionruleid: "00000000-0000-0000-0000-000000000002",
			uniquename: "msdyn_Mscrm.FormStateNotNew!0",
			type: 0,
		},
	],
})!;

describe("#191 C6 a migrated command keeps the classic rules its migration dropped", () => {
	it("hides Email a Link on an existing contact form, as the live form and Command Checker do", () => {
		const button = control("Mscrm.Form.contact.SendSelected");
		expect(button).toBeDefined();
		const v = standInVerdict(button, emailALink, rules, form);
		expect(v.outcome).toBe(false);
		// The migrated command's own two rules pass; the classic CustomRule it dropped is False.
		const byId = new Map(v.rules.map((r) => [r.ruleId, r.outcome]));
		expect(byId.get("Mscrm.FormStateNotNew")).toBe(true);
		expect(byId.get("Mscrm.CollabNotEnabled")).toBe(false);
	});

	it("draws the bar without it", () => {
		const overrides = new Map([
			[
				"Mscrm.Form.contact.SendSelected",
				[
					{
						buttonId: "Mscrm.Form.contact.SendSelected",
						command: emailALink,
						effect: "replaced" as const,
					},
				],
			],
		]);
		const entry = simulateBar({ tabs: parsed.ribbon.tabs, overrides }, rules, form).find(
			(e) => e.id === "Mscrm.Form.contact.SendSelected",
		)!;
		expect(entry.verdict.outcome).toBe(false);
	});
});

describe("#191 C6 the entity's names in a migrated command's label", () => {
	it("fills Microsoft's placeholders as Unified Interface draws them", () => {
		const contact = { name: "Contact", plural: "Contacts" };
		// The contact sub-grid, live: "New Contact", "Add Existing Contact", "Export Contacts".
		expect(fillEntityNames("New {EntityLogicalNameMarker}", contact)).toBe("New Contact");
		expect(fillEntityNames("Add Existing {EntityLogicalNameMarker}", contact)).toBe(
			"Add Existing Contact",
		);
		expect(fillEntityNames("Export {EntityLogicalNameCollectionMarker}", contact)).toBe(
			"Export Contacts",
		);
		expect(fillEntityNames("Refresh", contact)).toBe("Refresh");
		// Without a plural, a label that takes one can't be filled.
		expect(
			fillEntityNames("Assign {EntityLogicalNameCollectionMarker}", { name: "Contact" }),
		).toBeUndefined();
	});
});
