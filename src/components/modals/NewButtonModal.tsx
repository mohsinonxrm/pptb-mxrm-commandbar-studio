import React, { useEffect, useState } from "react";
import {
	Button,
	Checkbox,
	Field,
	Input,
	MessageBar,
	MessageBarBody,
	Select,
	Text,
	makeStyles,
	tokens,
} from "@fluentui/react-components";
import { AppDialog } from "@/components/shared/AppDialog";
import { useUIStore } from "@/store/uiStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useRuntimeLogStore } from "@/store/runtimeLogStore";
import type { RibbonButton } from "@/types/ribbon";
import { groupControls } from "@/utils/ribbonMenu";
import { newButtonIds } from "@/utils/idGenerator";
import { newButtonBlockedReason } from "@/utils/globalTab";
import { templateCommand, templateProblem, type ButtonTemplate } from "@/utils/smartButtons";
import { webResourceBrowserCallbackRegistry } from "@/utils/webResourceBrowserCallback";

const useStyles = makeStyles({
	row: { display: "flex", gap: tokens.spacingHorizontalS },
	grow: { flexGrow: 1 },
});

export const NewButtonModal: React.FC = () => {
	const newButtonGroupId = useUIStore((s) => s.newButtonGroupId);
	const place = useUIStore((s) => s.newButtonPlace);
	const closeNewButton = useUIStore((s) => s.closeNewButton);
	const createButton = useRibbonStore((s) => s.createButton);
	const upsertCommand = useRibbonStore((s) => s.upsertCommand);
	const batch = useRibbonStore((s) => s.batch);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const sessionPublisherPrefix = useSessionStore((s) => s.publisherPrefix);
	const activeSolution = useSessionStore((s) => s.activeSolution);
	const activeLocation = useSelectionStore((s) => s.location);
	const selectedTabId = useSelectionStore((s) => s.tabId);
	const activeEntity = useSessionStore((s) => s.activeEntity);

	const isOpen = newButtonGroupId !== null;

	const styles = useStyles();
	const openWebResourceBrowser = useUIStore((s) => s.openWebResourceBrowser);
	const [label, setLabel] = useState("New button");
	const [kind, setKind] = useState<RibbonButton["kind"]>("button");
	// Smart-button templates (#38): the command's first action.
	const [template, setTemplate] = useState<ButtonTemplate>("none");
	const [target, setTarget] = useState("");
	const [passRecord, setPassRecord] = useState(true);
	// Each opening starts afresh: a cancelled dialog's choices don't carry over (#38 review).
	useEffect(() => {
		if (!isOpen) return;
		setLabel("New button");
		setKind("button");
		setTemplate("none");
		setTarget("");
		setPassRecord(true);
	}, [isOpen]);
	// A flyout's click opens its menu, so its command never runs an action: no template there.
	const templated = kind !== "flyout";
	const templateInput = {
		template: templated ? template : ("none" as const),
		target,
		passRecord: passRecord && activeLocation !== "Application",
		location: activeLocation ?? "HomepageGrid",
	};
	const problem = templateProblem(templateInput);

	const handleCreate = () => {
		if (!newButtonGroupId || !activeLocation) return;

		// Use the active solution's publisher prefix so generated IDs match
		// the solution we're publishing into. Fall back to the session-store
		// value (legacy), then to a sane default. The previous "new" hardcode
		// produced IDs like `new.account.MyButton.Button` that imported under
		// the wrong publisher in Dataverse.
		const prefix =
			activeSolution?.publisherPrefix?.trim() || sessionPublisherPrefix?.trim() || "new";
		const entityName = activeEntity?.logicalName ?? "global";
		// De-duplicate against everything already loaded (menu items included).
		const ribbons = useRibbonStore.getState().ribbons;
		const commands = useRibbonStore.getState().commands;
		const existingIds = new Set<string>(commands.map((c) => c.id));
		for (const r of Object.values(ribbons))
			for (const t of r.tabs)
				for (const g of t.groups) for (const b of groupControls(g)) existingIds.add(b.id);
		const { id, commandId } = newButtonIds(
			prefix,
			entityName,
			activeLocation,
			label,
			existingIds,
		);

		// Resolve the tab from the target group rather than trusting the
		// selection: after switching location the selected tab id can still
		// belong to the previous location, and createButton then silently
		// dropped the new button.
		const targetTabId =
			ribbons[activeLocation].tabs.find((t) =>
				t.groups.some((g) => g.id === newButtonGroupId),
			)?.id ?? selectedTabId;
		if (!ribbons[activeLocation].tabs.some((t) => t.id === targetTabId)) {
			useRuntimeLogStore
				.getState()
				.logError(
					"canvas",
					`Could not add the button: group ${newButtonGroupId} was not found.`,
				);
			closeNewButton();
			return;
		}

		// The button and its command are one undo step (#34).
		batch(() => {
			createButton({
				location: activeLocation,
				tabId: targetTabId,
				groupId: newButtonGroupId,
				button: {
					id,
					label,
					kind,
					// Without a place, the store puts it after the group's last button; with one
					// (Simulate's insert marker), the Sequence that draws it there.
					...(place?.sequence !== undefined ? { sequence: place.sequence } : {}),
					templateAlias: "o1",
					commandId,
					hidden: false,
					oob: false,
					custom: true,
					managed: false,
				},
			});

			// Also create a CommandDefinition for this button. Without it, the
			// published RibbonDiffXml references a command that doesn't exist
			// anywhere in the solution, and Unified Interface silently refuses
			// to render the button (this was the "publish succeeds but button
			// doesn't appear in CRM" bug). The command starts empty; the user
			// fills in actions / enable / display rules via the Command Editor
			// or the properties pane.
			// A template gives it its first action (#38); otherwise it starts empty.
			upsertCommand(templateCommand(commandId, templateInput));
		});

		// Select the newly-created button so it's immediately visible in the
		// canvas / properties pane and the user can confirm it landed.
		selectButtonInContext(activeLocation, targetTabId, newButtonGroupId, id);

		closeNewButton();
	};

	// The command palette and the Modern bar open this for any group (#166). The tab the
	// button goes in, as handleCreate resolves it.
	const groupTabId = useRibbonStore((s) =>
		newButtonGroupId && activeLocation
			? s.ribbons[activeLocation].tabs.find((t) =>
					t.groups.some((g) => g.id === newButtonGroupId),
				)?.id
			: undefined,
	);
	const blockedTabId = groupTabId ?? selectedTabId;
	const blocked =
		newButtonGroupId && activeLocation && blockedTabId
			? newButtonBlockedReason(activeLocation, blockedTabId, newButtonGroupId)
			: undefined;

	return (
		<AppDialog
			open={isOpen}
			onOpenChange={(o) => !o && closeNewButton()}
			size="small"
			title="New button"
			actions={
				<>
					<Button appearance="secondary" onClick={closeNewButton}>
						Cancel
					</Button>
					<Button
						appearance="primary"
						onClick={handleCreate}
						disabled={!label.trim() || !!blocked || !!problem}
					>
						Create button
					</Button>
				</>
			}
		>
			{blocked && (
				<MessageBar intent="warning">
					<MessageBarBody>{blocked}</MessageBarBody>
				</MessageBar>
			)}
			<Field
				label="Label"
				required
				hint="A command is created with it; edit it in the command editor."
			>
				<Input value={label} onChange={(_, d) => setLabel(d.value)} data-autofocus />
			</Field>
			{place && <Text size={200}>It goes {place.where}.</Text>}
			<Field label="Kind">
				<Select value={kind} onChange={(_, d) => setKind(d.value as RibbonButton["kind"])}>
					<option value="button">Button</option>
					<option value="flyout">Flyout</option>
					<option value="splitButton">Split button</option>
				</Select>
			</Field>
			{templated && (
				<Field
					label="Action"
					hint="What the button does. You can change it, or add more, in the command editor."
				>
					<Select
						value={template}
						onChange={(_, d) => {
							setTemplate(d.value as ButtonTemplate);
							setTarget("");
						}}
					>
						<option value="none">None yet</option>
						<option value="url">Open a URL</option>
						<option value="webResource">Open a web resource</option>
					</Select>
				</Field>
			)}
			{templated && template === "url" && (
				<Field
					label="Address"
					required
					validationState={target && problem ? "error" : "none"}
					validationMessage={target ? problem : undefined}
				>
					<Input
						value={target}
						onChange={(_, d) => setTarget(d.value)}
						placeholder="https://"
					/>
				</Field>
			)}
			{templated && template === "webResource" && (
				<Field label="Web resource" required>
					<div className={styles.row}>
						<Input
							className={styles.grow}
							value={target}
							onChange={(_, d) => setTarget(d.value)}
							placeholder="prefix_/page.html"
						/>
						<Button
							onClick={() => {
								webResourceBrowserCallbackRegistry.set((wr) => setTarget(wr.name));
								openWebResourceBrowser();
							}}
						>
							Browse…
						</Button>
					</div>
				</Field>
			)}
			{templated && template !== "none" && activeLocation !== "Application" && (
				<Checkbox
					label={
						activeLocation === "Form"
							? "Pass this record (id and typename)"
							: "Pass the selected record (id and typename); the button needs one selected"
					}
					checked={passRecord}
					onChange={(_, d) => setPassRecord(d.checked === true)}
				/>
			)}
		</AppDialog>
	);
};

export default NewButtonModal;
