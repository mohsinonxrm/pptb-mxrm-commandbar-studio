import {
	makeStyles,
	tokens,
	Text,
	Badge,
	Caption1,
	Subtitle2,
	Divider,
	Link,
	MessageBar,
	MessageBarBody,
} from "@fluentui/react-components";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useSessionStore } from "@/store/sessionStore";
import {
	useEffectiveModernCommands,
	useInModernSolution,
	useModernAppNames,
	useModernCommandsAt,
} from "@/hooks/useModernCommands";
import { useRibbonStore } from "@/store/ribbonStore";
import { groupIdOf, isPendingId } from "@/services/modernChanges";
import { describeFormula, describeModernCommand, layerLabel } from "@/services/modernCommands";
import { commandDesignerUrl, fetchEnvironmentId } from "@/services/dataverse/makerPortal";
import {
	draftOfCommand,
	emptyModernDraft,
	modernCustomisability,
	modernEditability,
	type ModernCommandDraft,
	nextModernSequence,
	overrideBlocker,
	writableLocationsFor,
} from "@/services/modernCommandDraft";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { useState } from "react";
import { Button } from "@fluentui/react-components";
import { AddRegular, DeleteRegular, EditRegular, CopyRegular } from "@fluentui/react-icons";
import type { ModernCommand } from "@/types/modernCommand";
import { WhyItShows } from "./WhyItShows";

const useStyles = makeStyles({
	root: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalS,
		padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
	},
	title: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalS,
		flexWrap: "wrap",
	},
	grid: {
		display: "grid",
		gridTemplateColumns: "max-content 1fr",
		columnGap: tokens.spacingHorizontalM,
		rowGap: tokens.spacingVerticalXS,
		alignItems: "baseline",
	},
	key: {
		color: tokens.colorNeutralForeground3,
		fontSize: tokens.fontSizeBase200,
	},
	value: {
		fontSize: tokens.fontSizeBase200,
		overflowWrap: "anywhere",
		minWidth: 0,
	},
	mono: {
		fontFamily: tokens.fontFamilyMonospace,
	},
	heading: { margin: 0, fontSize: tokens.fontSizeBase300 },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalXXS,
	},
});

function Row({ label, value, mono }: { label: string; value: string | undefined; mono?: boolean }) {
	const styles = useStyles();
	if (!value) return null;
	return (
		<>
			<Text className={styles.key}>{label}</Text>
			<Text className={`${styles.value} ${mono ? styles.mono : ""}`}>{value}</Text>
		</>
	);
}

/**
 * A Power Fx command (#211): its formulas live in the app's command component library, compiled by
 * Power Apps Studio, so CBS shows which functions it uses and links to where it's edited. It never
 * writes them.
 */
function PowerFxSection({ command, appName }: { command: ModernCommand; appName?: string }) {
	const styles = useStyles();
	const connection = useSessionStore((s) => s.connectionUrl);
	const [opening, setOpening] = useState(false);
	const [unreadable, setUnreadable] = useState(false);
	// Only where the host opens links (PPTB; not every host has it, #211 review).
	const canOpen = typeof window.toolboxAPI?.utils?.openInConnectionBrowser === "function";
	const formulas = [
		command.action === "formula"
			? { label: "OnSelect", value: describeFormula(command.onSelectFormula) }
			: null,
		command.visibility === "formula"
			? { label: "Visible", value: describeFormula(command.visibilityFormula) }
			: null,
	].filter((f): f is { label: string; value: string | undefined } => f !== null);
	const open = async () => {
		setOpening(true);
		setUnreadable(false);
		try {
			const env = await fetchEnvironmentId(connection);
			if (!env) {
				setUnreadable(true);
				return;
			}
			await window.toolboxAPI?.utils
				?.openInConnectionBrowser(
					commandDesignerUrl(env, command.appModuleId, connection),
					"primary",
				)
				.catch(() => undefined);
		} finally {
			setOpening(false);
		}
	};
	return (
		<>
			<Divider />
			<Text as="h3" weight="semibold" className={styles.heading}>
				Power Fx (edit in the command designer)
			</Text>
			<div className={styles.grid}>
				{formulas.map((f) => (
					<Row key={f.label} label={f.label} value={f.value ?? "Power Fx formula"} mono />
				))}
			</div>
			<Caption1>
				Its formulas are in the app&apos;s command component library, not on the command, so
				only the functions are shown. Command Bar Studio doesn&apos;t change Power Fx
				commands.
			</Caption1>
			{canOpen ? (
				<Caption1>
					<Link inline disabled={opening} onClick={() => void open()}>
						{command.appModuleId
							? `Open ${appName ?? "the app"} in the app designer`
							: "Open the environment's apps"}
					</Link>{" "}
					in the browser,{" "}
					{command.appModuleId
						? "then under Pages"
						: "then edit the app, and under Pages"}
					, open the entity&apos;s view and choose … › Edit command bar.
				</Caption1>
			) : (
				<Caption1>
					Edit it in the app&apos;s app designer in Power Apps: under Pages, open the
					entity&apos;s view and choose … › Edit command bar.
				</Caption1>
			)}
			{unreadable && (
				<Caption1>
					The environment couldn&apos;t be read, so the app designer can&apos;t be opened
					from here. Open the app in Power Apps instead.
				</Caption1>
			)}
		</>
	);
}

/** Read-only properties of a modern command (`appaction`, #32). */
export function ModernCommandProperties({
	command,
	items,
}: {
	command: ModernCommand;
	items: ModernCommand[];
}) {
	const styles = useStyles();
	const appNames = useModernAppNames();
	const selectCommand = useModernCommandStore((s) => s.selectCommand);
	const commands = useEffectiveModernCommands();
	const parent = command.parentId ? commands.find((c) => c.id === command.parentId) : undefined;
	const usesFormula = command.visibility === "formula" || command.action === "formula";
	const appFilter = useModernCommandStore((s) => s.appFilter);
	const openDialog = useModernCommandStore((s) => s.openDialog);
	const entityName = useSessionStore((s) => s.activeEntity?.displayName);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const stage = useRibbonStore((s) => s.stageModernChange);
	// Global commands this entity's command is shown instead of (#207).
	const location = useSelectionStore((s) => s.location);
	const { all, overriddenBy } = useModernCommandsAt(location);
	const overrides = all.filter(
		(c) =>
			overriddenBy.get(c.id)?.id === command.id &&
			!(c.parentId && overriddenBy.has(c.parentId)),
	);
	const solution = useSessionStore((s) => s.activeSolution);
	const solutionName = solution?.friendlyName;
	// In the solution, or will be once Publish writes the pending changes.
	const inSolution = useInModernSolution(command.id);
	const created = command.pending === "create";
	// What CBS can do with it (#208).
	const writable = !!solution && !solution.isManaged;
	const editability = modernEditability(command, inSolution, solutionName);
	const canEdit = writable && editability.editable;
	// Not a Power Fx command: its command component library would be left out (#211 review).
	const canAddToSolution =
		writable &&
		command.layer === "unmanaged" &&
		!inSolution &&
		command.type !== "group" &&
		!usesFormula;
	const canOverride =
		writable &&
		command.scope === "all" &&
		command.type === "button" &&
		!command.parentId &&
		overrideBlocker(command) === null &&
		writableLocationsFor(location).includes(command.location);
	// A menu's group and items join the solution with it.
	const withDescendants = (id: string): string[] => [
		id,
		...commands.filter((c) => c.parentId === id).flatMap((c) => withDescendants(c.id)),
	];
	const menuGroup =
		command.type === "dropdown" || command.type === "split"
			? commands.find((c) => c.parentId === command.id && c.type === "group")
			: undefined;
	const prefix = () => {
		const session = useSessionStore.getState();
		return session.activeSolution?.publisherPrefix ?? session.publisherPrefix;
	};
	const edit = () => {
		const { draft, parametersReadable } = draftOfCommand(command);
		openDialog({ kind: "edit", id: command.id, draft, parametersReadable });
	};
	// Microsoft's or another solution's command: customised in an Active layer over it (#209).
	const loaded = useModernCommandStore((s) => s.commands.find((c) => c.id === command.id));
	const canCustomise =
		writable && modernCustomisability(command).customisable && command.pending !== "revert";
	const migrated = command.origin !== "default";
	const customise = (patch?: Partial<ModernCommandDraft>) => {
		const original = loaded ? draftOfCommand(loaded).draft : undefined;
		const { draft, parametersReadable } = draftOfCommand(command);
		if (!patch) {
			openDialog({
				kind: "edit",
				id: command.id,
				draft,
				parametersReadable,
				customise: { original: original ?? draft, migrated },
			});
			return;
		}
		stage(
			{
				kind: "update",
				id: command.id,
				draft: { ...draft, ...patch },
				label: loaded?.label ?? command.label,
				version: loaded?.version,
				original: original ?? draft,
			},
			{ op: "Customise modern command", target: command.label },
		);
	};
	// Not a Power Fx command: CBS doesn't change those, a maker's layer included (#211 review).
	const canRevert =
		writable &&
		modernCustomisability(command).customisable &&
		command.pending !== "revert" &&
		(command.layer === "customised" || command.pending === "update");
	const revert = () =>
		stage(
			{
				kind: "revert",
				id: command.id,
				label: loaded?.label ?? command.label,
				version: loaded?.version,
				layered: loaded?.layer === "customised",
			},
			{ op: "Revert modern command", target: command.label },
		);
	const addItem = () => {
		// A menu without its group (a create elsewhere that stopped half way): saving the item
		// adds the group too.
		const groupId = menuGroup?.id ?? groupIdOf(command.id);
		const items = commands.filter((c) => c.parentId === groupId);
		openDialog({
			kind: "create",
			locations: [command.location],
			menu: command.label,
			...(menuGroup
				? {}
				: { needsGroup: { menuId: command.id, menu: draftOfCommand(command).draft } }),
			draft: {
				...emptyModernDraft({
					prefix: prefix(),
					location: command.location,
					sequence: items.length ? Math.max(...items.map((c) => c.sequence)) + 10 : 10,
					appModuleId: command.appModuleId,
					parentId: groupId,
					label: "New item",
				}),
				scope: command.scope,
			},
		});
	};
	const override = () => {
		const { draft } = draftOfCommand(command);
		openDialog({
			kind: "create",
			locations: [command.location],
			overrides: command.label,
			draft: {
				...draft,
				// Microsoft's entity commands carry the entity in the name, not the template.
				name: draft.name.replace(
					/\{!EntityLogicalName\}/gi,
					useSessionStore.getState().activeEntity?.logicalName ?? "",
				),
				scope: "entity",
				// A new command is on, whatever the global one is (#209 review).
				disabled: false,
				// Never wider than the global command: its app, else the app being viewed.
				appModuleId: command.appModuleId ?? (appFilter === "all" ? null : appFilter),
				parentId: null,
				sequence: command.sequence || nextModernSequence(commands, command.location),
			},
		});
	};

	return (
		<section className={styles.root} aria-label="Modern command properties">
			<div className={styles.title}>
				<Subtitle2>{command.label}</Subtitle2>
				<Badge appearance="tint" color="important">
					Modern
				</Badge>
				{command.layer !== "unmanaged" && (
					<Badge appearance="outline" color="informative">
						{command.layer === "customised" ? "Managed · customised" : "Managed"}
					</Badge>
				)}
				{command.pending && (
					<Badge appearance="filled" color="warning">
						{created
							? "New, unpublished"
							: command.pending === "revert"
								? "Revert, unpublished"
								: "Changed, unpublished"}
					</Badge>
				)}
				{inSolution && solutionName && (
					<Badge appearance="outline" color="success">
						In {solutionName}
					</Badge>
				)}
			</div>
			{canEdit ? (
				<MessageBar intent="info">
					<MessageBarBody>
						Changes to modern commands go out with Publish, with your ribbon changes.
						Unified Interface can take up to about 25 minutes to show them.
					</MessageBarBody>
				</MessageBar>
			) : canCustomise || command.pending === "revert" ? (
				<MessageBar intent="info">
					<MessageBarBody>
						{command.pending === "revert"
							? "Publish removes your layer over this managed command, and takes it out of your solution."
							: `It's a managed command. Customise puts your changes in a layer over it, in ${solutionName ?? "your solution"}, when you publish. Revert removes the layer again.`}{" "}
						Unified Interface can take up to about 25 minutes to show it.
					</MessageBarBody>
				</MessageBar>
			) : (
				<MessageBar intent="info">
					<MessageBarBody>
						This command is read-only here.{" "}
						{editability.editable
							? "Choose an unmanaged solution to change it."
							: editability.reason}
					</MessageBarBody>
				</MessageBar>
			)}
			{(canEdit || canAddToSolution || canOverride || canCustomise || canRevert) && (
				<div className={styles.title}>
					{canCustomise && (
						<Button size="small" icon={<EditRegular />} onClick={() => customise()}>
							Customise
						</Button>
					)}
					{canCustomise && (
						<Button size="small" onClick={() => customise({ hidden: !command.hidden })}>
							{command.hidden ? "Show" : "Hide"}
						</Button>
					)}
					{canCustomise && migrated && (
						<Button
							size="small"
							onClick={() => customise({ disabled: !command.disabled })}
						>
							{command.disabled ? "Use the modern command" : "Use the classic button"}
						</Button>
					)}
					{canRevert && (
						<Button size="small" onClick={revert}>
							Revert
						</Button>
					)}
					{canEdit && (
						<Button size="small" icon={<EditRegular />} onClick={edit}>
							Edit
						</Button>
					)}
					{canEdit && (command.type === "dropdown" || command.type === "split") && (
						<Button size="small" icon={<AddRegular />} onClick={addItem}>
							Add item
						</Button>
					)}
					{canEdit && (
						<Button
							size="small"
							icon={<DeleteRegular />}
							onClick={() => setConfirmDelete(true)}
						>
							Delete
						</Button>
					)}
					{canAddToSolution && (
						<Button
							size="small"
							onClick={() =>
								stage(
									{
										kind: "addToSolution",
										id: command.id,
										label: command.label,
										// A menu's group and items go with it.
										ids: withDescendants(command.id).filter(
											(id) => !isPendingId(id),
										),
									},
									{
										op: "Add modern command to the solution",
										target: command.label,
									},
								)
							}
						>
							Add to {solutionName}
						</Button>
					)}
					{canOverride && (
						<Button size="small" icon={<CopyRegular />} onClick={override}>
							Override for {entityName ?? "this entity"}
						</Button>
					)}
				</div>
			)}
			<ConfirmDialog
				open={confirmDelete}
				title={`Delete ${command.label}?`}
				confirmLabel="Delete command"
				destructive
				onCancel={() => setConfirmDelete(false)}
				onConfirm={() => {
					setConfirmDelete(false);
					stage(
						{
							kind: "delete",
							id: command.id,
							label: command.label,
							version: command.version,
							// Its group and items: pending changes to them go with it.
							inside: withDescendants(command.id)
								.slice(1)
								.filter((id) => !isPendingId(id)),
						},
						{ op: "Delete modern command", target: command.label },
					);
					useModernCommandStore.getState().selectCommand(null);
				}}
			>
				{created
					? "It's removed from your unpublished changes"
					: "Publish deletes it from Dataverse"}
				{items.length > 0 ? ", with its menu's items" : ""}. Undo brings it back until then.
			</ConfirmDialog>

			<Text as="h3" weight="semibold" className={styles.heading}>
				Why it shows here
			</Text>
			<WhyItShows target={{ kind: "modern", command, parent }} />
			<Divider />

			<div className={styles.grid}>
				{describeModernCommand(command, appNames).map((r) => (
					<Row key={r.label} label={r.label} value={r.value} />
				))}
				<Row label="Tooltip title" value={command.tooltipTitle} />
				<Row label="Tooltip text" value={command.tooltipDescription} />
				<Row label="Accessibility text" value={command.accessibilityText} />
				<Row
					label="Icon"
					value={
						command.fontIcon ?? command.iconWebResourceName ?? command.iconWebResourceId
					}
				/>
				<Row label="Group title" value={command.groupTitle} />
				<Row label="Name" value={command.name} />
				<Row label="Unique name" value={command.uniqueName} mono />
				<Row label="Id" value={command.id} mono />
			</div>

			{usesFormula && (
				<PowerFxSection
					command={command}
					appName={command.appModuleId ? appNames.get(command.appModuleId) : undefined}
				/>
			)}

			{overrides.length > 0 && (
				<>
					<Divider />
					<Text className={styles.key}>Overrides ({overrides.length})</Text>
					<Caption1>
						Unified Interface shows this command instead of the global command with the
						same name.
					</Caption1>
					<div className={styles.list}>
						{overrides.map((c) => (
							<Text key={c.id} className={styles.value}>
								{c.label} · {layerLabel(c)}
							</Text>
						))}
					</div>
				</>
			)}

			{parent && (
				<>
					<Divider />
					<Text className={styles.key}>Inside</Text>
					<Link onClick={() => selectCommand(parent.id)}>{parent.label}</Link>
				</>
			)}

			{items.length > 0 && (
				<>
					<Divider />
					<Text className={styles.key}>Items ({items.length})</Text>
					<div className={styles.list}>
						{items.map((c) => (
							<Link key={c.id} onClick={() => selectCommand(c.id)}>
								{c.label}
								{c.hidden ? " (hidden)" : ""}
							</Link>
						))}
					</div>
				</>
			)}

			{command.classicRules.length > 0 && (
				<>
					<Divider />
					<Text className={styles.key}>
						Classic rules ({command.classicRules.length})
					</Text>
					<div className={styles.list}>
						{command.classicRules.map((r) => (
							<Text key={r.id} className={`${styles.value} ${styles.mono}`}>
								{r.kind === "enable" ? "Enable" : "Display"}:{" "}
								{r.uniqueName ?? r.name}
							</Text>
						))}
					</div>
				</>
			)}
		</section>
	);
}
