/**
 * #115: the publish dialog also publishes other entities' drafts. Each ticked draft is loaded
 * afresh with the draft on top and published after the loaded entity, one import each; a
 * published draft is deleted, one that can't be published here keeps its draft and says why.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { parseRibbonXml } from "@/services/xmlParser";
import { emptyRibbonDiffParts } from "@/services/ribbonDiffMerge";
import { draftSavedAt, writeDraft } from "@/services/ribbonDraft";
import {
	DraftNotPublishableError,
	otherDrafts,
	prepareDraftPublish,
} from "@/services/draftPublish";
import { draftKeyFor } from "@/store/draftStore";
import { loadedState, useRibbonStore, type RibbonStoreState } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore } from "@/store/uiStore";
import { applyProvenanceToRibbons } from "@/utils/ribbonProvenance";
import type { EntityMetadata } from "@/types/entity";
import type { Solution } from "@/types/solution";
import type { RibbonButton, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

type FakeInput = {
	entity: { logicalName: string } | null;
	locations: { current: RibbonDefinition; baseline: RibbonDefinition }[];
	plan: { hasChanges: boolean };
	languageCode?: number;
};
const fake = vi.hoisted(() => ({
	published: [] as unknown[],
	/** The entity's ribbon as the server returns it now. */
	workspace: (() => undefined) as (name: string) => unknown,
	/** What the publish's verification says (none by default). */
	verification: undefined as unknown,
}));
vi.mock("@/services/dataverse/publishService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/publishService")>()),
	checkBeforePublish: vi.fn(async () => ({ findings: [], xml: "", changedKeys: [] })),
	publishRibbon: async (input: unknown) => {
		fake.published.push(input);
		return {
			elementCount: 1,
			preservedCount: 0,
			importJobId: "job",
			parts: emptyRibbonDiffParts(),
			changedKeys: [],
			verification: fake.verification,
		};
	},
	publishAllAsync: async () => ({ asyncOperationId: "op" }),
}));
vi.mock("@/services/dataverse/ribbonService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonService")>()),
	fetchRibbonWorkspace: async (name: string) => fake.workspace(name),
}));
vi.mock("@/services/dataverse/ribbonProvenanceService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonProvenanceService")>()),
	fetchRibbonProvenance: async () => new Map(),
}));
vi.mock("@/services/dataverse/ribbonLayerService", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/services/dataverse/ribbonLayerService")>()),
	fetchLayerSnapshot: vi.fn(async () => null),
}));
vi.mock("@/components/shared/MonacoEditor", () => ({ MonacoEditor: () => null }));

const T = "cbstest_ribbontest";
const A = "account";
const ORG = "https://contoso.crm.dynamics.com";
const xmlFor = (entity: string, editLabel = "Edit") => {
	const main = `Mscrm.HomepageGrid.${entity}.MainTab`;
	return `<RibbonDefinitions><RibbonDefinition><UI><Ribbon><Tabs>
  <Tab Id="${main}" Command="${main}" Sequence="10"><Groups Id="${main}.Groups">
    <Group Id="${main}.Management" Sequence="10" Template="Mscrm.Templates.Flexible2"><Controls Id="${main}.Management.Controls">
      <Button Id="Mscrm.HomepageGrid.${entity}.Edit" Command="Mscrm.EditSelectedRecord" Sequence="20" LabelText="${editLabel}" TemplateAlias="o1" />
    </Controls></Group>
  </Groups></Tab>
</Tabs></Ribbon></UI><CommandDefinitions>
  <CommandDefinition Id="Mscrm.EditSelectedRecord"><EnableRules/><DisplayRules/><Actions><JavaScriptFunction FunctionName="edit" Library="$webresource:lib.js"/></Actions></CommandDefinition>
</CommandDefinitions><RuleDefinitions><TabDisplayRules/><DisplayRules/><EnableRules/></RuleDefinitions></RibbonDefinition></RibbonDefinitions>`;
};
const empty = (location: RibbonLocation, entity: string): RibbonDefinition => ({
	location,
	entityLogicalName: entity,
	tabs: [],
});
/** What fetchRibbonWorkspace returns for `entity` (a fresh copy every call). */
const workspaceOf = (entity: string, editLabel = "Edit") => {
	const parsed = parseRibbonXml(xmlFor(entity, editLabel), "HomepageGrid", entity);
	return {
		ribbons: {
			HomepageGrid: parsed.ribbon,
			SubGrid: empty("SubGrid", entity),
			Form: empty("Form", entity),
			Application: {
				...empty("Application", ""),
				tabs: [
					{
						id: "Mscrm.AppTab",
						label: "Microsoft's",
						sequence: 10,
						tabDisplayRules: [],
						groups: [],
					},
				],
			},
		},
		commands: parsed.commands,
		displayRules: parsed.displayRules,
		enableRules: parsed.enableRules,
		locLabels: [],
		baseLanguageCode: 1033,
	};
};
const newButton = (id: string): RibbonButton =>
	({
		id,
		label: "Send to ERP",
		kind: "button",
		sequence: 30,
		templateAlias: "o1",
		commandId: "Mscrm.EditSelectedRecord",
		hidden: false,
		oob: false,
		custom: true,
		managed: false,
		origin: "unmanaged",
	}) as RibbonButton;
/**
 * `entity` as loaded, with a button added to `location` (or Microsoft's application tab renamed,
 * or nothing changed): what its draft holds.
 */
function saveDraft(
	entity: string,
	location: RibbonLocation | "renameAppTab" | "nothing" = "HomepageGrid",
) {
	const ws = workspaceOf(entity);
	applyProvenanceToRibbons(ws.ribbons, new Map(), new Set());
	const loaded = loadedState(ws);
	const ribbons = JSON.parse(JSON.stringify(loaded.ribbons)) as RibbonStoreState["ribbons"];
	if (location === "renameAppTab") ribbons.Application.tabs[0].label = "Renamed";
	else if (location === "nothing") {
		// as loaded
	} else if (location === "Application")
		ribbons.Application.tabs.push({
			id: "cbstest.AppTab",
			label: "App",
			sequence: 10,
			tabDisplayRules: [],
			groups: [],
		});
	else ribbons[location].tabs[0].groups[0].buttons.push(newButton(`cbstest.${entity}.Erp`));
	expect(writeDraft(draftKeyFor(entity), { ...loaded, ribbons })).not.toBeNull();
}

const entity = (logicalName: string, displayName: string): EntityMetadata =>
	({
		metadataId: logicalName,
		logicalName,
		schemaName: logicalName,
		displayName,
		isCustomEntity: false,
		isIntersect: false,
	}) as EntityMetadata;

let container: HTMLDivElement;
let root: Root;
const flush = async () => {
	for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const buttonNamed = (text: string | RegExp) =>
	[...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) =>
		typeof text === "string" ? b.textContent?.trim() === text : text.test(b.textContent ?? ""),
	);
const dialogText = () => document.querySelector('[role="dialog"]')?.textContent ?? "";
const draftBox = (name: string) =>
	[
		...document.querySelectorAll<HTMLInputElement>(
			'[aria-label="Other entities with unpublished changes"] input[type=checkbox]',
		),
	].find((b) => b.closest(".fui-Checkbox")?.textContent?.includes(`(${name})`));

async function openPublishDialog() {
	const { default: BulkPublishModal } = await import("@/components/modals/BulkPublishModal");
	act(() =>
		root.render(
			<FluentProvider theme={webLightTheme}>
				<BulkPublishModal />
			</FluentProvider>,
		),
	);
	act(() => useUIStore.setState({ bulkPublishOpen: true }));
	await flush();
}

/** The loaded entity, with or without a change of its own. */
function loadActive(withChange: boolean) {
	const ws = workspaceOf(T);
	useRibbonStore.getState().loadWorkspace(ws);
	if (withChange)
		useRibbonStore.getState().createButton({
			location: "HomepageGrid",
			tabId: `Mscrm.HomepageGrid.${T}.MainTab`,
			groupId: `Mscrm.HomepageGrid.${T}.MainTab.Management`,
			button: {
				id: "cbstest.New",
				label: "New one",
				kind: "button",
				templateAlias: "o1",
				commandId: "Mscrm.EditSelectedRecord",
				hidden: false,
				oob: false,
				custom: true,
				managed: false,
			},
		});
}

beforeEach(() => {
	localStorage.clear();
	fake.published = [];
	fake.workspace = (name) => workspaceOf(name);
	fake.verification = undefined;
	(window as unknown as { toolboxAPI: unknown }).toolboxAPI = {
		connections: {
			getConnection: async () => ({
				id: "c1",
				name: "Contoso",
				url: ORG,
				environment: "Dev",
			}),
		},
	};
	useSessionStore.setState({
		connectionUrl: ORG,
		activeSolution: {
			id: "s1",
			uniqueName: "CBSLiveTest",
			friendlyName: "CBS Live Test",
			version: "1.0.0.0",
			isManaged: false,
			publisherPrefix: "cbstest",
			publisherUniqueName: "cbstest",
			publisherName: "CBS Test",
		} as Solution,
		activeEntity: entity(T, "CBS Ribbon Test"),
		entities: [
			entity(T, "CBS Ribbon Test"),
			entity(A, "Account"),
			entity("contact", "Contact"),
		],
		solutionRibbonComponentIds: [],
		publisherPrefix: "cbstest",
	});
});

describe("#115 other entities' drafts", () => {
	it("lists the solution's other drafts, not the loaded entity's or entities without one", () => {
		saveDraft(A);
		saveDraft(T);
		const list = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		expect(list.map((d) => d.entity.logicalName)).toEqual([A]);
		expect(list[0].savedAt).toBe(draftSavedAt(draftKeyFor(A)));
	});

	it("rebuilds a draft over its fresh load, with the change to publish", async () => {
		saveDraft(A);
		const [draft] = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		const { state, plan } = await prepareDraftPublish(draft, ORG);
		expect(plan.hasChanges).toBe(true);
		expect(state.ribbons.HomepageGrid.tabs[0].groups[0].buttons.map((b) => b.id)).toContain(
			`cbstest.${A}.Erp`,
		);
		expect(state.baseline.HomepageGrid.tabs[0].groups[0].buttons).toHaveLength(1);
	});

	it("refuses a draft whose ribbon changed on the server, or that changes the application ribbon", async () => {
		saveDraft(A);
		const [draft] = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		fake.workspace = (name) => workspaceOf(name, "Edit it");
		await expect(prepareDraftPublish(draft, ORG)).rejects.toThrow(/changed on the server/);

		fake.workspace = (name) => workspaceOf(name);
		saveDraft(A, "Application");
		const [appDraft] = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		await expect(prepareDraftPublish(appDraft, ORG)).rejects.toThrow(DraftNotPublishableError);
		await expect(prepareDraftPublish(appDraft, ORG)).rejects.toThrow(/application ribbon/);
	});
});

describe("#115 review: drafts that must stay", () => {
	it("refuses an application-ribbon change that can't be published yet, keeping the draft", async () => {
		saveDraft(A, "renameAppTab");
		const [draft] = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		await expect(prepareDraftPublish(draft, ORG)).rejects.toThrow(/application ribbon/);
	});

	it("plans nothing for a draft that is as loaded", async () => {
		saveDraft(A, "nothing");
		const [draft] = otherDrafts(useSessionStore.getState().entities, T, draftKeyFor);
		expect((await prepareDraftPublish(draft, ORG)).plan.hasChanges).toBe(false);
	});
});

describe("#115 the publish dialog", () => {
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		document.body.innerHTML = "";
		useUIStore.setState({ bulkPublishOpen: false });
		delete (window as unknown as { toolboxAPI?: unknown }).toolboxAPI;
	});

	it("publishes a ticked draft after the loaded entity, and deletes it", async () => {
		saveDraft(A);
		loadActive(true);
		await openPublishDialog();
		expect(dialogText()).toContain("Other entities with unpublished changes");
		expect(draftBox("contact")).toBeUndefined();
		expect(buttonNamed("Publish 1 change")).toBeDefined();
		act(() => draftBox(A)!.click());
		await flush();
		const publish = buttonNamed("Publish 1 change and 1 entity's draft")!;
		expect(publish.disabled).toBe(false);
		act(() => publish.click());
		await flush();
		const inputs = fake.published as FakeInput[];
		expect(inputs.map((i) => i.entity?.logicalName)).toEqual([T, A]);
		const account = inputs[1];
		expect(account.plan.hasChanges).toBe(true);
		expect(account.languageCode).toBe(1033);
		expect(account.locations[0].current.tabs[0].groups[0].buttons.map((b) => b.id)).toContain(
			`cbstest.${A}.Erp`,
		);
		expect(draftSavedAt(draftKeyFor(A))).toBeNull();
		expect(dialogText()).toContain(
			"Published 1 change to CBS Ribbon Test, and 1 other entity's draft",
		);
	});

	it("publishes drafts alone when the loaded entity has nothing to publish", async () => {
		saveDraft(A);
		loadActive(false);
		await openPublishDialog();
		expect(dialogText()).toContain("To publish another entity's draft, tick it below.");
		expect(buttonNamed(/^Publish/)!.disabled).toBe(true);
		act(() => draftBox(A)!.click());
		await flush();
		expect(dialogText()).toContain("Publish other entities' drafts");
		act(() => buttonNamed("Publish 1 entity's draft")!.click());
		await flush();
		expect((fake.published as FakeInput[]).map((i) => i.entity?.logicalName)).toEqual([A]);
		expect(dialogText()).toContain("Published 1 entity's draft");
	});

	it("keeps a draft it can't publish here, and says why", async () => {
		saveDraft(A);
		loadActive(true);
		fake.workspace = (name) => (name === A ? workspaceOf(name, "Edit it") : workspaceOf(name));
		await openPublishDialog();
		act(() => draftBox(A)!.click());
		await flush();
		act(() => buttonNamed("Publish 1 change and 1 entity's draft")!.click());
		await flush();
		expect((fake.published as FakeInput[]).map((i) => i.entity?.logicalName)).toEqual([T]);
		expect(dialogText()).toContain("changed on the server since the draft was saved");
		expect(draftSavedAt(draftKeyFor(A))).not.toBeNull();
	});

	it("keeps the draft when the published layer doesn't match what was imported", async () => {
		saveDraft(A);
		loadActive(false);
		fake.verification = {
			ok: false,
			missing: ["customActions:cbstest.account.Erp.CustomAction"],
			unexpected: [],
			differing: [],
			message: "The published layer is missing 1 element.",
		};
		await openPublishDialog();
		act(() => draftBox(A)!.click());
		await flush();
		act(() => buttonNamed("Publish 1 entity's draft")!.click());
		await flush();
		expect((fake.published as FakeInput[]).map((i) => i.entity?.logicalName)).toEqual([A]);
		expect(draftSavedAt(draftKeyFor(A))).not.toBeNull();
		expect(dialogText()).toContain("The published layer is missing 1 element.");
	});

	it("removes a draft the server already has, without importing or counting it", async () => {
		saveDraft(A, "nothing");
		loadActive(false);
		await openPublishDialog();
		act(() => draftBox(A)!.click());
		await flush();
		act(() => buttonNamed("Publish 1 entity's draft")!.click());
		await flush();
		expect(fake.published).toEqual([]);
		expect(draftSavedAt(draftKeyFor(A))).toBeNull();
		expect(dialogText()).toContain("Nothing left to publish");
	});
});
