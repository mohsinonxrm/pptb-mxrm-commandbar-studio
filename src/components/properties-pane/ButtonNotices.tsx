import { Button, Caption1, Link, makeStyles, tokens } from "@fluentui/react-components";
import { MessageSlot, type SlotMessage } from "@/components/shared/MessageSlot";
import { canCustomiseButton, useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useModernAppNames } from "@/hooks/useModernCommands";
import { describeOverride } from "@/services/modernCommands";
import {
	isReadOnlyControlKind,
	isUnrenderedInUci,
	UNRENDERED_IN_UCI_NOTE,
} from "@/utils/controlKinds";
import type { ClassicModernOverride } from "@/types/modernCommand";
import { overrideCarriesMenu } from "@/services/xmlGenerator";
import { groupControls } from "@/utils/ribbonMenu";
import type { ConflictEntry, RibbonButton, RibbonLocation } from "@/types/ribbon";

/**
 * The notices above a selected button's properties (#181): one slot instead of
 * up to three stacked bars that said the same thing (#184). Whose button it
 * is, with its actions first; then a modern command that replaces it.
 */

const useStyles = makeStyles({
	slot: { padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM} 0` },
	list: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalXXS },
});

interface ButtonNoticesProps {
	button: RibbonButton;
	location: RibbonLocation;
	tabId: string;
	groupId: string;
	overrides: ClassicModernOverride[];
	/** A menu item: the "not rendered" notice is for group controls only, as checked live (#37). */
	inMenu?: boolean;
}

export function ButtonNotices({
	button,
	location,
	tabId,
	groupId,
	overrides,
	inMenu,
}: ButtonNoticesProps) {
	const styles = useStyles();
	const customizeOobButton = useRibbonStore((s) => s.customizeOobButton);
	const customiseButton = useRibbonStore((s) => s.customiseButton);
	const conflicts = useRibbonStore((s) => s.conflicts);
	const hiddenOnModern = useRibbonStore(
		(s) =>
			!!s.commands
				.find((c) => c.id === button.commandId)
				?.displayRules.includes("Mscrm.HideOnModern"),
	);
	// The control as loaded: an override made this session changes the current one's origin.
	const loaded = useRibbonStore((s) =>
		s.baseline[location]?.tabs
			.flatMap((t) => t.groups.flatMap(groupControls))
			.find((b) => b.id === button.id),
	);
	const activeSolution = useSessionStore((s) => s.activeSolution);
	const sessionPrefix = useSessionStore((s) => s.publisherPrefix);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const appNames = useModernAppNames();
	const selectCommand = useModernCommandStore((s) => s.selectCommand);
	const canCustomise = canCustomiseButton(location, tabId, button);

	const messages: SlotMessage[] = [];

	// Whose button it is. Your own (unmanaged) buttons need no notice. A kind
	// shown read-only (#42) explains itself in its section and can't be
	// customised or overridden, so it only gets a managed solution's layers.
	const readOnly = isReadOnlyControlKind(button.kind);
	if (button.origin === "managed" || (button.origin === "oob" && !readOnly)) {
		const conflict = conflicts.find((c: ConflictEntry) => c.elementId === button.id);
		const solutionName = button.solutionName ?? conflict?.solutions[0]?.solutionName;
		const publisher = button.publisherName ?? conflict?.solutions[0]?.publisher;
		const title =
			button.origin === "oob"
				? "Out-of-the-box button"
				: `From the managed solution${solutionName ? ` ${solutionName}` : ""}${publisher ? ` by ${publisher}` : ""}`;
		const body = readOnly
			? undefined
			: "You can't edit it directly: customise a copy, or create an override, to change it.";
		const actions = (
			<>
				{!readOnly && canCustomise && (
					<Button
						size="small"
						onClick={() => {
							const prefix =
								activeSolution?.publisherPrefix?.trim() ||
								sessionPrefix?.trim() ||
								"new";
							const id = customiseButton(location, tabId, groupId, button.id, prefix);
							if (id) selectButtonInContext(location, tabId, groupId, id);
						}}
					>
						Customise button
					</Button>
				)}
				{!readOnly && (
					<Button
						size="small"
						onClick={() => customizeOobButton(location, tabId, groupId, button.id)}
					>
						Create override
					</Button>
				)}
			</>
		);
		messages.push({
			id: "provenance",
			intent: "info",
			title,
			body,
			dismissible: false,
			actions,
		});
	}

	// An override of a flyout or split button that isn't yours carries its whole menu (#112).
	if (!inMenu && loaded && overrideCarriesMenu(loaded)) {
		if (loaded.overridden && button.origin !== "unmanaged")
			messages.push({
				id: "menu-override",
				intent: "info",
				title: "Your customizations override this control",
				body: "Dynamics 365 shows your override in its place, menu included. Adding, editing or moving an item in its menu rewrites that override with the whole menu.",
				dismissible: false,
			});
		else if (button.origin === "unmanaged")
			messages.push({
				id: "menu-override",
				intent: "info",
				title: "Your override includes the menu",
				body: "Publishing writes this control with its whole menu, your edits included. The menu then stays as you publish it: later changes Microsoft or another solution makes to it won't show.",
				dismissible: false,
			});
	}

	// Microsoft's controls whose command has Mscrm.HideOnModern (Detect and Copy on grids) never
	// show in Unified Interface, so an override of one changes nothing there (#112). Your own
	// "classic only" buttons (#152) are left alone.
	if (hiddenOnModern && loaded && loaded.origin !== "unmanaged") {
		messages.push({
			id: "hide-on-modern",
			intent: "warning",
			title: "Not shown in Unified Interface",
			body: "Its command has Mscrm.HideOnModern, so Dynamics 365 doesn't draw it in Unified Interface. An override or edit won't be seen there.",
			dismissible: false,
		});
	}

	// A control Unified Interface doesn't draw (#37): valid XML nobody sees.
	if (isUnrenderedInUci(button.kind) && !inMenu) {
		messages.push({
			id: "uci-unrendered",
			intent: "warning",
			title: "Not rendered in Unified Interface",
			body: `${UNRENDERED_IN_UCI_NOTE} Hide it (or delete it, if it's your own), and use a button, flyout or split button instead.`,
			dismissible: false,
		});
	}

	// A migrated modern command that hides this button or renders in its place.
	if (overrides.length > 0) {
		const hidden = overrides.some((o) => o.effect === "hidden");
		messages.push({
			id: "modern-override",
			intent: hidden ? "warning" : "info",
			title: hidden ? "Hidden by a modern command" : "Shown as a modern command",
			dismissible: false,
			body: (
				<div className={styles.list}>
					{overrides.map((o) => (
						<span key={o.command.id}>
							{describeOverride(o, appNames)}.{" "}
							<Link inline onClick={() => selectCommand(o.command.id)}>
								View
							</Link>
						</span>
					))}
					<Caption1>
						Matched by the migrated command&apos;s unique name. Unified Interface may
						show the modern command instead of this button.
					</Caption1>
				</div>
			),
		});
	}

	if (messages.length === 0) return null;
	return <MessageSlot scope="properties" messages={messages} className={styles.slot} />;
}
