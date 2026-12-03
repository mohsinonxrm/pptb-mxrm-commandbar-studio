import React, { useEffect, useMemo, useState } from "react";
import {
	Button,
	Caption1,
	Combobox,
	Dropdown,
	Field,
	Input,
	Label,
	MessageBar,
	MessageBarBody,
	Option,
	Radio,
	RadioGroup,
	Spinner,
	Switch,
	Text,
	makeStyles,
	tokens,
} from "@fluentui/react-components";
import { AddRegular, DeleteRegular } from "@fluentui/react-icons";
import { AppDialog } from "@/components/shared/AppDialog";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { useSessionStore } from "@/store/sessionStore";
import { reloadModernCommands } from "@/hooks/useModernCommands";
import {
	MODERN_PARAMETER_KINDS,
	defaultModernName,
	draftProblems,
	nextModernSequence,
	newModernParameter,
	type ModernCommandDraft,
	type ModernJsParameter,
} from "@/services/modernCommandDraft";
import {
	createModernCommand,
	updateModernCommand,
	type ModernWriteTarget,
} from "@/services/dataverse/modernCommandWriteService";
import { loadWebResources } from "@/services/dataverse/webResourceService";
import { APP_ACTION_LOCATION_LABELS } from "@/types/modernCommand";

const useStyles = makeStyles({
	form: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalM },
	row: { display: "flex", gap: tokens.spacingHorizontalM, flexWrap: "wrap" },
	grow: { flex: "1 1 200px", minWidth: 0 },
	param: { display: "flex", gap: tokens.spacingHorizontalS, alignItems: "center" },
	paramValue: { flex: 1, minWidth: 0 },
	note: { color: tokens.colorNeutralForeground3 },
});

const TYPE_LABEL = { button: "Button", dropdown: "Dropdown", split: "Split button" } as const;

/** JavaScript web resources by name, read once while the dialog is open. */
function useScriptNames(open: boolean): string[] | null {
	const [names, setNames] = useState<string[] | null>(null);
	useEffect(() => {
		if (!open || names || typeof window.dataverseAPI === "undefined") return;
		let current = true;
		loadWebResources("js")
			.then((list) => current && setNames(list.map((w) => w.name)))
			.catch(() => current && setNames([]));
		return () => {
			current = false;
		};
	}, [open, names]);
	return names;
}

function ParameterRow({
	param,
	onChange,
	onRemove,
	index,
}: {
	param: ModernJsParameter;
	onChange: (p: ModernJsParameter) => void;
	onRemove: () => void;
	index: number;
}) {
	const styles = useStyles();
	const kind = MODERN_PARAMETER_KINDS.find((k) => k.type === param.type);
	return (
		<div className={styles.param}>
			<Dropdown
				aria-label={`Parameter ${index + 1}`}
				value={kind?.label ?? String(param.type)}
				selectedOptions={[String(param.type)]}
				onOptionSelect={(_, d) =>
					d.optionValue && onChange(newModernParameter(Number(d.optionValue)))
				}
			>
				{MODERN_PARAMETER_KINDS.map((k) => (
					<Option key={k.type} value={String(k.type)}>
						{k.label}
					</Option>
				))}
			</Dropdown>
			<div className={styles.paramValue}>
				{param.kind === "string" && (
					<Input
						aria-label={`Parameter ${index + 1} text`}
						value={param.value}
						onChange={(_, d) => onChange({ ...param, value: d.value })}
					/>
				)}
				{param.kind === "int" && (
					<Input
						aria-label={`Parameter ${index + 1} number`}
						type="number"
						value={String(param.value)}
						onChange={(_, d) => {
							const n = Number(d.value);
							if (d.value.trim() !== "" && Number.isInteger(n))
								onChange({ ...param, value: n });
						}}
					/>
				)}
				{param.kind === "bool" && (
					<Switch
						aria-label={`Parameter ${index + 1} value`}
						checked={param.value}
						label={param.value ? "Yes" : "No"}
						onChange={(_, d) => onChange({ ...param, value: d.checked })}
					/>
				)}
			</div>
			<Button
				appearance="subtle"
				icon={<DeleteRegular />}
				aria-label={`Remove parameter ${index + 1}`}
				onClick={onRemove}
			/>
		</div>
	);
}

/**
 * Creates or edits a JavaScript modern command (#208). It's written to Dataverse on Save, not at
 * Publish, and joins the working solution.
 */
export const ModernCommandDialog: React.FC = () => {
	const styles = useStyles();
	const dialog = useModernCommandStore((s) => s.dialog);
	const closeDialog = useModernCommandStore((s) => s.closeDialog);
	const apps = useModernCommandStore((s) => s.apps);
	const commands = useModernCommandStore((s) => s.commands);
	const entity = useSessionStore((s) => s.activeEntity);
	const solution = useSessionStore((s) => s.activeSolution);
	const connection = useSessionStore((s) => s.connectionUrl);
	const [draft, setDraft] = useState<ModernCommandDraft | null>(null);
	const [busy, setBusy] = useState(false);
	// A create that wrote rows and then failed: another Create would make a second command.
	const [partial, setPartial] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [touched, setTouched] = useState(false);
	// A new command's name follows its label until it's edited.
	const [nameEdited, setNameEdited] = useState(false);
	const scriptNames = useScriptNames(!!dialog && draft?.type !== "dropdown");
	const [libraryQuery, setLibraryQuery] = useState("");

	useEffect(() => {
		setDraft(dialog?.draft ?? null);
		setError(null);
		setBusy(false);
		setPartial(false);
		setTouched(false);
		setNameEdited(dialog?.kind !== "create" || !!dialog.overrides);
		setLibraryQuery(dialog?.draft.library ?? "");
	}, [dialog]);

	const libraryOptions = useMemo(() => {
		const q = libraryQuery.trim().toLowerCase();
		return (scriptNames ?? []).filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 50);
	}, [scriptNames, libraryQuery]);

	if (!dialog || !draft) return null;
	const create = dialog.kind === "create";
	const isItem = !!draft.parentId;
	const fixed = !create || isItem || !!(dialog.kind === "create" && dialog.overrides);
	const problems = draftProblems(draft, dialog.kind === "edit" ? dialog.draft.name : undefined);
	const set = (patch: Partial<ModernCommandDraft>) => setDraft({ ...draft, ...patch });
	const appName = (id: string | null) =>
		id === null ? "All apps" : (apps.find((a) => a.id === id)?.name ?? id);
	const paramsLocked = dialog.kind === "edit" && !dialog.parametersReadable;

	const save = async () => {
		setTouched(true);
		if (problems.length > 0 || !entity || !solution) return;
		const target: ModernWriteTarget = {
			entityLogicalName: entity.logicalName,
			entityMetadataId: entity.metadataId,
			solutionUniqueName: solution.uniqueName,
			publisherPrefix: solution.publisherPrefix,
			connection,
		};
		setBusy(true);
		setError(null);
		const result = create
			? await createModernCommand(draft, target)
			: await updateModernCommand(dialog.id, draft, target);
		setBusy(false);
		if (!result.ok) {
			if (result.written.length > 0) {
				// Not offered again: it would create a second command.
				setPartial(true);
				setError(
					`The command was created, but then this failed: ${result.error} Close this, then select the command: Add to ${solution.friendlyName} or Add item finishes it, or Delete removes it.`,
				);
				void reloadModernCommands(result.written[0], (commands) =>
					commands.some((c) => c.id === result.written[0]),
				);
			} else setError(result.error);
			return;
		}
		closeDialog();
		const saved = draft;
		await reloadModernCommands(
			result.id,
			create
				? (commands, ids) =>
						commands.some((c) => c.id === result.id) && (!ids || ids.has(result.id))
				: (commands) =>
						commands.some(
							(c) =>
								c.id === result.id &&
								c.label === saved.label.trim() &&
								c.sequence === saved.sequence &&
								c.hidden === saved.hidden &&
								(c.tooltipTitle ?? "") === saved.tooltipTitle.trim() &&
								(c.tooltipDescription ?? "") === saved.tooltipDescription.trim() &&
								(c.fontIcon ?? "") === saved.fontIcon.trim() &&
								(c.jsFunctionName ?? "") ===
									(saved.type === "dropdown" || !saved.library.trim()
										? ""
										: saved.functionName.trim()),
						),
		);
	};

	const title = create
		? isItem
			? `New item in ${dialog.kind === "create" ? (dialog.menu ?? "the menu") : ""}`
			: dialog.kind === "create" && dialog.overrides
				? `Override ${dialog.overrides} for ${entity?.displayName ?? "this entity"}`
				: "New modern command"
		: `Edit ${dialog.draft.label}`;

	return (
		<AppDialog
			open
			onOpenChange={(o) => !o && !busy && closeDialog()}
			title={title}
			size="medium"
			actions={
				<>
					<Button appearance="secondary" disabled={busy} onClick={closeDialog}>
						{partial ? "Close" : "Cancel"}
					</Button>
					<Button
						appearance="primary"
						disabled={busy || partial || (touched && problems.length > 0)}
						icon={busy ? <Spinner size="tiny" /> : undefined}
						onClick={() => void save()}
					>
						{create ? "Create command" : "Save command"}
					</Button>
				</>
			}
		>
			<div className={styles.form}>
				<Caption1 className={styles.note}>
					{create
						? "The command is created in Dataverse right away, without publishing, in "
						: "Changes are saved in Dataverse right away, without publishing. The command is in "}
					{solution?.friendlyName ?? "your solution"}. Unified Interface can take up to
					about 25 minutes to show it.
				</Caption1>
				{error && (
					<MessageBar intent="error">
						<MessageBarBody>{error}</MessageBarBody>
					</MessageBar>
				)}
				{touched && problems.length > 0 && (
					<MessageBar intent="warning">
						<MessageBarBody>{problems.join(" ")}</MessageBarBody>
					</MessageBar>
				)}

				{create && !isItem && !(dialog.kind === "create" && dialog.overrides) && (
					<Field label="Kind">
						<RadioGroup
							layout="horizontal"
							value={draft.type}
							onChange={(_, d) =>
								set({ type: d.value as ModernCommandDraft["type"] })
							}
						>
							{(Object.keys(TYPE_LABEL) as (keyof typeof TYPE_LABEL)[]).map((t) => (
								<Radio key={t} value={t} label={TYPE_LABEL[t]} />
							))}
						</RadioGroup>
					</Field>
				)}

				<div className={styles.row}>
					<Field label="Label" required className={styles.grow}>
						<Input
							data-autofocus
							value={draft.label}
							onChange={(_, d) =>
								set(
									nameEdited
										? { label: d.value }
										: {
												label: d.value,
												name: defaultModernName(
													solution?.publisherPrefix ?? "",
													d.value,
												),
											},
								)
							}
						/>
					</Field>
					<Field
						label="Order"
						hint="Commands show in this order."
						className={styles.grow}
					>
						<Input
							type="number"
							value={String(draft.sequence)}
							onChange={(_, d) => {
								const n = Number(d.value);
								if (d.value.trim() !== "" && Number.isFinite(n))
									set({ sequence: n });
							}}
						/>
					</Field>
				</div>

				{!fixed ? (
					<>
						<Field label="Applies to">
							<RadioGroup
								value={draft.scope}
								onChange={(_, d) => set({ scope: d.value as "entity" | "all" })}
							>
								<Radio
									value="entity"
									label={`This entity (${entity?.displayName ?? ""})`}
								/>
								<Radio value="all" label="Every entity (global)" />
							</RadioGroup>
						</Field>
						{draft.scope === "all" && (
							<MessageBar intent="warning">
								<MessageBarBody>
									A global command shows on every entity&apos;s{" "}
									{(
										APP_ACTION_LOCATION_LABELS[draft.location] ?? ""
									).toLowerCase()}{" "}
									in{" "}
									{draft.appModuleId ? appName(draft.appModuleId) : "every app"}.
								</MessageBarBody>
							</MessageBar>
						)}
						<div className={styles.row}>
							<Field label="App" className={styles.grow}>
								<Dropdown
									value={appName(draft.appModuleId)}
									selectedOptions={[draft.appModuleId ?? "all"]}
									onOptionSelect={(_, d) =>
										set({
											appModuleId:
												d.optionValue === "all"
													? null
													: (d.optionValue ?? null),
										})
									}
								>
									<Option value="all">All apps</Option>
									{apps.map((a) => (
										<Option key={a.id} value={a.id}>
											{a.name}
										</Option>
									))}
								</Dropdown>
							</Field>
							{dialog.kind === "create" && dialog.locations.length > 1 && (
								<Field label="Location" className={styles.grow}>
									<Dropdown
										value={APP_ACTION_LOCATION_LABELS[draft.location]}
										selectedOptions={[String(draft.location)]}
										onOptionSelect={(_, d) => {
											const location = Number(d.optionValue);
											set({
												location,
												sequence: nextModernSequence(commands, location),
											});
										}}
									>
										{dialog.locations.map((l) => (
											<Option key={l} value={String(l)}>
												{APP_ACTION_LOCATION_LABELS[l]}
											</Option>
										))}
									</Dropdown>
								</Field>
							)}
						</div>
					</>
				) : (
					<Caption1 className={styles.note}>
						{APP_ACTION_LOCATION_LABELS[draft.location]} ·{" "}
						{draft.scope === "all"
							? "every entity"
							: (entity?.displayName ?? "this entity")}{" "}
						· {appName(draft.appModuleId)}
						{dialog.kind === "create" && dialog.overrides
							? `. Unified Interface shows it instead of ${dialog.overrides} here.`
							: ""}
					</Caption1>
				)}

				{draft.type !== "dropdown" && (
					<>
						<Text as="h3" weight="semibold" size={300}>
							Action
						</Text>
						<div className={styles.row}>
							<Field
								label="Library"
								hint="A JavaScript web resource. Leave it and the function empty for no action."
								className={styles.grow}
							>
								<Combobox
									freeform
									placeholder="publisher_/scripts/file.js"
									value={libraryQuery}
									selectedOptions={draft.library ? [draft.library] : []}
									onChange={(e) => {
										setLibraryQuery(e.target.value);
										set({ library: e.target.value });
									}}
									onOptionSelect={(_, d) => {
										const v = d.optionValue ?? "";
										setLibraryQuery(v);
										set({ library: v });
									}}
								>
									{scriptNames === null ? (
										<Option disabled value="">
											Loading…
										</Option>
									) : (
										libraryOptions.map((n) => (
											<Option key={n} value={n}>
												{n}
											</Option>
										))
									)}
								</Combobox>
							</Field>
							<Field
								label="Function"
								hint="Its full name, with its namespace."
								className={styles.grow}
							>
								<Input
									value={draft.functionName}
									placeholder="Contoso.Account.approve"
									onChange={(_, d) => set({ functionName: d.value })}
								/>
							</Field>
						</div>
						<Label>Parameters, in order</Label>
						{paramsLocked ? (
							<Caption1 className={styles.note}>
								Its parameters use a kind Command Bar Studio doesn&apos;t know, so
								they stay as they are.
							</Caption1>
						) : (
							<>
								{draft.parameters.map((p, i) => (
									<ParameterRow
										key={i}
										index={i}
										param={p}
										onChange={(np) =>
											set({
												parameters: draft.parameters.map((x, j) =>
													j === i ? np : x,
												),
											})
										}
										onRemove={() =>
											set({
												parameters: draft.parameters.filter(
													(_, j) => j !== i,
												),
											})
										}
									/>
								))}
								<div>
									<Button
										size="small"
										icon={<AddRegular />}
										onClick={() =>
											set({
												parameters: [
													...draft.parameters,
													newModernParameter(5),
												],
											})
										}
									>
										Add parameter
									</Button>
								</div>
							</>
						)}
					</>
				)}

				<div className={styles.row}>
					<Field
						label="Icon"
						hint="A font icon, like $clientsvg:Add."
						className={styles.grow}
					>
						<Input
							value={draft.fontIcon}
							onChange={(_, d) => set({ fontIcon: d.value })}
						/>
					</Field>
					<Field label="Tooltip title" className={styles.grow}>
						<Input
							value={draft.tooltipTitle}
							onChange={(_, d) => set({ tooltipTitle: d.value })}
						/>
					</Field>
				</div>
				<div className={styles.row}>
					<Field label="Tooltip text" className={styles.grow}>
						<Input
							value={draft.tooltipDescription}
							onChange={(_, d) => set({ tooltipDescription: d.value })}
						/>
					</Field>
					<Field label="Accessibility text" className={styles.grow}>
						<Input
							value={draft.accessibilityText}
							onChange={(_, d) => set({ accessibilityText: d.value })}
						/>
					</Field>
				</div>
				<div className={styles.row}>
					<Field
						label="Name"
						hint="Commands with the same name override each other: an entity's wins over a global one."
						className={styles.grow}
					>
						<Input
							value={draft.name}
							disabled={!!(dialog.kind === "create" && dialog.overrides)}
							onChange={(_, d) => {
								setNameEdited(true);
								set({ name: d.value });
							}}
						/>
					</Field>
					<Field label="Visible" className={styles.grow}>
						<Switch
							checked={!draft.hidden}
							label={draft.hidden ? "Hidden" : "Shown"}
							onChange={(_, d) => set({ hidden: !d.checked })}
						/>
					</Field>
				</div>
			</div>
		</AppDialog>
	);
};

export default ModernCommandDialog;
