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
import { useEffectiveModernCommands } from "@/hooks/useModernCommands";
import { useRibbonStore } from "@/store/ribbonStore";
import { newPendingId } from "@/services/modernChanges";
import {
	MODERN_PARAMETER_KINDS,
	defaultModernName,
	draftProblems,
	nextModernSequence,
	newModernParameter,
	type ModernCommandDraft,
	type ModernJsParameter,
} from "@/services/modernCommandDraft";
import { resolveLibrary } from "@/services/dataverse/modernCommandWriteService";
import { loadWebResources } from "@/services/dataverse/webResourceService";
import { APP_ACTION_LOCATION_LABELS } from "@/types/modernCommand";
import { ModernCommandIcon } from "@/components/shared/ModernCommandIcon";
import { useUIStore } from "@/store/uiStore";
import { iconPickerCallbackRegistry } from "@/utils/iconPickerCallback";

const useStyles = makeStyles({
	form: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalM },
	row: { display: "flex", gap: tokens.spacingHorizontalM, flexWrap: "wrap" },
	grow: { flex: "1 1 200px", minWidth: 0 },
	iconRow: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalS,
		minWidth: 0,
	},
	iconName: { flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" },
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
/** A loaded command's icon web resource, "" for none; undefined for one not in Dataverse yet. */
function loadedIcon(id: string): string | undefined {
	const loaded = useModernCommandStore.getState().commands.find((c) => c.id === id);
	return loaded ? (loaded.iconWebResourceName ?? "") : undefined;
}

export const ModernCommandDialog: React.FC = () => {
	const styles = useStyles();
	const dialog = useModernCommandStore((s) => s.dialog);
	const closeDialog = useModernCommandStore((s) => s.closeDialog);
	const apps = useModernCommandStore((s) => s.apps);
	const commands = useEffectiveModernCommands();
	const entity = useSessionStore((s) => s.activeEntity);
	const solution = useSessionStore((s) => s.activeSolution);
	const [draft, setDraft] = useState<ModernCommandDraft | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [touched, setTouched] = useState(false);
	// A new command's name follows its label until it's edited.
	const [nameEdited, setNameEdited] = useState(false);
	const scriptNames = useScriptNames(!!dialog && draft?.type !== "dropdown");
	const [libraryQuery, setLibraryQuery] = useState("");
	const openIconPicker = useUIStore((s) => s.openIconPicker);

	useEffect(() => {
		setDraft(dialog?.draft ?? null);
		setError(null);
		setBusy(false);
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
	// A managed command (#209): appearance, order and visibility go in a layer over it.
	const customise = dialog.kind === "edit" ? dialog.customise : undefined;
	const problems = draftProblems(
		draft,
		dialog.kind === "edit" ? dialog.draft.name : undefined,
		dialog.kind === "edit" ? dialog.customise?.original : undefined,
	);
	const set = (patch: Partial<ModernCommandDraft>) => setDraft({ ...draft, ...patch });
	// The icon picker (#369): an SVG web resource in the working solution. It replaces a font icon.
	const chooseIcon = () => {
		iconPickerCallbackRegistry.set((name) =>
			setDraft((d) => (d ? { ...d, iconWebResource: name, fontIcon: "" } : d)),
		);
		openIconPicker();
	};
	const appName = (id: string | null) =>
		id === null ? "All apps" : (apps.find((a) => a.id === id)?.name ?? id);
	const paramsLocked = dialog.kind === "edit" && !dialog.parametersReadable;

	const save = async () => {
		setTouched(true);
		if (problems.length > 0 || !entity || !solution) return;
		// The library is checked now, so a name typed wrong shows here rather than at Publish.
		const keepsLibrary =
			dialog.kind === "edit" &&
			!!dialog.customise &&
			draft.library.trim() === dialog.customise.original.library.trim();
		if (draft.type !== "dropdown" && draft.library.trim() && !keepsLibrary) {
			setBusy(true);
			setError(null);
			try {
				await resolveLibrary(draft.library);
			} catch (err) {
				setBusy(false);
				setError(err instanceof Error ? err.message : String(err));
				return;
			}
			setBusy(false);
		}
		const stage = useRibbonStore.getState().stageModernChange;
		if (create) {
			const id = newPendingId();
			const needsGroup = dialog.kind === "create" ? dialog.needsGroup : undefined;
			// One undo step for the item and the group it needs.
			useRibbonStore.getState().batch(() => {
				if (needsGroup && draft.parentId)
					stage(
						{
							kind: "createGroup",
							id: draft.parentId,
							menuId: needsGroup.menuId,
							menu: needsGroup.menu,
						},
						{ op: "Add modern menu item", target: draft.label.trim() },
					);
				stage(
					{ kind: "create", id, draft },
					{
						op: draft.parentId ? "Add modern menu item" : "Create modern command",
						target: draft.label.trim(),
					},
				);
			});
			closeDialog();
			useModernCommandStore.getState().selectCommand(id);
			return;
		}
		const was = commands.find((c) => c.id === dialog.id);
		stage(
			{
				kind: "update",
				id: dialog.id,
				draft,
				label: customise ? customise.original.label : dialog.draft.label,
				version: was?.pending === "create" ? undefined : was?.version,
				// As loaded from Dataverse, not as shown with earlier edits applied (#369 review).
				iconWas: loadedIcon(dialog.id),
				...(customise ? { original: customise.original } : {}),
			},
			{
				op: customise ? "Customise modern command" : "Change modern command",
				target: draft.label.trim(),
			},
		);
		closeDialog();
	};

	const title = create
		? isItem
			? `New item in ${dialog.kind === "create" ? (dialog.menu ?? "the menu") : ""}`
			: dialog.kind === "create" && dialog.overrides
				? `Override ${dialog.overrides} for ${entity?.displayName ?? "this entity"}`
				: "New modern command"
		: `${customise ? "Customise" : "Edit"} ${dialog.draft.label}`;

	return (
		<AppDialog
			open
			onOpenChange={(o) => !o && !busy && closeDialog()}
			title={title}
			size="medium"
			actions={
				<>
					<Button appearance="secondary" disabled={busy} onClick={closeDialog}>
						Cancel
					</Button>
					<Button
						appearance="primary"
						disabled={busy || (touched && problems.length > 0)}
						icon={busy ? <Spinner size="tiny" /> : undefined}
						onClick={() => void save()}
					>
						{create ? "Add command" : "Save command"}
					</Button>
				</>
			}
		>
			<div className={styles.form}>
				<Caption1 className={styles.note}>
					{create
						? "Publish creates it in "
						: customise
							? "It's a managed command: Publish puts these changes in a layer over it, in "
							: "Publish saves the changes in "}
					{solution?.friendlyName ?? "your solution"}, with your ribbon changes. Unified
					Interface can take up to about 25 minutes to show it.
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

				{draft.type !== "dropdown" && !customise && (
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
						hint={
							draft.iconWebResource
								? "An SVG web resource. Remove it to use a font icon instead."
								: "A font icon, like $clientsvg:Add, or choose an SVG."
						}
						className={styles.grow}
					>
						{draft.iconWebResource ? (
							<div className={styles.iconRow}>
								<ModernCommandIcon webResource={draft.iconWebResource} size={20} />
								<Text className={styles.iconName} title={draft.iconWebResource}>
									{draft.iconWebResource}
								</Text>
								<Button size="small" onClick={chooseIcon}>
									Change…
								</Button>
								<Button
									size="small"
									appearance="subtle"
									onClick={() => set({ iconWebResource: "" })}
								>
									Remove
								</Button>
							</div>
						) : (
							<div className={styles.iconRow}>
								<Input
									className={styles.iconName}
									aria-label="Font icon"
									value={draft.fontIcon}
									onChange={(_, d) => set({ fontIcon: d.value })}
								/>
								<Button size="small" onClick={chooseIcon}>
									Choose SVG…
								</Button>
							</div>
						)}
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
					{!customise && (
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
					)}
					{customise?.migrated && (
						<Field
							label="Classic button"
							hint="Turns the modern command off, so Unified Interface shows the classic button it was migrated from."
							className={styles.grow}
						>
							<Switch
								checked={draft.disabled}
								label={
									draft.disabled
										? "The classic button shows instead"
										: "The modern command shows"
								}
								onChange={(_, d) => set({ disabled: d.checked })}
							/>
						</Field>
					)}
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
