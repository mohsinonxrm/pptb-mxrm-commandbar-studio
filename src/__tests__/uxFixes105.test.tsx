/**
 * 1.0.0-beta.5 UX fixes: built-in glyphs on Dynamics 365's light bar take the bar's colour (dark
 * theme), labels naming another entity read as its name, a ⋯ menu opens at its row, and an
 * unhide is named on its own location.
 */
import { describe, it, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import { readablePlaceholders, setEntityNames } from "@/utils/displayText";
import { summarizePublish } from "@/services/publishSummary";
import { planScope } from "@/services/publishPlan";
import type { RibbonButton, RibbonDefinition } from "@/types/ribbon";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const button = (id: string, label: string): RibbonButton =>
	({
		id,
		label,
		kind: "button",
		sequence: 10,
		templateAlias: "o1",
		commandId: `${id}.Command`,
		hidden: false,
		oob: true,
		custom: false,
		managed: false,
	}) as RibbonButton;

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(() => {
	if (root) act(() => root!.unmount());
	container?.remove();
	root = null;
});

describe("1.0.0-beta.5 UX fixes", () => {
	it("a Fluent glyph on Dynamics 365's light bar takes the bar's colour, not the theme's", () => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() =>
			root!.render(
				<FluentProvider theme={webLightTheme}>
					<RibbonButtonIcon button={button("x", "X")} size={16} light />
				</FluentProvider>,
			),
		);
		expect(container.querySelector("svg")?.getAttribute("style")).toContain("color: inherit");
	});

	it("{!EntityDisplayName:task} reads as the entity's name", () => {
		setEntityNames((name) => (name === "cbs_thing" ? "Thing" : undefined));
		expect(readablePlaceholders("{!EntityDisplayName:cbs_thing}")).toBe("Thing");
		expect(readablePlaceholders("{!EntityDisplayName:task}")).toBe("Task");
		expect(readablePlaceholders("{!EntityDisplayName:phonecall}")).toBe("Phone Call");
		expect(readablePlaceholders("{!EntityDisplayName:other}")).toBe("other");
		expect(readablePlaceholders("New {!EntityDisplayName}")).toBe("New ‹entity name›");
	});

	it("an unhide is named on the location its id names", () => {
		const hidden = "Mscrm.HomepageGrid.contact.Hidden";
		// A sub-grid control with the same id: a hidden control isn't in its own location's ribbon.
		const sub: RibbonDefinition = {
			location: "SubGrid",
			entityLogicalName: "contact",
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
							template: "t",
							buttons: [button(hidden, "Hidden")],
						},
					],
				},
			],
		};
		const grid: RibbonDefinition = {
			location: "HomepageGrid",
			entityLogicalName: "contact",
			tabs: [],
		};
		const plan = {
			...planScope({
				locations: [{ current: grid, baseline: grid }],
				commands: [],
				baselineCommands: [],
				enableRules: [],
				baselineEnableRules: [],
				displayRules: [],
				baselineDisplayRules: [],
			}),
			unhiddenButtonIds: [hidden],
		};
		const rows = summarizePublish({
			locations: [
				{ current: grid, baseline: grid },
				{ current: sub, baseline: sub },
			],
			plan,
			baselineCommands: [],
			baselineEnableRuleIds: [],
			baselineDisplayRuleIds: [],
			buttonName: (b) => b.label,
			titleOf: (l) => l,
		});
		expect(rows.find((r) => r.kind === "show")?.detail).toBe("again on the main grid");
	});
});
