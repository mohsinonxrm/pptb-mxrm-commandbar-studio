/**
 * #341: choose the publisher (prefix) and the name of an upload. Dataverse's rules for the name,
 * checked live on CRM279420: hyphens are fine, a space is refused (0x8004F117).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { UploadAsDialog } from "@/components/modals/UploadAsDialog";
import { useSessionStore } from "@/store/sessionStore";
import {
	uploadNameProblem,
	defaultUploadPath,
	safeFileName,
	uploadFolder,
	uploadPathProblem,
	webResourceName,
} from "@/utils/webResourceName";
import type { Solution } from "@/types/solution";
import { getWebResources } from "@/services/dataverse/webResourceService";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("#341 web resource names", () => {
	it("offers a folder by type and a name Dataverse takes", () => {
		expect(uploadFolder("a.js")).toBe("scripts");
		expect(uploadFolder("a.SVG")).toBe("icons");
		expect(uploadFolder("a.bin")).toBe("webresources");
		expect(safeFileName("my script (1).js")).toBe("my_script_1_.js");
		expect(safeFileName("ok-name_v2.js")).toBe("ok-name_v2.js");
		expect(defaultUploadPath("my script.js")).toBe("scripts/my_script.js");
		expect(defaultUploadPath("logo.svg", "icons")).toBe("icons/logo.svg");
		expect(webResourceName("cbstest", "/scripts/a.js")).toBe("cbstest_/scripts/a.js");
	});

	it("says why a name won't do", () => {
		expect(uploadPathProblem("scripts/a.js")).toBeNull();
		expect(uploadPathProblem("scripts/my-file.v2.js")).toBeNull();
		expect(uploadPathProblem("")).toMatch(/name/);
		expect(uploadPathProblem("scripts/a b.js")).toMatch(/spaces/);
		expect(uploadPathProblem("scripts//a.js")).toMatch(/two slashes/);
		expect(uploadPathProblem("scripts/a.js/")).toMatch(/end with a slash/);
		expect(uploadPathProblem("scripts/ä.js")).toMatch(/letters, numbers/);
		expect(uploadPathProblem("pages/a.aspx")).toMatch(/\.aspx/);
		// The browser would resolve them: a reference would point elsewhere (review).
		expect(uploadPathProblem("scripts/../a.js")).toMatch(/\. or \.\./);
		expect(uploadPathProblem("./a.js")).toMatch(/\. or \.\./);
		const long = `scripts/${"a".repeat(260)}.js`;
		expect(uploadNameProblem(long, `cbstest_/${long}`)).toMatch(/256/);
	});
});

describe("#341 Upload as", () => {
	let container: HTMLDivElement;
	let root: Root;
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		(window as unknown as { dataverseAPI: unknown }).dataverseAPI = {
			queryData: vi.fn(async () => ({
				value: [
					{
						customizationprefix: "cbstest",
						friendlyname: "CBS Test",
						uniquename: "cbstestpublisher",
					},
					{
						customizationprefix: "new",
						friendlyname: "Default Publisher",
						uniquename: "Default",
					},
					{
						customizationprefix: "",
						friendlyname: "Microsoft",
						uniquename: "MicrosoftCorporation",
					},
				],
			})),
		};
		useSessionStore.setState({
			connectionUrl: `https://upload-as-${Math.random()}.crm.dynamics.com`,
			activeSolution: {
				id: "s1",
				uniqueName: "CBSLiveTest",
				friendlyName: "CBS Live Test",
				isManaged: false,
				publisherPrefix: "cbstest",
				publisherName: "CBS Test",
				publisherUniqueName: "cbstestpublisher",
			} as Solution,
		});
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		delete (window as unknown as { dataverseAPI?: unknown }).dataverseAPI;
		useSessionStore.setState({ activeSolution: null });
	});

	const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
	const render = (onUpload: (n: string) => void) =>
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<UploadAsDialog
						file={new File(["x"], "my script.js")}
						onCancel={() => {}}
						onUpload={onUpload}
					/>
				</FluentProvider>,
			),
		);
	const button = (text: string) =>
		[...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
	const input = () =>
		document.querySelector<HTMLInputElement>('[role="dialog"] input:not([type="file"])')!;
	const type = (v: string) =>
		act(() => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
				input(),
				v,
			);
			input().dispatchEvent(new Event("input", { bubbles: true }));
		});

	it("offers the working solution's publisher first, with a safe name, and uploads it", async () => {
		const onUpload = vi.fn();
		render(onUpload);
		await flush();
		expect(input().value).toBe("scripts/my_script.js");
		expect(document.body.textContent).toContain("cbstest_/scripts/my_script.js");
		act(() => button("Upload").click());
		expect(onUpload).toHaveBeenCalledWith("cbstest_/scripts/my_script.js");
	});

	it("takes another of the org's publishers, and a name you type", async () => {
		const onUpload = vi.fn();
		render(onUpload);
		await flush();
		const dropdown = document.querySelector<HTMLElement>('[role="dialog"] [role="combobox"]')!;
		act(() => dropdown.click());
		const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
		// Microsoft's publisher has no prefix: not offered.
		expect(options.map((o) => o.textContent)).toEqual([
			"CBS Test (cbstest_) — the working solution's",
			"Default Publisher (new_)",
		]);
		act(() => options[1].click());
		type("scripts/tools/helper.js");
		act(() => button("Upload").click());
		expect(onUpload).toHaveBeenCalledWith("new_/scripts/tools/helper.js");
	});

	it("won't upload a name Dataverse would refuse, and says why", async () => {
		const onUpload = vi.fn();
		render(onUpload);
		await flush();
		type("scripts/a b.js");
		expect(document.body.textContent).toContain("A name can't have spaces.");
		expect(button("Upload").disabled).toBe(true);
	});
});

describe("#341 every web resource is listed, not the first 5,000", () => {
	const row = (name: string, managed = false) => ({
		webresourceid: name,
		name,
		webresourcetype: 3,
		ismanaged: managed,
	});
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
	});
});

describe("#341 review", () => {
	let container: HTMLDivElement;
	let root: Root;
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		(window as unknown as { dataverseAPI: unknown }).dataverseAPI = {
			queryData: vi.fn(async () => ({
				value: [
					{ customizationprefix: "dup", friendlyname: "", uniquename: "first" },
					{ customizationprefix: "dup", friendlyname: "Second", uniquename: "second" },
				],
			})),
		};
		useSessionStore.setState({
			connectionUrl: `https://review-${Math.random()}.crm.dynamics.com`,
			activeSolution: {
				id: "s1",
				uniqueName: "S",
				friendlyName: "S",
				isManaged: false,
				publisherPrefix: "cbstest",
				publisherName: "CBS Test",
			} as Solution,
		});
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		delete (window as unknown as { dataverseAPI?: unknown }).dataverseAPI;
		useSessionStore.setState({ activeSolution: null });
	});
	const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));

	it("another connection while it's open cancels it: the file was picked for the one before", async () => {
		const onCancel = vi.fn();
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<UploadAsDialog
						file={new File(["x"], "a.js")}
						onCancel={onCancel}
						onUpload={() => {}}
					/>
				</FluentProvider>,
			),
		);
		await flush();
		expect(onCancel).not.toHaveBeenCalled();
		act(() => useSessionStore.setState({ connectionUrl: "https://other.crm.dynamics.com" }));
		expect(onCancel).toHaveBeenCalled();
	});

	it("one choice per prefix; an empty friendly name shows the unique name", async () => {
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<UploadAsDialog
						file={new File(["x"], "a.js")}
						onCancel={() => {}}
						onUpload={() => {}}
					/>
				</FluentProvider>,
			),
		);
		await flush();
		act(() =>
			document.querySelector<HTMLElement>('[role="dialog"] [role="combobox"]')!.click(),
		);
		const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
			(o) => o.textContent,
		);
		expect(options).toEqual(["CBS Test (cbstest_) — the working solution's", "first (dup_)"]);
	});
});
