import recorded from "@/services/uciPreview/resourceLabels.json";

/**
 * Unified Interface's English text for `$Resources:` labels (#191), which Dataverse resolves and
 * the ribbon CBS loads doesn't carry: as recorded on CRM279420's command bars and Command
 * Checker (2026-10-29 and 2026-11-15). Generated from those fixtures by
 * `uciLabels191.test.ts`. An entity's name in a label is `{EntityDisplayName}`, its plural
 * `{EntityPluralDisplayName}`.
 */
const LABELS: Readonly<Record<string, string>> = recorded;

/** An entity's names, as a label takes them. */
export interface EntityNames {
	/** The display name ("Contact"). */
	name: string;
	/** The plural display name ("Contacts"), if known. */
	plural?: string;
}

/**
 * A label with the entity's names in place of its placeholders, or undefined where it takes a
 * plural that isn't known. Microsoft's migrated modern commands write them as
 * `{EntityLogicalNameMarker}` and `{EntityLogicalNameCollectionMarker}` ("New
 * {EntityLogicalNameMarker}", "Export {EntityLogicalNameCollectionMarker}"); Unified Interface
 * draws "New Contact" and "Export Contacts" (CRM279420, contact sub-grid, 2026-11-27).
 */
export function fillEntityNames(text: string, names: EntityNames): string | undefined {
	const plural = /\{(EntityLogicalNameCollectionMarker|EntityPluralDisplayName)\}/;
	if (plural.test(text) && !names.plural) return undefined;
	// Functions, so a name with "$&" or "$1" in it goes in as written.
	return text
		.replace(/\{(EntityLogicalNameMarker|EntityDisplayName)\}/g, () => names.name)
		.replace(new RegExp(plural.source, "g"), () => names.plural ?? "");
}

/**
 * A modern command's label as Unified Interface draws it, its placeholders filled; the display
 * name stands in for a plural that isn't known, rather than showing the placeholder.
 */
export function modernLabel(label: string, names: EntityNames): string {
	return fillEntityNames(label, { name: names.name, plural: names.plural ?? names.name })!;
}

/** The text Unified Interface shows for a `$Resources:` label, if it was recorded. */
export function uciLabel(token: string | undefined, names: EntityNames): string | undefined {
	const text = token ? LABELS[token] : undefined;
	return text === undefined ? undefined : fillEntityNames(text, names);
}
