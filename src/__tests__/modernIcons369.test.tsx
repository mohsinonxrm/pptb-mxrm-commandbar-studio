/**
 * #369: a modern command's icon can be an SVG web resource, chosen with the icon picker, written
 * as `IconWebResourceId` only when it changes, and drawn on the bar.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { ModernCommandDialog } from "@/components/modals/ModernCommandDialog";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useUIStore } from "@/store/uiStore";
import { mapAppActionRow } from "@/services/modernCommands";
import {
	appActionRecord,
	draftOfCommand,
	emptyModernDraft,
	sameCustomisation,
	type ModernCommandDraft,
} from "@/services/modernCommandDraft";
import {
	applyModernChanges,
	normalizeModernChanges,
	stageModernChange,
	type ModernChange,
} from "@/services/modernChanges";
import {
	createModernCommand,
	resolveIcon,
	updateModernCommand,
} from "@/services/dataverse/modernCommandWriteService";
import { iconPickerCallbackRegistry } from "@/utils/iconPickerCallback";
import { modernIconButton } from "@/utils/modernIconButton";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const ENTITY_MD = "6cae1298-78d2-f111-a05b-70a8a5afa3c5";
const ID = "11111111-1111-1111-1111-111111111111";
const ICON = "cbstest_/icons/approve.svg";
const ICON_ID = "22222222-2222-2222-2222-222222222222";
const BIND = "IconWebResourceId@odata.bind";

const row = (over: Record<string, unknown> = {}) => ({
	appactionid: ID,
	name: "cbstest.Approve",
	uniquename: "cbstest_Approve",
	buttonlabeltext: "Approve",
	context: 1,
	_contextentity_value: ENTITY_MD,
	contextvalue: "cbstest_ribbontest",
	location: 1,
	type: 0,
	sequence: 10,
	ismanaged: false,
	onclickeventtype: 0,
	...over,
});
const withIcon = (name = ICON) => ({
	_iconwebresourceid_value: ICON_ID,
	"_iconwebresourceid_value@OData.Community.Display.V1.FormattedValue": name,
});
const ctx = (iconWebResourceId: string | null = ICON_ID) => ({
	entityLogicalName: "cbstest_ribbontest",
	entityMetadataId: ENTITY_MD,
	webResourceId: null,
	iconWebResourceId,
});
const draftOf = (over: Record<string, unknown> = {}) =>
	draftOfCommand(mapAppActionRow(row(over))!).draft;

describe("#369 the icon in the record", () => {
	it("reads a command's icon web resource into its draft, and a change of it is a change", () => {
		const d = draftOf(withIcon());
		expect(d.iconWebResource).toBe(ICON);
		expect(sameCustomisation(d, { ...d, iconWebResource: "" })).toBe(false);
		expect(sameCustomisation(d, { ...d })).toBe(true);
	});

	it("binds a new command's icon, and sends nothing without one", () => {
		const d: ModernCommandDraft = { ...draftOf(), iconWebResource: ICON };
		expect(appActionRecord(d, ctx(), { create: true, uniqueName: "u" })[BIND]).toBe(
			`/webresourceset(${ICON_ID})`,
		);
		const none = appActionRecord(draftOf(), ctx(null), { create: true, uniqueName: "u" });
		expect(BIND in none).toBe(false);
	});

	it("writes an update's icon only when it changed, and clears only one that was there", () => {
		const d = draftOf();
		const rec = (iconWebResource: string, iconWas?: string, id: string | null = ICON_ID) =>
			appActionRecord({ ...d, iconWebResource }, ctx(id), { create: false, iconWas });
		expect(BIND in rec(ICON, ICON)).toBe(false);
		expect(rec("cbstest_/icons/other.svg", ICON)[BIND]).toBe(`/webresourceset(${ICON_ID})`);
		expect(rec(ICON, undefined)[BIND]).toBe(`/webresourceset(${ICON_ID})`);
		expect(rec("", ICON, null)[BIND]).toBeNull();
		// Not knowing what the row has, an update never clears it.
		expect(BIND in rec("", undefined, null)).toBe(false);
		expect(BIND in rec("", "", null)).toBe(false);
	});

	it("puts a customisation's icon in the layer only when it changes", () => {
		const original = draftOf({ ...withIcon(), ismanaged: true });
		const rec = (iconWebResource: string, id: string | null) =>
			appActionRecord({ ...original, iconWebResource }, ctx(id), {
				create: false,
				original,
			});
		expect(rec(ICON, ICON_ID)).toEqual({});
		expect(rec("cbstest_/icons/other.svg", "33333333-3333-3333-3333-333333333333")).toEqual({
			[BIND]: "/webresourceset(33333333-3333-3333-3333-333333333333)",
		});
		expect(rec("", null)).toEqual({ [BIND]: null });
	});
});

describe("#369 staged changes", () => {
	it("keeps the icon as loaded when a second edit is folded into the first", () => {
		const d = draftOf(withIcon());
		const first: ModernChange = {
			kind: "update",
			id: ID,
			draft: { ...d, iconWebResource: "cbstest_/icons/b.svg" },
			label: "Approve",
			iconWas: ICON,
		};
		const second: ModernChange = {
			kind: "update",
			id: ID,
			draft: { ...d, iconWebResource: "cbstest_/icons/b.svg", label: "OK" },
			label: "Approve",
			// What the dialog saw: the first edit already applied.
			iconWas: "cbstest_/icons/b.svg",
		};
		const list = stageModernChange(stageModernChange([], first), second);
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({ kind: "update", iconWas: ICON });
	});

	it("shows the pending icon on the command, and none on a menu's group", () => {
		const cmd = mapAppActionRow(row(withIcon()))!;
		const [shown] = applyModernChanges(
			[cmd],
			[
				{
					kind: "update",
					id: ID,
					draft: {
						...draftOfCommand(cmd).draft,
						iconWebResource: "cbstest_/icons/b.svg",
					},
					label: "Approve",
					iconWas: ICON,
				},
			],
			{ logicalName: "cbstest_ribbontest", metadataId: ENTITY_MD },
		);
		expect(shown.iconWebResourceName).toBe("cbstest_/icons/b.svg");
		// Another web resource: the old id isn't kept with the new name.
		expect(shown.iconWebResourceId).toBeUndefined();
		const menu: ModernChange = {
			kind: "create",
			id: "new:menu",
			draft: {
				...emptyModernDraft({
					prefix: "cbstest",
					location: 1,
					sequence: 10,
					appModuleId: null,
				}),
				label: "Menu",
				type: "dropdown",
				iconWebResource: ICON,
			},
		};
		const created = applyModernChanges([], [menu], {
			logicalName: "cbstest_ribbontest",
			metadataId: ENTITY_MD,
		});
		expect(created.find((c) => c.type === "dropdown")?.iconWebResourceName).toBe(ICON);
		expect(created.find((c) => c.type === "group")?.iconWebResourceName).toBeUndefined();
	});
});

describe("#369 the writer", () => {
	const update = vi.fn();
	const create = vi.fn();
	const execute = vi.fn();
	const queryData = vi.fn();
	const guard = vi.fn();
	const target = {
		entityLogicalName: "cbstest_ribbontest",
		entityMetadataId: ENTITY_MD,
		solutionUniqueName: "CBSLiveTest",
		publisherPrefix: "cbstest",
		connection: "https://c369.example",
	};
	const webResources: Record<string, { id: string; type: number }> = {
		[ICON]: { id: ICON_ID, type: 11 },
		"cbstest_/icons/b.png": { id: "44444444-4444-4444-4444-444444444444", type: 5 },
		"cbstest_/scripts/a.js": { id: "55555555-5555-5555-5555-555555555555", type: 3 },
	};
	beforeEach(() => {
		for (const f of [update, create, execute, queryData, guard]) f.mockReset();
		guard.mockResolvedValue(undefined);
		update.mockResolvedValue(undefined);
		create.mockResolvedValue({ id: ID });
		execute.mockResolvedValue({});
		queryData.mockImplementation((url: string) => {
			if (url.startsWith("solutioncomponentdefinitions"))
				return Promise.resolve({
					value: [{ primaryentityname: "appaction", solutioncomponenttype: 10348 }],
				});
			if (url.startsWith("webresourceset")) {
				const name = /name eq '([^']+)'/.exec(url)?.[1] ?? "";
				const wr = webResources[name];
				return Promise.resolve({
					value: wr ? [{ webresourceid: wr.id, name, webresourcetype: wr.type }] : [],
				});
			}
			return Promise.resolve({ value: [] });
		});
		(window as { dataverseAPI?: unknown }).dataverseAPI = {
			update,
			create,
			execute,
			queryData,
		};
	});
	afterEach(() => {
		delete (window as { dataverseAPI?: unknown }).dataverseAPI;
	});

	it("takes an image web resource as an icon, and refuses a script or a missing one", async () => {
		await expect(resolveIcon(ICON)).resolves.toBe(ICON_ID);
		await expect(resolveIcon(`$webresource:${ICON}`)).resolves.toBe(ICON_ID);
		await expect(resolveIcon("cbstest_/icons/b.png")).resolves.toBe(
			"44444444-4444-4444-4444-444444444444",
		);
		await expect(resolveIcon("cbstest_/scripts/a.js")).rejects.toThrow(
			"isn't an image web resource",
		);
		await expect(resolveIcon("cbstest_/icons/gone.svg")).rejects.toThrow(
			"There's no web resource named cbstest_/icons/gone.svg.",
		);
		await expect(resolveIcon("  ")).resolves.toBeNull();
	});

	it("creates a command with its icon bound", async () => {
		const result = await createModernCommand(
			{ ...draftOf(), iconWebResource: ICON },
			target,
			guard,
		);
		expect(result.ok).toBe(true);
		expect(create.mock.calls[0][1][BIND]).toBe(`/webresourceset(${ICON_ID})`);
	});

	it("doesn't look the icon up or write it when an update keeps it", async () => {
		const d = draftOf(withIcon());
		await updateModernCommand(ID, { ...d, label: "OK" }, target, guard, undefined, ICON);
		expect(BIND in update.mock.calls[0][2]).toBe(false);
		expect(queryData.mock.calls.some((c) => String(c[0]).startsWith("webresourceset"))).toBe(
			false,
		);
	});

	it("clears an icon that was removed, and refuses one that isn't an image", async () => {
		const d = draftOf(withIcon());
		await updateModernCommand(
			ID,
			{ ...d, iconWebResource: "" },
			target,
			guard,
			undefined,
			ICON,
		);
		expect(update.mock.calls[0][2][BIND]).toBeNull();
		const bad = await updateModernCommand(
			ID,
			{ ...d, iconWebResource: "cbstest_/scripts/a.js" },
			target,
			guard,
			undefined,
			ICON,
		);
		expect(bad).toMatchObject({ ok: false });
		expect(update).toHaveBeenCalledTimes(1);
	});
});

describe("#369 the icon on the bar", () => {
	it("draws the web resource, else the font icon's glyph", () => {
		expect(modernIconButton(ICON)).toMatchObject({
			image16: `$webresource:${ICON}`,
			image32: `$webresource:${ICON}`,
		});
		expect(modernIconButton(undefined, "$clientsvg:Add").icon).toBe("Add");
		expect(modernIconButton(undefined, "Send").icon).toBe("Send");
		expect(modernIconButton(undefined, "$webresource:x.svg").icon).toBeUndefined();
		expect(modernIconButton().image16).toBeUndefined();
	});
});

describe("#369 choosing the icon in the dialog", () => {
	let container: HTMLDivElement;
	let root: Root;
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		useUIStore.setState({ iconPickerOpen: false });
		iconPickerCallbackRegistry.clear();
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		act(() => useModernCommandStore.getState().closeDialog());
		iconPickerCallbackRegistry.clear();
	});
	const button = (text: string) =>
		[...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

	it("opens the icon picker, takes the SVG it hands back in place of the font icon, and removes it", () => {
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<ModernCommandDialog />
				</FluentProvider>,
			),
		);
		act(() =>
			useModernCommandStore.getState().openDialog({
				kind: "create",
				locations: [1],
				draft: {
					...emptyModernDraft({
						prefix: "cbstest",
						location: 1,
						sequence: 10,
						appModuleId: null,
					}),
					fontIcon: "$clientsvg:Add",
				},
			}),
		);
		const font = document.querySelector('input[aria-label="Font icon"]') as HTMLInputElement;
		expect(font.value).toBe("$clientsvg:Add");
		act(() => button("Choose SVG…")!.click());
		expect(useUIStore.getState().iconPickerOpen).toBe(true);
		expect(iconPickerCallbackRegistry.hasPending()).toBe(true);
		// What the picker does once an SVG is chosen.
		act(() => iconPickerCallbackRegistry.invoke(ICON));
		expect(document.body.textContent).toContain(ICON);
		expect(document.querySelector('input[aria-label="Font icon"]')).toBeNull();
		expect(button("Change…")).toBeTruthy();
		act(() => button("Remove")!.click());
		const after = document.querySelector('input[aria-label="Font icon"]') as HTMLInputElement;
		// The font icon was cleared when the SVG was chosen.
		expect(after.value).toBe("");
		expect(document.body.textContent).not.toContain(ICON);
	});
});

describe("#369 review", () => {
	it("a second edit keeps 'no icon' as loaded, so the first edit's icon is still written", () => {
		const d = draftOf();
		const first: ModernChange = {
			kind: "update",
			id: ID,
			draft: { ...d, iconWebResource: ICON },
			label: "Approve",
			iconWas: "",
		};
		const second: ModernChange = {
			kind: "update",
			id: ID,
			draft: { ...d, iconWebResource: ICON, tooltipTitle: "Approve it" },
			label: "Approve",
			iconWas: "",
		};
		const [folded] = stageModernChange(stageModernChange([], first), second);
		expect(folded).toMatchObject({ iconWas: "" });
		const record = appActionRecord(
			(folded as Extract<ModernChange, { kind: "update" }>).draft,
			ctx(),
			{ create: false, iconWas: "" },
		);
		expect(record[BIND]).toBe(`/webresourceset(${ICON_ID})`);
	});

	it("a draft saved before #369 restores without an icon instead of breaking", () => {
		const legacy = (d: ModernCommandDraft) => {
			const { iconWebResource: _drop, ...rest } = d;
			void _drop;
			return rest as ModernCommandDraft;
		};
		const cmd = mapAppActionRow(row())!;
		const old: ModernChange[] = [
			{
				kind: "update",
				id: ID,
				draft: legacy({ ...draftOfCommand(cmd).draft, label: "OK" }),
				label: "Approve",
			},
			{
				kind: "create",
				id: "new:a",
				draft: legacy({
					...emptyModernDraft({
						prefix: "cbstest",
						location: 1,
						sequence: 10,
						appModuleId: null,
					}),
					label: "A",
				}),
			},
		];
		// Read as no icon even without normalising…
		expect(() =>
			applyModernChanges([cmd], old, {
				logicalName: "cbstest_ribbontest",
				metadataId: ENTITY_MD,
			}),
		).not.toThrow();
		// …and restored with the field filled in.
		const fixed = normalizeModernChanges(old);
		for (const c of fixed)
			if (c.kind === "create" || c.kind === "update")
				expect(c.draft.iconWebResource).toBe("");
	});
});
