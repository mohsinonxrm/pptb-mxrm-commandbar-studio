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
	reloadModernCommands,
	useModernAppNames,
	useModernCommandsAt,
	type ModernReloadUntil,
} from "@/hooks/useModernCommands";
import { describeModernCommand, layerLabel } from "@/services/modernCommands";
import {
	draftOfCommand,
	emptyModernDraft,
	modernEditability,
	nextModernSequence,
	overrideBlocker,
	writableLocationsFor,
} from "@/services/modernCommandDraft";
import {
	addModernCommandToSolution,
	createMenuGroup,
	deleteModernCommand,
} from "@/services/dataverse/modernCommandWriteService";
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
	const parent = useModernCommandStore((s) =>
		command.parentId ? s.commands.find((c) => c.id === command.parentId) : undefined,
	);
	const usesFormula = command.visibility === "formula" || command.action === "formula";
	const commands = useModernCommandStore((s) => s.commands);
	const appFilter = useModernCommandStore((s) => s.appFilter);
	const openDialog = useModernCommandStore((s) => s.openDialog);
	const entityName = useSessionStore((s) => s.activeEntity?.displayName);
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [busy, setBusy] = useState(false);
	const [writeError, setWriteError] = useState<string | null>(null);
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
	const solutionKey = useSessionStore((s) => `${s.connectionUrl}|${s.activeSolution?.id ?? ""}`);
	// Only the ids read for this connection and solution (a switch reads them again).
	const inSolution = useModernCommandStore(
		(s) => s.solutionKey === solutionKey && (s.solutionCommandIds?.has(command.id) ?? false),
	);
	// What CBS can do with it (#208).
	const writable = !!solution && !solution.isManaged;
	const editability = modernEditability(command, inSolution, solutionName);
	const canEdit = writable && editability.editable;
	const canAddToSolution =
		writable && command.layer === "unmanaged" && !inSolution && command.type !== "group";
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
	const target = () => {
		const session = useSessionStore.getState();
		return {
			entityLogicalName: session.activeEntity?.logicalName ?? "",
			entityMetadataId: session.activeEntity?.metadataId ?? "",
			solutionUniqueName: session.activeSolution?.uniqueName ?? "",
			publisherPrefix: session.activeSolution?.publisherPrefix ?? session.publisherPrefix,
			connection: session.connectionUrl,
		};
	};
	const run = async (
		write: () => Promise<{ ok: boolean; error?: string }>,
		select: string | undefined,
		until: ModernReloadUntil,
	) => {
		setBusy(true);
		setWriteError(null);
		const result = await write();
		setBusy(false);
		if (!result.ok) setWriteError(result.error ?? "It failed.");
		else await reloadModernCommands(select, until);
	};
	const edit = () => {
		const { draft, parametersReadable } = draftOfCommand(command);
		openDialog({ kind: "edit", id: command.id, draft, parametersReadable });
	};
	const addItem = async () => {
		let groupId = menuGroup?.id;
		if (!groupId) {
			// A menu without its group (a create that stopped half way): make it first.
			setBusy(true);
			setWriteError(null);
			const made = await createMenuGroup(command.id, draftOfCommand(command).draft, target());
			setBusy(false);
			if (!made.ok) {
				setWriteError(made.error);
				return;
			}
			groupId = made.id;
			void reloadModernCommands(command.id, (cs) => cs.some((c) => c.id === made.id));
		}
		const items = commands.filter((c) => c.parentId === groupId);
		openDialog({
			kind: "create",
			locations: [command.location],
			menu: command.label,
			draft: {
				...emptyModernDraft({
					prefix: target().publisherPrefix,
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
				{inSolution && solutionName && (
					<Badge appearance="outline" color="success">
						In {solutionName}
					</Badge>
				)}
			</div>
			{canEdit ? (
				<MessageBar intent="info">
					<MessageBarBody>
						Changes to modern commands are saved in Dataverse right away, without
						publishing. Unified Interface can take up to about 25 minutes to show them.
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
			{writeError && (
				<MessageBar intent="error">
					<MessageBarBody>{writeError}</MessageBarBody>
				</MessageBar>
			)}
			{(canEdit || canAddToSolution || canOverride) && (
				<div className={styles.title}>
					{canEdit && (
						<Button size="small" icon={<EditRegular />} disabled={busy} onClick={edit}>
							Edit
						</Button>
					)}
					{canEdit && (command.type === "dropdown" || command.type === "split") && (
						<Button
							size="small"
							icon={<AddRegular />}
							disabled={busy}
							onClick={() => void addItem()}
						>
							Add item
						</Button>
					)}
					{canEdit && (
						<Button
							size="small"
							icon={<DeleteRegular />}
							disabled={busy}
							onClick={() => setConfirmDelete(true)}
						>
							Delete
						</Button>
					)}
					{canAddToSolution && (
						<Button
							size="small"
							disabled={busy}
							onClick={() =>
								void run(
									async () => {
										for (const id of withDescendants(command.id)) {
											const result = await addModernCommandToSolution(
												id,
												target(),
											);
											if (!result.ok) return result;
										}
										return { ok: true };
									},
									command.id,
									(_, ids) => !ids || ids.has(command.id),
								)
							}
						>
							Add to {solutionName}
						</Button>
					)}
					{canOverride && (
						<Button
							size="small"
							icon={<CopyRegular />}
							disabled={busy}
							onClick={override}
						>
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
					void run(
						async () => {
							const result = await deleteModernCommand(command.id, command.label);
							if (result.ok) useModernCommandStore.getState().selectCommand(null);
							return result;
						},
						undefined,
						(commands) => !commands.some((c) => c.id === command.id),
					);
				}}
			>
				It&apos;s deleted from Dataverse now
				{items.length > 0 ? ", with its menu's items" : ""}. This can&apos;t be undone.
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
				<Caption1>
					Power Fx formulas are stored in the app&apos;s command component library, not on
					the command, so only the function reference is shown here.
				</Caption1>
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
