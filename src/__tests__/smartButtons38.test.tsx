/**
 * #38 phase 1: smart-button templates. A new button's command can start with a ready-made Url
 * action: open a URL, or open a web resource, optionally passing the record.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { NewButtonModal } from "@/components/modals/NewButtonModal";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import { useUIStore } from "@/store/uiStore";
import { generateRibbonDiffXml } from "@/services/xmlGenerator";
import {
	EXACTLY_ONE_SELECTED,
	recordParameters,
	templateCommand,
	templateProblem,
	type TemplateInput,
} from "@/utils/smartButtons";
import type { RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const input = (over: Partial<TemplateInput>): TemplateInput => ({
	template: "url",
	target: "https://example.com/page",
	passRecord: false,
	location: "HomepageGrid",
	...over,
});

describe("#38 templates", () => {
	it("gives no action for None, as before", () => {
		expect(templateCommand("c", input({ template: "none" }))).toEqual({
			id: "c",
			enableRules: [],
			displayRules: [],
			actions: [],
		});
	});

	it("opens a URL, passing the selected record on a grid with one selected", () => {
		const cmd = templateCommand("c", input({ passRecord: true }));
		expect(cmd.actions).toEqual([
			{
				kind: "url",
				address: "https://example.com/page",
				params: recordParameters("HomepageGrid"),
			},
		]);
		expect(cmd.enableRules).toEqual([EXACTLY_ONE_SELECTED]);
		expect(recordParameters("HomepageGrid").map((p) => p.value)).toEqual([
			"FirstSelectedItemId",
			"SelectedEntityTypeName",
		]);
	});

	it("passes a form's own record, with no selection rule", () => {
		const cmd = templateCommand("c", input({ passRecord: true, location: "Form" }));
		expect(cmd.enableRules).toEqual([]);
		expect(recordParameters("Form").map((p) => p.value)).toEqual([
			"FirstPrimaryItemId",
			"PrimaryEntityTypeName",
		]);
	});

	it("opens a web resource by name, with or without the $webresource: prefix", () => {
		for (const target of ["new_/page.html", "$webresource:new_/page.html"]) {
			const cmd = templateCommand("c", input({ template: "webResource", target }));
			expect(cmd.actions[0]).toMatchObject({
				kind: "url",
				address: "$webresource:new_/page.html",
			});
		}
	});

	it("says what's missing or wrong", () => {
		expect(templateProblem(input({ target: "" }))).toMatch(/address/);
		expect(templateProblem(input({ target: "https://" }))).toMatch(/address/);
		expect(templateProblem(input({ target: "http://example.com" }))).toMatch(/https/);
		expect(templateProblem(input({ target: "/relative/page" }))).toBeUndefined();
		// "//host" is another host, and spaces must be encoded.
		expect(templateProblem(input({ target: "//other.example.com/x" }))).toMatch(/https/);
		expect(templateProblem(input({ target: "https://a b.example.com" }))).toMatch(/spaces/);
		expect(templateProblem(input({ template: "webResource", target: "" }))).toMatch(
			/web resource/,
		);
		expect(templateProblem(input({ template: "none", target: "" }))).toBeUndefined();
	});

	it("writes a Url action with named CrmParameters and the selection rule", () => {
		const def = (location: RibbonLocation, buttons = true): RibbonDefinition => ({
			location,
			entityLogicalName: "account",
			tabs: [
				{
					id: "T",
					label: "T",
					sequence: 10,
					tabDisplayRules: [],
					groups: [
						{
							id: "G",
							label: "G",
							sequence: 10,
							template: "Mscrm.Templates.Flexible2",
							buttons: buttons
								? [
										{
											id: "new.B",
											label: "B",
											kind: "button",
											sequence: 10,
											templateAlias: "o1",
											commandId: "new.C",
											hidden: false,
											oob: false,
											custom: true,
											managed: false,
										},
									]
								: [],
						},
					],
				},
			],
		});
		const command = templateCommand("new.C", input({ passRecord: true }));
		const xml = generateRibbonDiffXml({
			current: def("HomepageGrid"),
			baseline: def("HomepageGrid", false),
			commands: [command],
			enableRules: [],
			displayRules: [],
			locLabels: [],
			entityLogicalName: "account",
			location: "HomepageGrid",
		});
		const doc = new DOMParser().parseFromString(xml, "application/xml");
		const url = doc.querySelector('CommandDefinition[Id="new.C"] Actions > Url')!;
		expect(url.getAttribute("Address")).toBe("https://example.com/page");
		expect(
			[...url.querySelectorAll("CrmParameter")].map(
				(p) => `${p.getAttribute("Name")}=${p.getAttribute("Value")}`,
			),
		).toEqual(["id=FirstSelectedItemId", "typename=SelectedEntityTypeName"]);
		expect(
			doc.querySelector(
				`CommandDefinition[Id="new.C"] EnableRules > EnableRule[Id="${EXACTLY_ONE_SELECTED}"]`,
			),
		).not.toBeNull();
	});
});

describe("#38 the New button dialog", () => {
	let container: HTMLDivElement;
	let root: Root;
	const empty = (location: RibbonLocation): RibbonDefinition => ({
		location,
		entityLogicalName: location === "Application" ? "" : "account",
		tabs: [],
	});
	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		useRibbonStore.getState().loadWorkspace({
			ribbons: {
				HomepageGrid: {
					...empty("HomepageGrid"),
					tabs: [
						{
							id: "T",
							label: "T",
							sequence: 10,
							tabDisplayRules: [],
							groups: [
								{
									id: "G",
									label: "G",
									sequence: 10,
									template: "Mscrm.Templates.Flexible2",
									buttons: [],
								},
							],
						},
					],
				},
				SubGrid: empty("SubGrid"),
				Form: empty("Form"),
				Application: empty("Application"),
			},
			commands: [],
			displayRules: [],
			enableRules: [],
			locLabels: [],
		} as never);
		useSelectionStore.setState({ location: "HomepageGrid", tabId: "T" } as never);
		useSessionStore.setState({
			activeEntity: {
				metadataId: "m",
				logicalName: "account",
				displayName: "Account",
				isCustomEntity: false,
				isIntersect: false,
			},
		} as never);
		act(() => useUIStore.setState({ newButtonGroupId: "G", newButtonPlace: null } as never));
		act(() =>
			root.render(
				<FluentProvider theme={webLightTheme}>
					<NewButtonModal />
				</FluentProvider>,
			),
		);
	});
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		useUIStore.setState({ newButtonGroupId: null } as never);
	});
	const dialogButton = (text: string) =>
		[...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
			(b) => b.textContent?.trim() === text,
		)!;
	const selectByLabel = (label: string) =>
		[...document.querySelectorAll<HTMLSelectElement>('[role="dialog"] select')].find((s) =>
			s.closest(".fui-Field")?.textContent?.startsWith(label),
		)!;
	const setValue = (el: HTMLInputElement | HTMLSelectElement, value: string) =>
		act(() => {
			const proto =
				el instanceof HTMLSelectElement
					? HTMLSelectElement.prototype
					: HTMLInputElement.prototype;
			Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
			el.dispatchEvent(
				new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
			);
		});

	it("creates the button with an Open a URL action that passes the selected record", () => {
		setValue(selectByLabel("Action"), "url");
		// Create is blocked until there's an address.
		expect(dialogButton("Create button").disabled).toBe(true);
		const address = document.querySelector<HTMLInputElement>(
			'[role="dialog"] input[placeholder="https://"]',
		)!;
		setValue(address, "https://example.com/page");
		expect(dialogButton("Create button").disabled).toBe(false);
		act(() => dialogButton("Create button").click());
		const command = useRibbonStore.getState().commands.at(-1)!;
		expect(command.actions).toEqual([
			{
				kind: "url",
				address: "https://example.com/page",
				params: recordParameters("HomepageGrid"),
			},
		]);
		expect(command.enableRules).toEqual([EXACTLY_ONE_SELECTED]);
	});

	it("still creates an empty command with None", () => {
		act(() => dialogButton("Create button").click());
		expect(useRibbonStore.getState().commands.at(-1)!.actions).toEqual([]);
	});

	it("offers no template for a flyout, whose click only opens its menu", () => {
		setValue(selectByLabel("Action"), "url");
		setValue(selectByLabel("Kind"), "flyout");
		expect(selectByLabel("Action")).toBeUndefined();
		act(() => dialogButton("Create button").click());
		expect(useRibbonStore.getState().commands.at(-1)!.actions).toEqual([]);
	});

	it("starts afresh each time it opens", () => {
		setValue(selectByLabel("Action"), "url");
		const box = document.querySelector<HTMLInputElement>(
			'[role="dialog"] input[type=checkbox]',
		)!;
		act(() => box.click());
		// Cancelled, then opened again.
		act(() => useUIStore.setState({ newButtonGroupId: null } as never));
		act(() => useUIStore.setState({ newButtonGroupId: "G" } as never));
		expect(selectByLabel("Action").value).toBe("none");
		setValue(selectByLabel("Action"), "url");
		expect(
			document.querySelector<HTMLInputElement>('[role="dialog"] input[type=checkbox]')!
				.checked,
		).toBe(true);
	});
});
