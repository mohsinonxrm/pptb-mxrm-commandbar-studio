/**
 * #341 (1.0.1 backport): Browse… listed only the first 5,000 web resources. Dataverse returns
 * 5,000 rows a page, and an org with Dynamics 365 apps has tens of thousands, so the first page
 * ended at `cc_…` and a publisher's scripts named after it (`new_`, `msdyn_`) were never listed.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { getWebResources } from "@/services/dataverse/webResourceService";
import { useRuntimeLogStore } from "@/store/runtimeLogStore";

const row = (name: string, managed = false) => ({
	webresourceid: name,
	name,
	webresourcetype: 3,
	ismanaged: managed,
});

describe("#341 every web resource is listed, not the first 5,000", () => {
	beforeEach(() => useRuntimeLogStore.getState().clear());

	it("follows Dataverse's next pages, so names after cc_ are listed", async () => {
		const queries: string[] = [];
		const api = {
			queryData: vi.fn(async (q: string) => {
				queries.push(q);
				if (!q.includes("$skiptoken"))
					return {
						value: [row("cc_a.js", true)],
						"@odata.nextLink":
							"https://org.crm.dynamics.com/api/data/v9.2/webresourceset?$select=name&$skiptoken=p2",
					};
				return { value: [row("new_/scripts/mine.js")] };
			}),
		} as unknown as DataverseAPI.API;
		const list = await getWebResources(api);
		expect(list.map((w) => w.name)).toEqual(["cc_a.js", "new_/scripts/mine.js"]);
		// The next page is asked for by its relative path.
		expect(queries[1]).toBe("webresourceset?$select=name&$skiptoken=p2");
		expect(useRuntimeLogStore.getState().entries).toEqual([]);
	});

	it("Custom only is filtered by Dataverse", async () => {
		const queries: string[] = [];
		const api = {
			queryData: vi.fn(async (q: string) => {
				queries.push(q);
				return { value: [] };
			}),
		} as unknown as DataverseAPI.API;
		await getWebResources(api, "js", { customOnly: true });
		expect(queries[0]).toContain("$filter=webresourcetype eq 3 and ismanaged eq false");
		await getWebResources(api);
		expect(queries[1]).not.toContain("$filter");
	});

	it("stops at 40 pages and says so, rather than reading forever", async () => {
		let n = 0;
		const api = {
			queryData: vi.fn(async () => ({
				value: [row(`new_/p${++n}.js`)],
				"@odata.nextLink": `https://org.crm.dynamics.com/api/data/v9.2/webresourceset?$skiptoken=p${n + 1}`,
			})),
		} as unknown as DataverseAPI.API;
		const list = await getWebResources(api);
		expect(list).toHaveLength(40);
		expect(api.queryData).toHaveBeenCalledTimes(40);
		const warn = useRuntimeLogStore.getState().entries.filter((e) => e.level === "warn");
		expect(warn).toHaveLength(1);
		expect(warn[0].message).toContain("Listed the first 40 web resources");
	});

	it("keeps the pages already read when a later one fails, and says so", async () => {
		const api = {
			queryData: vi.fn(async (q: string) => {
				if (q.includes("$skiptoken")) throw new Error("Too many requests");
				return {
					value: [row("cc_a.js")],
					"@odata.nextLink":
						"https://org.crm.dynamics.com/api/data/v9.2/webresourceset?$skiptoken=p2",
				};
			}),
		} as unknown as DataverseAPI.API;
		const list = await getWebResources(api);
		expect(list.map((w) => w.name)).toEqual(["cc_a.js"]);
		const warn = useRuntimeLogStore.getState().entries.filter((e) => e.level === "warn");
		expect(warn[0]?.message).toBe(
			"Listed the first 1 web resources: page 2 failed (Too many requests). The rest aren't listed.",
		);
	});

	it("the first page failing is still an error: nothing was read", async () => {
		const api = {
			queryData: vi.fn(async () => {
				throw new Error("Unauthorized");
			}),
		} as unknown as DataverseAPI.API;
		await expect(getWebResources(api)).rejects.toThrow("Unauthorized");
	});

	it("stops and says so when the next page's link can't be read", async () => {
		const api = {
			queryData: vi.fn(async () => ({
				value: [row("cc_a.js")],
				"@odata.nextLink": "not-a-dataverse-link",
			})),
		} as unknown as DataverseAPI.API;
		const list = await getWebResources(api);
		expect(list).toHaveLength(1);
		const warn = useRuntimeLogStore.getState().entries.filter((e) => e.level === "warn");
		expect(warn[0]?.message).toContain("Dataverse's next page couldn't be read");
	});
});
