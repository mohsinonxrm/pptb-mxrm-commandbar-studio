import type { Solution } from "@/types/solution";
import { useRuntimeLogStore } from "@/store/runtimeLogStore";
import { plural } from "@/utils/plural";

function getDataverseAPI() {
	return (window as Window & typeof globalThis).dataverseAPI!;
}

export async function fetchSolutions(): Promise<Solution[]> {
	const dataverseAPI = getDataverseAPI();
	useRuntimeLogStore.getState().logInfo("dataverse", "Loading solutions…");

	// Use raw queryData with $expand so we actually get the publisher record's
	// uniquename / customizationprefix / friendlyname back, not just the GUID.
	// PPTB's higher-level `getSolutions` wrapper doesn't expose $expand and
	// returns publisherid as an opaque string, which leaves us no way to know
	// the publisher's actual prefix — we'd fall back to "new" and Dataverse
	// would import everything under the default publisher.
	//
	// Filter:
	//   - `isvisible eq true` — matches maker.powerapps.com's behavior. Hides
	//     internal system solutions like the special "Active" layer that
	//     Dataverse uses to track unmanaged customizations org-wide. That
	//     solution has `isvisible=false`, doesn't appear in the maker portal,
	//     and isn't a user-editable target.
	//   - `uniquename ne 'Active'` — belt-and-suspenders in case some tenants
	//     leave the Active layer marked visible.
	//   - `uniquename ne 'Default'` — the system Default Solution is visible but
	//     isn't a solution a package can be imported into (#105). The Common
	//     Data Services Default Solution (`Cr…`) stays: it's a real target.
	const query =
		"solutions" +
		"?$select=solutionid,uniquename,friendlyname,version,ismanaged,versionnumber,isvisible" +
		"&$expand=publisherid($select=publisherid,uniquename,friendlyname,customizationprefix,customizationoptionvalueprefix)" +
		"&$filter=isvisible eq true and uniquename ne 'Active' and uniquename ne 'Default'" +
		"&$orderby=friendlyname asc";

	const result = await dataverseAPI.queryData(query);
	const records = (result.value as Array<Record<string, unknown>>) ?? [];

	const mapped: Solution[] = records.map((r) => {
		const publisher = (r["publisherid"] ?? {}) as {
			publisherid?: string;
			uniquename?: string;
			friendlyname?: string;
			customizationprefix?: string;
			customizationoptionvalueprefix?: number;
		};
		return {
			id: String(r["solutionid"] ?? ""),
			uniqueName: String(r["uniquename"] ?? ""),
			friendlyName: String(r["friendlyname"] ?? ""),
			version: String(r["version"] ?? ""),
			isManaged: Boolean(r["ismanaged"]),
			publisherId: publisher.publisherid ?? "",
			publisherUniqueName: publisher.uniquename ?? "",
			publisherName: publisher.friendlyname ?? "",
			publisherPrefix: publisher.customizationprefix ?? "",
			publisherOptionValuePrefix:
				typeof publisher.customizationoptionvalueprefix === "number"
					? publisher.customizationoptionvalueprefix
					: undefined,
			versionNumber: r["versionnumber"] as number | undefined,
		};
	});

	useRuntimeLogStore
		.getState()
		.logInfo("dataverse", `Loaded ${plural(mapped.length, "solution")}.`);
	// One-shot diagnostic — list the unmanaged solutions and their publisher
	// prefixes so the user can see exactly which prefix each solution will
	// import under before they pick one. Caps at 5 entries to avoid log spam
	// for tenants with many solutions.
	const unmanagedPreview = mapped.filter((s) => !s.isManaged).slice(0, 5);
	for (const sol of unmanagedPreview) {
		useRuntimeLogStore
			.getState()
			.logInfo(
				"dataverse",
				`  • "${sol.friendlyName || sol.uniqueName}" → prefix="${sol.publisherPrefix || "(empty)"}" ` +
					`(publisher: ${sol.publisherName || sol.publisherUniqueName || "(empty)"})`,
			);
	}
	return mapped;
}

/**
 * Returns the set of entity MetadataIds that are components of the given solution.
 * Used to filter the table picker so the user only sees tables that belong to the
 * active solution — matching Ribbon Workbench's required workflow (entity must be
 * a solutioncomponent before its ribbon can be customized and published).
 *
 * Component type 1 = Entity.
 * See https://learn.microsoft.com/en-us/power-apps/developer/data-platform/reference/entities/solutioncomponent
 */
export async function fetchSolutionEntityIds(solutionId: string): Promise<string[]> {
	if (!solutionId) return [];
	const dataverseAPI = getDataverseAPI();
	useRuntimeLogStore
		.getState()
		.logInfo("dataverse", `Loading solution entity components for ${solutionId}…`);
	const query =
		`solutioncomponents?$select=objectid` +
		`&$filter=_solutionid_value eq ${solutionId} and componenttype eq 1`;
	const result = await dataverseAPI.queryData(query);
	const rows = (result.value as Array<{ objectid: string }>) ?? [];
	const ids = rows.map((r) => r.objectid).filter(Boolean);
	useRuntimeLogStore
		.getState()
		.logInfo("dataverse", `Solution contains ${plural(ids.length, "entity component")}.`);
	return ids;
}

/**
 * Returns the GUIDs of any `ribboncustomization` records that are components
 * of the given solution (`componenttype = 50` per the MS docs solutioncomponent
 * enum). For typical user solutions this is empty until the user explicitly
 * does "Add Existing → Application Ribbons" in maker.powerapps.com.
 *
 * When this list is non-empty, the solution is *allowed* to publish
 * application-ribbon changes — and we must declare a `<RootComponent type=50 id=...>`
 * for each entry in the generated solution.xml or Dataverse rejects the import
 * with 0x8004803a "component of type 50 is not declared in the solution file
 * as a root component."
 */
export async function fetchSolutionRibbonComponentIds(solutionId: string): Promise<string[]> {
	if (!solutionId) return [];
	const dataverseAPI = getDataverseAPI();
	useRuntimeLogStore
		.getState()
		.logInfo("dataverse", `Loading solution ribbon components for ${solutionId}…`);
	const query =
		`solutioncomponents?$select=objectid` +
		`&$filter=_solutionid_value eq ${solutionId} and componenttype eq 50`;
	const result = await dataverseAPI.queryData(query);
	const rows = (result.value as Array<{ objectid: string }>) ?? [];
	const ids = rows.map((r) => r.objectid).filter(Boolean);
	useRuntimeLogStore
		.getState()
		.logInfo(
			"dataverse",
			`Solution contains ${plural(ids.length, "ribbon-customization component")}.`,
		);
	return ids;
}

/** A publisher whose prefix web resources can be named with (#341). */
export interface PublisherChoice {
	prefix: string;
	name: string;
	uniqueName: string;
}

/** Read once per connection: the org's writable publishers that have a prefix. */
const publishersByConnection = new Map<string, Promise<PublisherChoice[]>>();

/**
 * The org's publishers you can name an upload with (#341), by friendly name. Microsoft's own
 * (no customization prefix, or read-only) are left out. An empty list when they can't be read:
 * the working solution's publisher is still offered.
 */
export function fetchPublishers(connection: string): Promise<PublisherChoice[]> {
	const cached = publishersByConnection.get(connection);
	if (cached) return cached;
	// No host API (tests, a lost connection): the working solution's publisher is still offered.
	const read = Promise.resolve()
		.then(() =>
			getDataverseAPI().queryData(
				"publishers?$select=customizationprefix,friendlyname,uniquename&$filter=isreadonly eq false",
			),
		)
		.then((r) =>
			((r.value as Array<Record<string, unknown>>) ?? [])
				.map((p) => ({
					prefix: String(p["customizationprefix"] ?? "").trim(),
					name: String(p["friendlyname"] || p["uniquename"] || ""),
					uniqueName: String(p["uniquename"] ?? ""),
				}))
				// Prefixes needn't be unique in Dataverse: one choice per prefix names the same.
				.filter(
					(p, i, all) => p.prefix && all.findIndex((x) => x.prefix === p.prefix) === i,
				)
				.sort((a, b) => a.name.localeCompare(b.name)),
		)
		.catch(() => {
			publishersByConnection.delete(connection);
			return [];
		});
	publishersByConnection.set(connection, read);
	return read;
}
