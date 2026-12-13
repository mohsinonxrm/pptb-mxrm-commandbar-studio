/**
 * #325 in the rule view: Uncustomise for a rule your layer has a copy of, read-only while it's
 * uncustomised, and Undo uncustomise.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { EditorDrawer } from "@/components/panels/EditorDrawer";
import { useRibbonStore } from "@/store/ribbonStore";
import { useUIStore } from "@/store/uiStore";
import type { CommandDefinition, RibbonDefinition, RibbonLocation } from "@/types/ribbon";

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no ResizeObserver; Fluent's MessageBar uses it for reflow.
if (typeof window.ResizeObserver === "undefined") {
	window.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
}

const T = "cbstest_ribbontest";
/** A platform rule your layer has a copy of. */
const COPY = "Mscrm.SelectionCountAtLeastOne";
/** A platform rule your layer doesn't have. */
const THEIRS = "Mscrm.Enabled";
const ribbon = (location: RibbonLocation): RibbonDefinition => ({
	location,
	entityLogicalName: T,
	tabs: [],
});

const store = () => useRibbonStore.getState();
const ui = () => useUIStore.getState();

let container: HTMLDivElement;
let root: Root;
const until = async (ready: () => boolean) => {
	for (let i = 0; i < 250 && !ready(); i++)
		await act(async () => new Promise((r) => setTimeout(r, 20)));
	expect(ready()).toBe(true);
};
const drawer = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const buttonNamed = (text: string) =>
	[...document.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
	);
const loaded = () => !!drawer() && !drawer().textContent?.includes("Loading…");
const steps = () => drawer().querySelector<HTMLFieldSetElement>("fieldset")!;

beforeEach(() => {
	store().loadWorkspace({
		ribbons: {
			HomepageGrid: ribbon("HomepageGrid"),
			SubGrid: ribbon("SubGrid"),
			Form: ribbon("Form"),
			Application: ribbon("Application"),
		},
		commands: [
			{
				id: "Mscrm.DeleteSelectedRecord",
				enableRules: [COPY, THEIRS],
				displayRules: [],
				actions: [],
			} as CommandDefinition,
		],
		displayRules: [],
		enableRules: [
			{ id: COPY, steps: [{ kind: "SelectionCountRule", minimum: 2 }] },
			{ id: THEIRS, steps: [{ kind: "FormStateRule", state: "Existing" }] },
		],
		locLabels: [],
		layers: {
			entity: {
				controlIds: [],
				containerIds: [],
				locLabelIds: [],
				hides: [],
				enableRuleIds: [COPY],
				displayRuleIds: [],
				ruleRefIds: { enable: [], display: [] },
			},
			application: null,
		},
	} as never);
	act(() => ui().closeEditor());
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
	act(() =>
		root.render(
			<FluentProvider theme={webLightTheme}>
				<EditorDrawer />
			</FluentProvider>,
		),
	);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	document.body.innerHTML = "";
});

describe("#325 the rule view", () => {
	it("offers Uncustomise for your layer's copy, is read-only while uncustomised, and undoes it", async () => {
		act(() => ui().openRuleEditor(COPY, "enable"));
		await until(loaded);
		expect(drawer().textContent).toContain("Customised in your layer");
		expect(drawer().textContent).toContain("This entity's layer has a copy of this rule");
		expect(steps().disabled).toBe(false);

		act(() => buttonNamed("Uncustomise")!.click());
		expect(store().uncustomisedRuleIds.entity.enable).toEqual([COPY]);
		await until(() => !!buttonNamed("Undo uncustomise"));
		expect(drawer().textContent).toContain("Uncustomised (unpublished)");
		expect(steps().disabled).toBe(true);
		expect(buttonNamed("Add step")).toBeUndefined();

		act(() => buttonNamed("Undo uncustomise")!.click());
		expect(store().uncustomisedRuleIds.entity.enable).toEqual([]);
		await until(() => !!buttonNamed("Uncustomise"));
		expect(steps().disabled).toBe(false);
	});

	it("asks before Uncustomise drops your unpublished changes to the rule", async () => {
		act(() =>
			store().upsertEnableRule({
				id: COPY,
				steps: [{ kind: "SelectionCountRule", minimum: 3 }],
			}),
		);
		act(() => ui().openRuleEditor(COPY, "enable"));
		await until(loaded);
		act(() => buttonNamed("Uncustomise")!.click());
		await until(() => !!document.body.textContent?.includes("Discard unpublished changes?"));
		expect(store().uncustomisedRuleIds.entity.enable).toEqual([]);
		const confirm = [
			...document.querySelectorAll<HTMLButtonElement>(
				'[role="alertdialog"] button, [role="dialog"] button',
			),
		]
			.filter((b) => b.textContent?.trim() === "Uncustomise")
			.at(-1)!;
		act(() => confirm.click());
		expect(store().uncustomisedRuleIds.entity.enable).toEqual([COPY]);
		expect(store().enableRules.find((r) => r.id === COPY)!.steps).toEqual([
			{ kind: "SelectionCountRule", minimum: 2 },
		]);
	});

	it("shows nothing for a rule that isn't in your layer and wasn't changed", async () => {
		act(() => ui().openRuleEditor(THEIRS, "enable"));
		await until(loaded);
		expect(buttonNamed("Uncustomise")).toBeUndefined();
		expect(drawer().textContent).not.toContain("Customised");
		// Editing it is what copies it into your layer.
		act(() =>
			store().upsertEnableRule({
				id: THEIRS,
				steps: [{ kind: "FormStateRule", state: "Create" }],
			}),
		);
		await until(() => !!buttonNamed("Discard changes"));
		expect(drawer().textContent).toContain("Customised (unpublished)");
	});
});
