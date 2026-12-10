import { useState } from "react";
import { Button, Caption1, Link, makeStyles, tokens } from "@fluentui/react-components";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { MessageSlot, type SlotMessage } from "@/components/shared/MessageSlot";
import {
	canCustomiseButton,
	overrideControlChanged,
	scopeOf,
	useRibbonStore,
} from "@/store/ribbonStore";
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
	const removeOverride = useRibbonStore((s) => s.removeOverride);
	const keepOverride = useRibbonStore((s) => s.keepOverride);
	// Remove override (#324): pending, published (waiting for a reload), or neither.
	const overrideRemoval = useRibbonStore((s) =>
		s.reloadRequiredOverrideIds.includes(button.id)
			? "published"
			: s.removedOverrideIds[scopeOf(location)].includes(button.id)
				? "pending"
				: null,
	);
	const [confirmingRemove, setConfirmingRemove] = useState(false);
	// Any place of it in the scope moved or changed: Remove override discards that (#324).
	const changedSinceLoad = useRibbonStore((s) => overrideControlChanged(s, location, button.id));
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
	const canCustomise = canCustomiseButton(location, tabId, button) && !overrideRemoval;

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
		// Your layer already overrides it (#112): its override is what's edited, not a new one, and
		// Remove override is beside it (#350 review: "Create override" read as a second override).
		const overridden = !!loaded?.overridden;
		const body =
			readOnly || overrideRemoval
				? undefined
				: overridden
					? "Your customizations override it: edit the override to change it."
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
				{!readOnly && !overrideRemoval && (
					<Button
						size="small"
						onClick={() => customizeOobButton(location, tabId, groupId, button.id)}
					>
						{overridden ? "Edit override" : "Create override"}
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

	// Your layer overrides this control (#112), and Remove override takes it away again (#324).
	// One published this session has no known original yet: it waits for a reload.
	const carriesMenu = !inMenu && !!loaded && overrideCarriesMenu(loaded);
	if (overrideRemoval === "pending") {
		messages.push({
			id: "override",
			intent: "warning",
			title: "Override removed on publish",
			body: "Publishing removes your override, so the original control shows again. Until you reload the entity, this shows your override as it was loaded, and it can't be changed.",
			dismissible: false,
			actions: (
				<Button size="small" onClick={() => keepOverride(scopeOf(location), button.id)}>
					Keep override
				</Button>
			),
		});
	} else if (overrideRemoval === "published") {
		messages.push({
			id: "override",
			intent: "warning",
			title: "Override removed",
			body: "Your override was removed, so the original control shows. This still shows the override: reload the entity to see the original before changing it.",
			dismissible: false,
		});
	} else if (loaded?.overridden && loaded.origin === "unmanaged") {
		messages.push({
			id: "override",
			intent: "info",
			title: "Your customizations override this control",
			body: "You published this override in this session. To remove it, reload the entity first.",
			dismissible: false,
		});
	} else if (loaded?.overridden && !inMenu) {
		messages.push({
			id: "override",
			intent: "info",
			title: "Your customizations override this control",
			body:
				(carriesMenu
					? "Dynamics 365 shows your override in its place, menu included. Adding, editing or moving an item in its menu rewrites that override with the whole menu."
					: "Dynamics 365 shows your override in its place.") +
				" Remove override to show the original again.",
			dismissible: false,
			actions: (
				<Button
					size="small"
					onClick={() =>
						changedSinceLoad
							? setConfirmingRemove(true)
							: removeOverride(location, button.id)
					}
				>
					Remove override
				</Button>
			),
		});
	}

	// An override of a flyout or split button that isn't yours carries its whole menu (#112).
	if (carriesMenu && !loaded?.overridden) {
		if (button.origin === "unmanaged")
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
						Matched by the migrated command&apos;s name, which is this button&apos;s id.
						Unified Interface may show the modern command instead of this button. Hiding
						this button hides the modern command too. Whether its other changes (rules,
						an override) reach the modern command isn&apos;t known: check it in Unified
						Interface, or customise the modern command (View).
					</Caption1>
				</div>
			),
		});
	}

	if (messages.length === 0) return null;
	return (
		<>
			<MessageSlot scope="properties" messages={messages} className={styles.slot} />
			{confirmingRemove && (
				<ConfirmDialog
					open
					title="Discard unpublished changes?"
					confirmLabel="Remove override"
					destructive
					onConfirm={() => {
						removeOverride(location, button.id);
						setConfirmingRemove(false);
					}}
					onCancel={() => setConfirmingRemove(false)}
				>
					Removing the override discards your unpublished changes to{" "}
					<code>{button.id}</code>.
				</ConfirmDialog>
			)}
		</>
	);
}
