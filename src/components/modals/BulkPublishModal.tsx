import { getPrimaryConnection, writeGuard } from "@/services/hostConnection";
import { requiresTypedConfirmation } from "@/components/shared/targetScopeRules";
import React, { useState } from "react";
import {
	Accordion,
	AccordionHeader,
	AccordionItem,
	AccordionPanel,
	Badge,
	Button,
	Caption1,
	Checkbox,
	Dropdown,
	Field,
	Input,
	MessageBar,
	MessageBarActions,
	MessageBarBody,
	MessageBarTitle,
	Option,
	ProgressBar,
	Spinner,
	Switch,
	Textarea,
	Text,
	makeStyles,
	tokens,
	type BadgeProps,
} from "@fluentui/react-components";
import {
	AddRegular,
	ArrowLeftRegular,
	ArrowMoveRegular,
	CodeRegular,
	CopyRegular,
	DeleteRegular,
	DocumentSearchRegular,
	EditRegular,
	EyeOffRegular,
	EyeRegular,
} from "@fluentui/react-icons";
import { AppDialog } from "@/components/shared/AppDialog";
import { MonacoEditor } from "@/components/shared/MonacoEditor";
import { useUIStore } from "@/store/uiStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { withCloseGuard } from "@/utils/pptbRuntime";
import { useRuntimeLogStore } from "@/store/runtimeLogStore";
import {
	APPLICATION_COMMANDS_LAG,
	checkBeforePublish,
	cancelMayStillFinish,
	fetchImportJobLog,
	importJobIdOf,
	isPublishCancelled,
	publishAllAsync,
	publishRibbon,
	withCheckTimeout,
	type PublishVerification,
} from "@/services/dataverse/publishService";
import { fetchLayerSnapshot } from "@/services/dataverse/ribbonLayerService";
import { rememberPublish } from "@/utils/recentPublish";
import { loadWebResourceStatus } from "@/services/dataverse/webResourceService";
import type { RibbonDiffParts } from "@/services/ribbonDiffMerge";
import type { PublishChangeKind } from "@/services/publishSummary";
import type { PublishFinding } from "@/services/xmlValidator";
import type { RibbonLocation } from "@/types/ribbon";
import { ENTITY_LOCATIONS, MODERN_SCOPE, usePublishPlan } from "@/hooks/usePublishPlan";
import { publishModernChanges } from "@/services/dataverse/modernCommandWriteService";
import { reloadModernCommands } from "@/hooks/useModernCommands";
import { useModernCommandStore } from "@/store/modernCommandStore";
import { modernChangeKey } from "@/services/modernChanges";
import { copyText } from "@/utils/hostIO";
import { plural } from "@/utils/plural";
import { otherDrafts, prepareDraftPublish, type OtherDraft } from "@/services/draftPublish";
import { deleteDraft } from "@/services/ribbonDraft";
import { draftKeyFor } from "@/store/draftStore";
import { TargetScope } from "@/components/shared/TargetScope";

const useStyles = makeStyles({
	content: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalM,
	},
	changes: {
		listStyleType: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalXS,
	},
	change: {
		display: "flex",
		alignItems: "flex-start",
		gap: tokens.spacingHorizontalS,
	},
	changeIcon: {
		flexShrink: 0,
		fontSize: "16px",
		marginTop: "2px",
		color: tokens.colorNeutralForeground3,
	},
	changeText: { flex: 1, minWidth: 0, overflowWrap: "anywhere" },
	badge: { flexShrink: 0 },
	list: { margin: `${tokens.spacingVerticalXS} 0 0`, paddingLeft: "20px" },
	options: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalS },
	timing: { color: tokens.colorNeutralForeground3 },
	progressList: {
		display: "flex",
		flexDirection: "column",
		gap: tokens.spacingVerticalXS,
	},
	progressRow: {
		display: "flex",
		alignItems: "center",
		gap: tokens.spacingHorizontalS,
	},
	xmlHeader: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: tokens.spacingHorizontalS,
	},
	xml: {
		height: "360px",
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		overflow: "hidden",
	},
});

type PublishStatus = "pending" | "publishing" | "success" | "error" | "cancelled";

/** Status in words (#188): no raw enums in the progress list. */
const STATUS_TEXT: Record<PublishStatus, string> = {
	pending: "Waiting",
	publishing: "Publishing…",
	success: "Done",
	error: "Failed",
	cancelled: "Cancelled",
};
const STATUS_COLOR: Record<PublishStatus, BadgeProps["color"]> = {
	pending: "subtle",
	publishing: "informative",
	success: "success",
	error: "danger",
	cancelled: "warning",
};

/** A scope that didn't publish: why, and the import job behind it (#107). */
type ScopeError = {
	scope: string;
	message: string;
	importJobId?: string;
	cancelled?: boolean;
	/** Cancelled while an import ran that Dataverse didn't say ended: it may still finish. */
	mayStillFinish?: boolean;
};

const CHANGE_BADGE: Record<
	PublishChangeKind,
	{ text: string; color: BadgeProps["color"]; icon: React.ReactElement }
> = {
	new: { text: "New", color: "success", icon: <AddRegular /> },
	change: { text: "Change", color: "brand", icon: <EditRegular /> },
	move: { text: "Move", color: "informative", icon: <ArrowMoveRegular /> },
	show: { text: "Show", color: "informative", icon: <EyeRegular /> },
	hide: { text: "Hide", color: "warning", icon: <EyeOffRegular /> },
	delete: { text: "Delete", color: "danger", icon: <DeleteRegular /> },
};

type ScopeFinding = PublishFinding & { scope: string };

const FindingList: React.FC<{ findings: ScopeFinding[]; showScope: boolean }> = ({
	findings,
	showScope,
}) => {
	const styles = useStyles();
	return (
		<ul className={styles.list}>
			{findings.map((f, i) => (
				<li key={i}>
					{showScope && <strong>{f.scope}: </strong>}
					{f.message}
				</li>
			))}
		</ul>
	);
};

/** Scopes that didn't publish, each with View import log when an import ran (#107). */
const ScopeErrorList: React.FC<{
	errors: ScopeError[];
	onViewLog: (e: ScopeError) => void;
}> = ({ errors, onViewLog }) => {
	const styles = useStyles();
	return (
		<ul className={styles.list}>
			{errors.map((e, i) => (
				<li key={i}>
					<span style={{ fontFamily: tokens.fontFamilyMonospace }}>
						<strong>{e.scope}:</strong> {e.message}
					</span>
					{e.importJobId && (
						<>
							{" "}
							<Button
								size="small"
								appearance="transparent"
								icon={<DocumentSearchRegular />}
								onClick={() => onViewLog(e)}
							>
								View import log
							</Button>
						</>
					)}
				</li>
			))}
		</ul>
	);
};

/** The application ribbon's scope, as usePublishPlan names it. */
const APPLICATION_SCOPE = "Application ribbon";

/** When a draft was saved, in the user's words ("" when unknown). */
const savedWhen = (iso: string) => {
	const date = iso ? new Date(iso) : null;
	return date && !Number.isNaN(date.getTime())
		? `saved ${date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
		: "";
};

/** How long the pre-publish check may hold Publish back (#35). */
const PRECHECK_TIMEOUT_MS = 30_000;
/** How long the schema check (#126) may run. It never holds Publish back. */
const SCHEMA_CHECK_TIMEOUT_MS = 60_000;

type CheckedXml = { scope: string; xml: string; entity: boolean; changedKeys: string[] };

/**
 * Publishes the entity being edited (all of its ribbon locations in one
 * import), the drafts of other entities ticked under "Other entities with
 * unpublished changes" (#115, one import each, after it), and, when it changed
 * and the solution allows it, the application ribbon. An entity without a draft
 * isn't offered: CBS holds no edits for it, and publishing it would only
 * publish whatever someone else left unpublished.
 *
 * The dialog (#188) says what will publish first, one row per change; when
 * publishing is blocked, why, above them. Everything else is folded away.
 */
export const BulkPublishModal: React.FC = () => {
	const styles = useStyles();
	const bulkPublishOpen = useUIStore((s) => s.bulkPublishOpen);
	const closeBulkPublish = useUIStore((s) => s.closeBulkPublish);
	const ribbons = useRibbonStore((s) => s.ribbons);
	const baseline = useRibbonStore((s) => s.baseline);
	const commands = useRibbonStore((s) => s.commands);
	const displayRules = useRibbonStore((s) => s.displayRules);
	const enableRules = useRibbonStore((s) => s.enableRules);
	const baselineCommands = useRibbonStore((s) => s.baselineCommands);
	const baselineEnableRules = useRibbonStore((s) => s.baselineEnableRules);
	const baselineDisplayRules = useRibbonStore((s) => s.baselineDisplayRules);
	const locLabels = useRibbonStore((s) => s.locLabels);
	const baseLanguageCode = useRibbonStore((s) => s.baseLanguageCode);
	const baseLanguageUnknown = useRibbonStore((s) => s.baseLanguageUnknown);
	const setLayerSnapshot = useRibbonStore((s) => s.setLayerSnapshot);
	const markPublished = useRibbonStore((s) => s.markPublished);
	const markModernPublished = useRibbonStore((s) => s.markModernPublished);
	const activeSolution = useSessionStore((s) => s.activeSolution);
	const activeEntity = useSessionStore((s) => s.activeEntity);
	const connectionUrl = useSessionStore((s) => s.connectionUrl);
	const publisherPrefix = useSessionStore((s) => s.publisherPrefix);
	const solutionRibbonComponentIds = useSessionStore((s) => s.solutionRibbonComponentIds);
	const entities = useSessionStore((s) => s.entities);
	// Other entities' drafts in this solution (#115), read when the dialog opens and after a run.
	const [draftsRead, setDraftsRead] = useState(0);
	const drafts = React.useMemo(
		() =>
			bulkPublishOpen && activeSolution
				? otherDrafts(entities, activeEntity?.logicalName, draftKeyFor)
				: [],
		// draftsRead: a run deletes the drafts it published.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[bulkPublishOpen, activeSolution, entities, activeEntity?.logicalName, draftsRead],
	);
	// The ticked ones, by logical name: published after the loaded entity.
	const [draftNames, setDraftNames] = useState<string[]>([]);
	const selectedDrafts = drafts.filter((d) => draftNames.includes(d.entity.logicalName));
	// How many other entities the last run published, for "Published …" afterwards.
	const [runDraftCount, setRunDraftCount] = useState(0);
	const {
		entityPlan,
		appPlan,
		solutionSupportsAppRibbon,
		includeApplicationRibbon,
		scopes,
		unsupported,
		warnings,
		changes,
	} = usePublishPlan();

	const [publishing, setPublishing] = useState(false);
	const [statusMap, setStatusMap] = useState<Record<string, PublishStatus>>({});
	const [done, setDone] = useState(false);
	const [incrementSolutionVersion, setIncrementSolutionVersion] = useState(false);
	const [publishStrategy, setPublishStrategy] = useState<"targeted" | "allAsync">("targeted");
	// Publishing everything publishes other people's work in progress too (#109):
	// it needs its own confirmation, cleared whenever the choice changes.
	const [publishAllConfirmed, setPublishAllConfirmed] = useState(false);
	const publishAllBlocked = publishStrategy === "allAsync" && !publishAllConfirmed;
	const connectionName = useSessionStore(
		(s) => s.connectionName || s.connectionUrl || "this environment",
	);
	// The target block's verdict (#121): false while the connection is read, and on Production
	// until the confirmation word is typed; with the environment type it was given for.
	const [target, setTarget] = useState<{ confirmed: boolean; environment?: string }>({
		confirmed: false,
	});
	const onTargetChange = React.useCallback(
		(confirmed: boolean, environment: string | undefined) =>
			setTarget({ confirmed, environment }),
		[],
	);
	const targetConfirmed = target.confirmed;
	// Bumped to read the connection again (a new TargetScope).
	const [targetRead, setTargetRead] = useState(0);
	const [progressMessage, setProgressMessage] = useState("");
	const [publishComment, setPublishComment] = useState("");
	const [solutionVersion, setSolutionVersion] = useState(activeSolution?.version ?? "1.0.0.0");
	const [errorMessages, setErrorMessages] = useState<ScopeError[]>([]);
	// The run's cancel (#107): set while a run is under way, so a second Publish can't start.
	const abortRef = React.useRef<AbortController | null>(null);
	// Cancel is offered while ribbons import; not for the publish-all step, which can't stop.
	const [cancellable, setCancellable] = useState(false);
	const [cancelling, setCancelling] = useState(false);
	// View import log (#107): the import job's data XML of a scope that didn't publish.
	const [importLog, setImportLog] = useState<{
		scope: string;
		importJobId: string;
		xml?: string | null;
		error?: string;
	} | null>(null);
	// A run still under way when the dialog goes away stops waiting.
	React.useEffect(() => () => abortRef.current?.abort(), []);
	// Scopes being published in the current run (frozen when Publish is clicked).
	const [runScopes, setRunScopes] = useState<string[]>([]);
	// The number of changes the run publishes, for "Published n changes" afterwards.
	const [runCount, setRunCount] = useState(0);
	const [verifications, setVerifications] = useState<
		{ scope: string; result: PublishVerification }[]
	>([]);
	// The XML view (#188): what each import writes, without leaving the dialog.
	const [view, setView] = useState<"summary" | "xml" | "log">("summary");
	const [openSections, setOpenSections] = useState<string[]>([]);

	const nextVersion = React.useMemo(() => {
		const base = solutionVersion || activeSolution?.version || "1.0.0.0";
		const parts = base.split(".").map((n) => Number.parseInt(n, 10) || 0);
		while (parts.length < 4) parts.push(0);
		parts[3] += 1;
		return parts.slice(0, 4).join(".");
	}, [activeSolution?.version, solutionVersion]);

	React.useEffect(() => {
		setSolutionVersion(activeSolution?.version ?? "1.0.0.0");
	}, [activeSolution?.version]);

	// Typed on a Production connection (#121): the table's logical name, or "application ribbon".
	const confirmWord =
		activeEntity && entityPlan?.hasChanges
			? activeEntity.logicalName
			: !includeApplicationRibbon && selectedDrafts.length > 0
				? selectedDrafts[0].entity.logicalName
				: "application ribbon";

	// Pre-publish check (#35): validates the RibbonDiffXml each scope would
	// import (existing layer + changes). It runs once the plan has nothing
	// unsupported — the plan already explains those, and a merge of them means
	// nothing. Errors block Publish; warnings don't. The XML it builds is what
	// the XML view shows.
	const [checkState, setCheckState] = useState<"idle" | "running" | "done" | "failed">("idle");
	const [checkFindings, setCheckFindings] = useState<ScopeFinding[]>([]);
	const [checkXml, setCheckXml] = useState<CheckedXml[]>([]);
	const [checkError, setCheckError] = useState("");
	const canCheck =
		bulkPublishOpen && !!activeSolution && unsupported.length === 0 && scopes.length > 0;
	const solutionId = activeSolution?.id;
	const solutionPrefix = activeSolution?.publisherPrefix || publisherPrefix;
	const runChecks = React.useCallback(async (): Promise<{
		findings: ScopeFinding[];
		xml: CheckedXml[];
	}> => {
		const common = {
			commands,
			enableRules,
			displayRules,
			locLabels,
			baselineCommands,
			baselineEnableRules,
			baselineDisplayRules,
			publisherPrefix: solutionPrefix,
			// Labels are generated in the organisation's base language, as publishRibbon does.
			languageCode: baseLanguageCode,
		};
		const options = {
			lookupWebResources: (names: string[]) => loadWebResourceStatus(names, solutionId),
		};
		const out: ScopeFinding[] = [];
		const xml: CheckedXml[] = [];
		if (activeEntity && entityPlan?.hasChanges) {
			const result = await checkBeforePublish(
				{
					...common,
					entity: {
						logicalName: activeEntity.logicalName,
						schemaName: activeEntity.schemaName,
					},
					locations: ENTITY_LOCATIONS.map((l) => ({
						current: ribbons[l],
						baseline: baseline[l],
					})),
					plan: entityPlan,
				},
				options,
			);
			out.push(...result.findings.map((f) => ({ ...f, scope: activeEntity.logicalName })));
			xml.push({
				scope: activeEntity.logicalName,
				xml: result.xml,
				entity: true,
				changedKeys: result.changedKeys,
			});
		}
		if (includeApplicationRibbon) {
			const result = await checkBeforePublish(
				{
					...common,
					entity: null,
					locations: [{ current: ribbons.Application, baseline: baseline.Application }],
					plan: appPlan,
				},
				options,
			);
			out.push(...result.findings.map((f) => ({ ...f, scope: "Application ribbon" })));
			xml.push({
				scope: "Application ribbon",
				xml: result.xml,
				entity: false,
				changedKeys: result.changedKeys,
			});
		}
		return { findings: out, xml };
	}, [
		activeEntity,
		entityPlan,
		appPlan,
		includeApplicationRibbon,
		ribbons,
		baseline,
		commands,
		enableRules,
		displayRules,
		locLabels,
		baselineCommands,
		baselineEnableRules,
		baselineDisplayRules,
		solutionPrefix,
		solutionId,
		baseLanguageCode,
	]);
	React.useEffect(() => {
		if (!canCheck || publishing || done) return;
		let cancelled = false;
		setCheckState("running");
		setCheckError("");
		// A slow environment must not hold Publish back: after the timeout the
		// check is reported as incomplete; publishRibbon still runs its own check.
		withCheckTimeout(runChecks(), PRECHECK_TIMEOUT_MS)
			.then(({ findings, xml }) => {
				if (cancelled) return;
				setCheckFindings(findings);
				setCheckXml(xml);
				setCheckState("done");
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				setCheckFindings([]);
				setCheckXml([]);
				setCheckError(err instanceof Error ? err.message : String(err));
				setCheckState("failed");
			});
		return () => {
			cancelled = true;
		};
	}, [canCheck, publishing, done, runChecks]);
	// Microsoft's 2017 ribbon schema (#126), once the check above has built the
	// XML. Its findings are warnings and it never holds Publish back: Dataverse
	// accepts ribbon XML the schema doesn't describe. Loaded on first use (the
	// validator is WebAssembly in a Web Worker); where the host allows no
	// workers, the dialog says it couldn't run.
	const [schemaState, setSchemaState] = useState<"idle" | "running" | "done" | "unavailable">(
		"idle",
	);
	const [schemaFindings, setSchemaFindings] = useState<ScopeFinding[]>([]);
	const [schemaError, setSchemaError] = useState("");
	React.useEffect(() => {
		if (checkState !== "done" || checkXml.length === 0) {
			setSchemaState("idle");
			setSchemaFindings([]);
			return;
		}
		let cancelled = false;
		setSchemaState("running");
		setSchemaError("");
		const run = async () => {
			const { checkRibbonSchema } = await import("@/services/ribbonXsdCheck");
			const out: ScopeFinding[] = [];
			for (const x of checkXml) {
				const found = await checkRibbonSchema({
					xml: x.xml,
					entity: x.entity,
					changedKeys: x.changedKeys,
				});
				out.push(...found.map((f) => ({ ...f, scope: x.scope })));
			}
			return out;
		};
		withCheckTimeout(run(), SCHEMA_CHECK_TIMEOUT_MS)
			.then((found) => {
				if (cancelled) return;
				setSchemaFindings(found);
				setSchemaState("done");
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				setSchemaFindings([]);
				setSchemaError(err instanceof Error ? err.message : String(err));
				setSchemaState("unavailable");
			});
		return () => {
			cancelled = true;
		};
	}, [checkState, checkXml]);
	const schemaNote =
		schemaState === "running"
			? "Checking against Microsoft's ribbon schema…"
			: schemaState === "unavailable"
				? `Microsoft's ribbon schema check couldn't run here (${schemaError}). It never blocks publishing.`
				: "";
	const checkErrors = checkFindings.filter((f) => f.severity === "error");
	const checkWarnings = checkFindings.filter((f) => f.severity === "warning");
	// Two imports (the entity and the application ribbon): every finding says which.
	const showFindingScope =
		checkXml.length > 1 || new Set(checkFindings.map((f) => f.scope)).size > 1;
	const checkBlocks = canCheck && (checkState === "running" || checkErrors.length > 0);

	// One run at a time (#107): a second click, before the first re-render, starts nothing.
	const startPublish = () => {
		if (abortRef.current) return;
		const controller = new AbortController();
		abortRef.current = controller;
		void handlePublish(controller.signal).finally(() => {
			if (abortRef.current === controller) abortRef.current = null;
			setCancellable(false);
			setCancelling(false);
		});
	};

	// Cancel (#107): the run stops at its next step; an import being waited for stops at once,
	// and Dataverse is asked to cancel it.
	const cancelPublish = () => {
		if (!abortRef.current || cancelling) return;
		setCancelling(true);
		setProgressMessage("Cancelling…");
		useRuntimeLogStore.getState().logWarn("publish", "Publish cancelled.");
		abortRef.current.abort();
	};

	const openImportLog = (e: ScopeError) => {
		if (!e.importJobId) return;
		const importJobId = e.importJobId;
		setImportLog({ scope: e.scope, importJobId });
		setView("log");
		fetchImportJobLog(importJobId).then(
			(xml) =>
				setImportLog((cur) => (cur?.importJobId === importJobId ? { ...cur, xml } : cur)),
			(err: unknown) =>
				setImportLog((cur) =>
					cur?.importJobId === importJobId
						? { ...cur, error: err instanceof Error ? err.message : String(err) }
						: cur,
				),
		);
	};

	const handlePublish = (signal: AbortSignal) =>
		withCloseGuard(async () => {
			if (
				!activeSolution ||
				unsupported.length > 0 ||
				(scopes.length === 0 && selectedDrafts.length === 0) ||
				checkBlocks ||
				!targetConfirmed ||
				baseLanguageUnknown ||
				publishAllBlocked
			)
				return;
			// The drafts ticked when Publish was clicked.
			const draftRun: OtherDraft[] = selectedDrafts;
			setPublishing(true);
			// One guard for the whole run (#120): every scope writes to the connection
			// the run started on. After a switch, nothing more is published or stored.
			const guard = writeGuard();
			const startVersion = useSessionStore.getState().connectionVersion;
			const switched = () => useSessionStore.getState().connectionVersion !== startVersion;
			// The confirmation holds for the environment type it was given for (#121): the connection
			// is read again, and if it is Production now and wasn't then, the word is asked for.
			const connection = await getPrimaryConnection().catch(() => null);
			if (switched()) {
				setPublishing(false);
				return;
			}
			if (
				requiresTypedConfirmation(connection?.environment) &&
				!requiresTypedConfirmation(target.environment)
			) {
				setTarget({ confirmed: false });
				setTargetRead((n) => n + 1);
				setPublishing(false);
				useRuntimeLogStore
					.getState()
					.logWarn(
						"publish",
						`${connection?.name ?? "The connection"} is a Production environment now: type the confirmation to publish.`,
					);
				return;
			}
			setProgressMessage("");
			setErrorMessages([]);
			setVerifications([]);
			// The loaded entity, then the other entities' drafts, then the application ribbon:
			// a draft's check compares the application ribbon as loaded with the one it was saved on.
			// Modern commands last (#210): their rows take effect as they're written.
			const runList = [
				...scopes.filter((s) => s !== APPLICATION_SCOPE && s !== MODERN_SCOPE),
				...draftRun.map((d) => d.entity.logicalName),
				...scopes.filter((s) => s === APPLICATION_SCOPE),
				...scopes.filter((s) => s === MODERN_SCOPE),
			];
			setRunScopes(runList);
			setRunCount(changes.length);
			setRunDraftCount(0);
			setStatusMap(Object.fromEntries(runList.map((s) => [s, "pending" as PublishStatus])));
			setImportLog(null);
			setView("summary");
			setCancellable(true);

			let hadError = false;
			const published: RibbonLocation[] = [];
			// The layers as imported: the store takes their scaling / labels (#66 review).
			const importedLayers: { entity?: RibbonDiffParts; application?: RibbonDiffParts } = {};
			const errors: ScopeError[] = [];
			// Once cancelling, the progress line keeps saying so while a step that can't stop ends.
			const progress = (msg: string) => {
				if (!signal.aborted) setProgressMessage(msg);
			};
			// A scope that didn't publish (#107): cancelled or failed, with its import job.
			const failScope = (scope: string, err: unknown, what: string) => {
				hadError = true;
				const cancelled = isPublishCancelled(err);
				errors.push({
					scope,
					message: fmt(err),
					importJobId: importJobIdOf(err),
					cancelled,
					mayStillFinish: cancelMayStillFinish(err),
				});
				if (cancelled) logs.logWarn("publish", `${what} cancelled: ${fmt(err)}`);
				else logs.logError("publish", `${what} failed: ${fmt(err)}`);
				setStatusMap((prev) => ({ ...prev, [scope]: cancelled ? "cancelled" : "error" }));
			};
			// A scope the run didn't get to, because it was cancelled.
			const skipCancelled = (scope: string) => {
				hadError = true;
				errors.push({
					scope,
					message: "Not published: you cancelled the publish.",
					cancelled: true,
				});
				setStatusMap((prev) => ({ ...prev, [scope]: "cancelled" }));
			};
			const verified: { scope: string; result: PublishVerification }[] = [];
			const logs = useRuntimeLogStore.getState();
			const fmt = (e: unknown) => (e instanceof Error ? e.message : String(e));
			// The comment goes to the Console log with this publish (#109): it was collected and dropped.
			if (publishComment.trim())
				logs.logInfo("publish", `Publish comment: ${publishComment.trim()}`);
			// Published anyway: the schema warnings go to the Console log with it (#126).
			if (schemaState === "running")
				logs.logInfo(
					"publish",
					"Microsoft's ribbon schema check hadn't finished when this publish started; its findings aren't logged.",
				);
			for (const f of schemaFindings)
				logs.logWarn(
					"publish",
					`Microsoft's ribbon schema doesn't allow this (${f.scope}): ${f.message}`,
				);
			const common = {
				commands,
				enableRules,
				displayRules,
				locLabels,
				baselineCommands,
				baselineEnableRules,
				baselineDisplayRules,
				publishCustomizations: true,
				signal,
				// The language the canvas resolved labels in (#106 review): a fresh read could
				// differ and turn unchanged labels into edits.
				languageCode: baseLanguageCode,
				solution: {
					uniqueName: activeSolution.uniqueName,
					friendlyName: activeSolution.friendlyName,
					version: incrementSolutionVersion ? nextVersion : solutionVersion,
					publisherUniqueName: activeSolution.publisherUniqueName,
					publisherName: activeSolution.publisherName,
					publisherPrefix: activeSolution.publisherPrefix || publisherPrefix,
					publisherOptionValuePrefix: activeSolution.publisherOptionValuePrefix,
				},
			};

			if (activeEntity && entityPlan?.hasChanges) {
				const scope = activeEntity.logicalName;
				setStatusMap((prev) => ({ ...prev, [scope]: "publishing" }));
				try {
					// One import for the whole table: each import REPLACES the table's
					// unmanaged ribbon, so all locations travel together, merged onto
					// the existing layer (#11).
					const result = await publishRibbon(
						{
							...common,
							guard,
							entity: {
								logicalName: activeEntity.logicalName,
								schemaName: activeEntity.schemaName,
								displayName: activeEntity.displayName,
							},
							locations: ENTITY_LOCATIONS.map((l) => ({
								current: ribbons[l],
								baseline: baseline[l],
							})),
							plan: entityPlan,
						},
						progress,
					);
					published.push(...ENTITY_LOCATIONS);
					importedLayers.entity = result.parts;
					// A reload soon after may still get the ribbon from before this
					// publish: what it wrote isn't offered for deletion as an orphan (#64).
					rememberPublish(connectionUrl, activeEntity.logicalName, result.changedKeys);
					if (result.verification) verified.push({ scope, result: result.verification });
					setStatusMap((prev) => ({ ...prev, [scope]: "success" }));
				} catch (err) {
					failScope(scope, err, `Ribbon publish (${scope})`);
				}
			} else if (activeEntity) {
				published.push(...ENTITY_LOCATIONS); // nothing changed there
			}

			// Other entities' drafts (#115): each loaded afresh with its draft on top and
			// published on its own, as if opened, restored and published. A published one's
			// draft is deleted; one that fails keeps it, to open and publish later.
			let draftsPublished = 0;
			const notAfterSwitch = (scope: string) => {
				hadError = true;
				errors.push({
					scope,
					message: "Not published: the tool's connection changed during the publish.",
				});
				setStatusMap((prev) => ({ ...prev, [scope]: "error" }));
			};
			for (const draft of draftRun) {
				const scope = draft.entity.logicalName;
				if (switched()) {
					notAfterSwitch(scope);
					continue;
				}
				if (signal.aborted) {
					skipCancelled(scope);
					continue;
				}
				setStatusMap((prev) => ({ ...prev, [scope]: "publishing" }));
				try {
					progress(`Loading ${draft.entity.displayName || scope} and its draft…`);
					const { state, plan } = await prepareDraftPublish(draft, connectionUrl);
					if (switched()) {
						notAfterSwitch(scope);
						continue;
					}
					if (plan.hasChanges) {
						const result = await publishRibbon(
							{
								...common,
								commands: state.commands,
								enableRules: state.enableRules,
								displayRules: state.displayRules,
								locLabels: state.locLabels,
								baselineCommands: state.baselineCommands,
								baselineEnableRules: state.baselineEnableRules,
								baselineDisplayRules: state.baselineDisplayRules,
								languageCode: state.baseLanguageCode,
								guard,
								entity: {
									logicalName: scope,
									schemaName: draft.entity.schemaName,
									displayName: draft.entity.displayName,
								},
								locations: ENTITY_LOCATIONS.map((l) => ({
									current: state.ribbons[l],
									baseline: state.baseline[l],
								})),
								plan,
							},
							progress,
						);
						rememberPublish(connectionUrl, scope, result.changedKeys);
						const v = result.verification;
						if (v) verified.push({ scope, result: v });
						// The layer lacks or differs from what was imported: the draft is the only
						// copy of these edits (the entity isn't on the canvas), so it stays (#115 review).
						if (v && (v.missing.length > 0 || v.differing.length > 0)) {
							logs.logWarn(
								"publish",
								`${scope}: the published layer doesn't match what was imported, so its draft is kept. Open the entity to check it.`,
							);
						} else {
							// The draft key holds its org: the right draft also after a switch mid-import.
							deleteDraft(draft.key);
						}
						draftsPublished++;
					} else {
						// The draft is as loaded (prepareDraftPublish refuses one that still differs).
						logs.logInfo(
							"publish",
							`${scope}: its draft holds nothing the server doesn't have; the draft is removed.`,
						);
						deleteDraft(draft.key);
					}
					setStatusMap((prev) => ({ ...prev, [scope]: "success" }));
				} catch (err) {
					failScope(scope, err, `Ribbon publish (${scope})`);
				}
			}
			setRunDraftCount(draftsPublished);
			if (draftRun.length > 0) {
				setDraftNames([]);
				setDraftsRead((n) => n + 1);
			}

			if (includeApplicationRibbon && !switched() && signal.aborted) {
				skipCancelled("Application ribbon");
			} else if (includeApplicationRibbon && !switched()) {
				const scope = "Application ribbon";
				setStatusMap((prev) => ({ ...prev, [scope]: "publishing" }));
				try {
					const result = await publishRibbon(
						{
							...common,
							guard,
							entity: null,
							locations: [
								{ current: ribbons.Application, baseline: baseline.Application },
							],
							ribbonCustomizationIds: solutionRibbonComponentIds ?? [],
							plan: appPlan,
						},
						progress,
					);
					published.push("Application");
					importedLayers.application = result.parts;
					if (result.verification) verified.push({ scope, result: result.verification });
					setStatusMap((prev) => ({ ...prev, [scope]: "success" }));
				} catch (err) {
					failScope(scope, err, "Application ribbon publish");
				}
			} else if (!appPlan.hasChanges) {
				published.push("Application"); // nothing changed there
			}

			// The modern commands (#210): written in order; a failure leaves it and the rest pending.
			let modernWritten: {
				created: Map<string, string>;
				updated: Map<string, string | undefined>;
				deleted: string[];
			} | null = null;
			if (scopes.includes(MODERN_SCOPE) && activeEntity) {
				const scope = MODERN_SCOPE;
				if (signal.aborted) skipCancelled(scope);
				else {
					setStatusMap((prev) => ({ ...prev, [scope]: "publishing" }));
					const pending = useRibbonStore.getState().modernChanges;
					const result = await publishModernChanges(
						pending,
						{
							entityLogicalName: activeEntity.logicalName,
							entityMetadataId: activeEntity.metadataId,
							solutionUniqueName: activeSolution.uniqueName,
							publisherPrefix: activeSolution.publisherPrefix || publisherPrefix,
							connection: connectionUrl,
						},
						guard,
						{ signal, progress },
					);
					if (!switched()) {
						markModernPublished(result.done, result.created);
						const done = new Set(result.done);
						modernWritten = {
							created: result.created,
							updated: result.updated,
							deleted: pending
								.filter((c) => c.kind === "delete" && done.has(modernChangeKey(c)))
								.map((c) => c.id),
						};
					}
					if (result.cancelled) skipCancelled(scope);
					else if (result.error)
						failScope(
							scope,
							new Error(
								`${result.error.message} ${result.done.length > 0 ? `The ${plural(result.done.length, "change")} before it ${result.done.length === 1 ? "was" : "were"} written. ` : ""}The rest stay pending: publish again to try them.`,
							),
							"Modern commands publish",
						);
					else setStatusMap((prev) => ({ ...prev, [scope]: "success" }));
				}
			}

			// Publishing everything can't be stopped once it starts: no Cancel from here on.
			setCancellable(false);
			if (!hadError && publishStrategy === "allAsync" && signal.aborted) {
				skipCancelled("Publish all customizations");
			} else if (!hadError && publishStrategy === "allAsync") {
				try {
					await publishAllAsync(progress, { guard });
				} catch (err) {
					hadError = true;
					errors.push({ scope: "Publish all customizations", message: fmt(err) });
				}
			}

			if (switched()) {
				// The store holds the new connection's (empty) workspace now: nothing of
				// this run belongs in it.
				if (
					includeApplicationRibbon &&
					!errors.some((e) => e.scope === "Application ribbon")
				)
					errors.push({
						scope: "Application ribbon",
						message: "Not published: the tool's connection changed during the publish.",
					});
				setVerifications(verified);
				setErrorMessages(errors);
				setDone(false);
				setPublishing(false);
				return;
			}

			// Only scopes that were actually imported (or had nothing to import) are
			// marked as published; anything else keeps its pending changes.
			markPublished(published, importedLayers);
			// Re-read the layers that were published so ownership, labels and the
			// "Hidden by customizations" list match the server (#47, #48).
			// A failed read (null) keeps what markPublished recorded rather than
			// forgetting the layer (which would block Rename and Delete, #33 review).
			if (activeEntity && published.includes("HomepageGrid") && entityPlan?.hasChanges) {
				const snapshot = await fetchLayerSnapshot(activeEntity.logicalName);
				if (snapshot) setLayerSnapshot("entity", snapshot);
			}
			if (published.includes("Application") && includeApplicationRibbon) {
				const snapshot = await fetchLayerSnapshot(null);
				if (snapshot) setLayerSnapshot("application", snapshot);
			}
			// Read the modern commands back (#210): Dataverse returns a write a few seconds late.
			if (modernWritten) {
				const { created, updated, deleted } = modernWritten;
				const selected = useModernCommandStore.getState().selectedCommandId;
				const shown = await reloadModernCommands(
					selected ? (created.get(selected) ?? undefined) : undefined,
					(rows) =>
						[...created.values()].every((id) => rows.some((r) => r.id === id)) &&
						deleted.every((id) => !rows.some((r) => r.id === id)) &&
						// An updated row reads back with a version other than the one it had.
						[...updated].every(([id, was]) =>
							rows.some(
								(r) => r.id === id && (was === undefined || r.version !== was),
							),
						),
				);
				if (!shown)
					logs.logInfo(
						"publish",
						"Dataverse didn't return all the modern command changes yet: reload the entity in a minute to see them.",
					);
			}
			if (!hadError) setProgressMessage("Done.");
			setVerifications(verified);
			setErrorMessages(errors);
			setDone(!hadError);
			setPublishing(false);
		});

	const handleClose = () => {
		setPublishing(false);
		setStatusMap({});
		setRunScopes([]);
		setDone(false);
		setProgressMessage("");
		setErrorMessages([]);
		setVerifications([]);
		setCheckState("idle");
		setCheckFindings([]);
		setCheckXml([]);
		setCheckError("");
		setView("summary");
		setImportLog(null);
		setOpenSections([]);
		setTarget({ confirmed: false });
		setPublishStrategy("targeted");
		setPublishAllConfirmed(false);
		setDraftNames([]);
		setRunDraftCount(0);
		// Logged with the publish it was written for, not again with the next one.
		setPublishComment("");
		// A new target block next time: the dialog's content can stay mounted after
		// it closes (a closing animation that never ends in a background window),
		// and the old block would neither report again nor forget a typed word.
		setTargetRead((n) => n + 1);
		closeBulkPublish();
	};

	const appRibbonPending = appPlan.hasChanges && !solutionSupportsAppRibbon;
	const problems = unsupported.length + (canCheck ? checkErrors.length : 0);
	const checkWarningCount = canCheck
		? checkWarnings.length + schemaFindings.length + (checkState === "failed" ? 1 : 0)
		: 0;
	// Problems open by themselves when there are any (#188).
	React.useEffect(() => {
		if (problems > 0)
			setOpenSections((open) => (open.includes("problems") ? open : ["problems", ...open]));
	}, [problems]);

	// Why Publish can't run, said where the summary starts (#188). The Production
	// confirmation (#121) says so in its own block below.
	const blocked: {
		intent: "error" | "warning" | "info";
		title: string;
		text: React.ReactNode;
		action?: React.ReactNode;
	} | null = !activeSolution
		? {
				intent: "warning",
				title: "Choose a solution",
				text: "Publishing imports into a solution: choose one in the top bar first.",
			}
		: baseLanguageUnknown
			? {
					intent: "error",
					title: "Reload the entity first",
					text: "The organization's base language couldn't be read when the entity loaded, so labels are shown in English. Publishing now could write English texts as the base language's titles.",
				}
			: unsupported.length > 0
				? {
						intent: "error",
						title: `${plural(unsupported.length, "change")} can't be published yet`,
						text: `Undo ${unsupported.length === 1 ? "it" : "them"} to publish the rest. Problems below says what each one is.`,
					}
				: canCheck && checkErrors.length > 0
					? {
							intent: "error",
							title: `The check found ${plural(checkErrors.length, "problem")}`,
							text: `In what this publish would import. Fix ${checkErrors.length === 1 ? "it" : "them"}, then open Publish again; Problems below lists ${checkErrors.length === 1 ? "it" : "them"}.`,
						}
					: scopes.length === 0 && selectedDrafts.length === 0
						? appRibbonPending
							? {
									intent: "warning",
									title: "The application ribbon can't be published from this solution",
									text: (
										<>
											It doesn&apos;t include the Application Ribbons
											component. In make.powerapps.com open the solution,
											choose{" "}
											<strong>Add existing → Application Ribbons</strong>,
											then reload here.
										</>
									),
								}
							: {
									intent: "info",
									title: "Nothing to publish",
									text:
										drafts.length > 0
											? "Every change on this entity is already published. To publish another entity's draft, tick it below."
											: "Every change on this entity is already published.",
								}
						: publishAllBlocked
							? {
									intent: "warning",
									title: "Confirm publishing everything",
									text: `Tick the confirmation under Options to publish every unpublished customization in ${connectionName}.`,
									action: (
										<Button
											size="small"
											onClick={() => {
												setPublishStrategy("targeted");
												setPublishAllConfirmed(false);
											}}
										>
											Only these ribbons
										</Button>
									),
								}
							: null;

	const tableName = activeEntity?.displayName || activeEntity?.logicalName;
	const publishesTable = !!activeEntity && !!entityPlan?.hasChanges;
	const title =
		publishesTable && includeApplicationRibbon
			? `Publish ${tableName} and the application ribbon`
			: !publishesTable && includeApplicationRibbon
				? "Publish the application ribbon"
				: !publishesTable && selectedDrafts.length > 0
					? "Publish other entities' drafts"
					: tableName
						? `Publish ${tableName}`
						: "Publish";
	// "Publish 3 changes and 2 entities' drafts": a draft's changes are counted when it is loaded.
	const draftsLabel = plural(selectedDrafts.length, "entity's draft", "entities' drafts");
	const publishLabel = publishing
		? "Publishing…"
		: changes.length > 0 && selectedDrafts.length > 0
			? `Publish ${plural(changes.length, "change")} and ${draftsLabel}`
			: changes.length > 0
				? `Publish ${plural(changes.length, "change")}`
				: selectedDrafts.length > 0
					? `Publish ${draftsLabel}`
					: "Publish";
	const publishedTitle = (() => {
		const to =
			tableName && runScopes.includes(activeEntity?.logicalName ?? "")
				? ` to ${tableName}`
				: "";
		const others = plural(runDraftCount, "other entity's draft", "other entities' drafts");
		if (runCount > 0 && runDraftCount > 0)
			return `Published ${plural(runCount, "change")}${to}, and ${others}`;
		if (runDraftCount > 0)
			return `Published ${plural(runDraftCount, "entity's draft", "entities' drafts")}`;
		// Only drafts that matched the server: nothing was imported (their drafts are removed).
		if (runCount === 0 && runScopes.length > 0 && !runScopes.includes(APPLICATION_SCOPE))
			return "Nothing left to publish: the server already has these drafts";
		return `Published ${plural(runCount, "change")}${to}`;
	})();
	const editing = !publishing && !done;
	const failedScopes = errorMessages.filter((e) => !e.cancelled);
	const cancelledScopes = errorMessages.filter((e) => e.cancelled);

	return (
		<AppDialog
			open={bulkPublishOpen}
			onOpenChange={(open) => !open && !publishing && handleClose()}
			// XML reads better wide, as in the editor drawer (#229).
			size={view === "summary" ? "medium" : "large"}
			title={
				view === "xml"
					? "What publishing imports"
					: view === "log" && importLog
						? `Import log: ${importLog.scope}`
						: title
			}
			startActions={
				editing ? (
					view === "summary" ? (
						<Button
							appearance="subtle"
							icon={<CodeRegular />}
							onClick={() => setView("xml")}
						>
							View XML
						</Button>
					) : (
						<Button
							appearance="subtle"
							icon={<ArrowLeftRegular />}
							onClick={() => setView("summary")}
						>
							Back to summary
						</Button>
					)
				) : undefined
			}
			actions={
				<>
					{publishing ? (
						// Stops the publish (#107); the dialog stays open to say what happened.
						<Button
							appearance="secondary"
							onClick={cancelPublish}
							disabled={!cancellable || cancelling}
						>
							{cancelling ? "Cancelling…" : "Cancel"}
						</Button>
					) : (
						<Button appearance="secondary" onClick={handleClose}>
							{done ? "Close" : "Cancel"}
						</Button>
					)}
					{!done && (
						<Button
							appearance="primary"
							onClick={startPublish}
							disabled={
								publishing ||
								!activeSolution ||
								(scopes.length === 0 && selectedDrafts.length === 0) ||
								unsupported.length > 0 ||
								checkBlocks ||
								!targetConfirmed ||
								baseLanguageUnknown ||
								publishAllBlocked
							}
						>
							{publishLabel}
						</Button>
					)}
				</>
			}
		>
			{view === "log" && importLog ? (
				<div className={styles.content}>
					<Text>
						What Dataverse recorded for import job {importLog.importJobId}: each
						component it processed, with its result.
					</Text>
					{importLog.error !== undefined ? (
						<MessageBar intent="error" layout="multiline">
							<MessageBarBody>
								The import log couldn&apos;t be read: {importLog.error}
							</MessageBarBody>
						</MessageBar>
					) : importLog.xml === undefined ? (
						<Spinner
							size="tiny"
							labelPosition="after"
							label="Reading the import log…"
						/>
					) : importLog.xml === null ? (
						<MessageBar intent="info" layout="multiline">
							<MessageBarBody>
								There&apos;s no import log for this import. Dataverse writes one
								once it starts importing the solution; a solution file it rejects
								outright has none.
							</MessageBarBody>
						</MessageBar>
					) : (
						<div className={styles.options}>
							<div className={styles.xmlHeader}>
								<Text weight="semibold">{importLog.scope}</Text>
								<Button
									size="small"
									appearance="subtle"
									icon={<CopyRegular />}
									onClick={() => void copyText(importLog.xml ?? "")}
								>
									Copy
								</Button>
							</div>
							<div className={styles.xml}>
								<MonacoEditor language="xml" value={importLog.xml} readOnly />
							</div>
						</div>
					)}
				</div>
			) : view === "xml" && editing ? (
				<div className={styles.content}>
					<Text>
						The complete RibbonDiffXml each import writes: your solution&apos;s layer as
						it is now, with your changes merged in.
					</Text>
					{canCheck && checkState === "running" ? (
						<Spinner size="tiny" labelPosition="after" label="Building the XML…" />
					) : checkXml.length === 0 ? (
						<MessageBar intent="info" layout="multiline">
							<MessageBarBody>
								{canCheck && checkState === "failed"
									? `The XML couldn't be built: ${checkError}`
									: "The XML is built once there is something to publish and nothing blocks it."}
							</MessageBarBody>
						</MessageBar>
					) : (
						checkXml.map((x) => (
							<div key={x.scope} className={styles.options}>
								<div className={styles.xmlHeader}>
									<Text weight="semibold">{x.scope}</Text>
									<Button
										size="small"
										appearance="subtle"
										icon={<CopyRegular />}
										onClick={() => void copyText(x.xml)}
									>
										Copy
									</Button>
								</div>
								<div className={styles.xml}>
									<MonacoEditor language="xml" value={x.xml} readOnly />
								</div>
							</div>
						))
					)}
				</div>
			) : (
				<div className={styles.content}>
					{editing && blocked && (
						<MessageBar intent={blocked.intent} layout="multiline">
							<MessageBarBody>
								<MessageBarTitle>{blocked.title}</MessageBarTitle>
								{blocked.text}
							</MessageBarBody>
							{blocked.action && (
								<MessageBarActions>{blocked.action}</MessageBarActions>
							)}
						</MessageBar>
					)}

					{editing && changes.length > 0 && (
						<div className={styles.options}>
							<Text weight="semibold">
								{plural(changes.length, "change")} to publish
							</Text>
							<ul className={styles.changes} aria-label="Changes to publish">
								{changes.map((c, i) => {
									const badge = CHANGE_BADGE[c.kind];
									return (
										<li key={i} className={styles.change}>
											<span className={styles.changeIcon} aria-hidden="true">
												{badge.icon}
											</span>
											<Text className={styles.changeText}>
												{c.action} <strong>{c.name}</strong>
												{c.detail ? ` ${c.detail}` : ""}
											</Text>
											<Badge
												appearance="tint"
												color={badge.color}
												size="medium"
												className={styles.badge}
											>
												{badge.text}
											</Badge>
										</li>
									);
								})}
							</ul>
						</div>
					)}

					{editing && drafts.length > 0 && (
						<div className={styles.options}>
							<Text weight="semibold">Other entities with unpublished changes</Text>
							<Text>
								Drafts you kept in this solution. Ticked ones are published one at a
								time{publishesTable ? ", after this entity" : ""}, as if you opened
								each one and published it.
							</Text>
							<div role="group" aria-label="Other entities with unpublished changes">
								{drafts.map((d) => {
									const name = d.entity.logicalName;
									const when = savedWhen(d.savedAt);
									return (
										<Checkbox
											key={name}
											checked={draftNames.includes(name)}
											onChange={(_, data) =>
												setDraftNames((names) =>
													data.checked
														? [...names.filter((n) => n !== name), name]
														: names.filter((n) => n !== name),
												)
											}
											label={
												<>
													<strong>{d.entity.displayName || name}</strong>{" "}
													({name}){when ? `, ${when}` : ""}
												</>
											}
										/>
									);
								})}
							</div>
						</div>
					)}

					{editing && canCheck && checkState === "running" && (
						<Spinner
							size="tiny"
							labelPosition="after"
							label="Checking what this publish would import…"
						/>
					)}

					{editing && (
						<TargetScope
							key={targetRead}
							rows={[
								{
									label: "Solution",
									value: activeSolution ? (
										<Text weight="semibold">
											{activeSolution.friendlyName ||
												activeSolution.uniqueName}
										</Text>
									) : (
										<Text>None selected</Text>
									),
								},
							]}
							confirmWord={confirmWord}
							onConfirmationChange={onTargetChange}
						/>
					)}

					{editing && (
						<Accordion
							multiple
							collapsible
							openItems={openSections}
							onToggle={(_, d) => setOpenSections(d.openItems as string[])}
						>
							{problems > 0 && (
								<AccordionItem value="problems">
									<AccordionHeader>Problems · {problems}</AccordionHeader>
									<AccordionPanel>
										{unsupported.length > 0 && (
											<>
												<Text block>
													These changes can&apos;t be published yet; undo
													them:
												</Text>
												<ul className={styles.list}>
													{unsupported.map((u) => (
														<li key={u}>{u}</li>
													))}
												</ul>
											</>
										)}
										{canCheck && checkErrors.length > 0 && (
											<FindingList
												findings={checkErrors}
												showScope={showFindingScope}
											/>
										)}
									</AccordionPanel>
								</AccordionItem>
							)}
							{checkWarningCount > 0 && (
								<AccordionItem value="warnings">
									<AccordionHeader>
										Warnings · {checkWarningCount}
									</AccordionHeader>
									<AccordionPanel>
										<Text block>You can still publish.</Text>
										{checkState === "failed" && (
											<Text block>
												The check before publishing couldn&apos;t complete (
												{checkError}). Publishing runs it again before
												anything is imported.
											</Text>
										)}
										<FindingList
											findings={checkWarnings}
											showScope={showFindingScope}
										/>
										{schemaFindings.length > 0 && (
											<>
												<Text block weight="semibold">
													Microsoft&apos;s ribbon schema
												</Text>
												<Text block>
													Microsoft&apos;s schema from 2017 doesn&apos;t
													allow these. Dataverse may still accept them; if
													it rejects the import, Publish shows its error.
												</Text>
												<FindingList
													findings={schemaFindings}
													showScope={showFindingScope}
												/>
											</>
										)}
									</AccordionPanel>
								</AccordionItem>
							)}
							<AccordionItem value="info">
								<AccordionHeader>
									Good to know ·{" "}
									{warnings.length +
										1 +
										(appRibbonPending &&
										(scopes.length > 0 || selectedDrafts.length > 0)
											? 1
											: 0) +
										(schemaNote ? 1 : 0)}
								</AccordionHeader>
								<AccordionPanel>
									<ul className={styles.list}>
										<li>
											Publishing writes this entity&apos;s complete ribbon
											customization: what is already published, plus your
											changes. Ribbon changes imported elsewhere but not
											published are published first, so they are kept. Each
											ribbon is imported twice so Unified Interface picks up
											the change.
										</li>
										{appRibbonPending &&
											(scopes.length > 0 || selectedDrafts.length > 0) && (
												<li>
													Your application ribbon changes stay pending:
													this solution doesn&apos;t include the
													Application Ribbons component. In
													make.powerapps.com open the solution, choose{" "}
													<strong>
														Add existing → Application Ribbons
													</strong>
													, then reload here.
												</li>
											)}
										{warnings.map((w) => (
											<li key={w}>{w}</li>
										))}
										{schemaNote && <li>{schemaNote}</li>}
									</ul>
								</AccordionPanel>
							</AccordionItem>
							<AccordionItem value="options">
								<AccordionHeader>Options</AccordionHeader>
								<AccordionPanel className={styles.options}>
									<Field label="Also publish">
										<Dropdown
											value={
												publishStrategy === "targeted"
													? "Only these ribbons"
													: "Every unpublished customization"
											}
											selectedOptions={[publishStrategy]}
											onOptionSelect={(_, data) => {
												if (
													data.optionValue === "targeted" ||
													data.optionValue === "allAsync"
												) {
													setPublishStrategy(data.optionValue);
													setPublishAllConfirmed(false);
												}
											}}
										>
											<Option value="targeted">Only these ribbons</Option>
											<Option value="allAsync">
												Every unpublished customization
											</Option>
										</Dropdown>
									</Field>
									{publishStrategy === "allAsync" && (
										<MessageBar intent="warning" layout="multiline">
											<MessageBarBody>
												<Text block>
													This publishes <strong>every</strong>{" "}
													unpublished customization in{" "}
													<strong>{connectionName}</strong>, not only
													these ribbons: forms, views, entities and other
													people&apos;s work in progress included.
												</Text>
												<Checkbox
													checked={publishAllConfirmed}
													onChange={(_, d) =>
														setPublishAllConfirmed(d.checked === true)
													}
													label={`Publish all unpublished customizations in ${connectionName}`}
												/>
											</MessageBarBody>
										</MessageBar>
									)}
									<Switch
										label="Increment solution version"
										checked={incrementSolutionVersion}
										onChange={(_, d) =>
											setIncrementSolutionVersion(d.checked === true)
										}
									/>
									<Field label="Solution version">
										<Input
											value={
												incrementSolutionVersion
													? nextVersion
													: solutionVersion
											}
											onChange={(_, d) => setSolutionVersion(d.value)}
											disabled={incrementSolutionVersion}
										/>
									</Field>
									<Field
										label="Publish comment"
										hint="Written to the Console log with this publish; it isn't stored in Dataverse."
									>
										<Textarea
											resize="vertical"
											value={publishComment}
											onChange={(_, d) => setPublishComment(d.value)}
										/>
									</Field>
								</AccordionPanel>
							</AccordionItem>
						</Accordion>
					)}

					{editing && scopes.length > 0 && (
						<Caption1 className={styles.timing}>
							Publishing takes 1–4 minutes. Users may need to refresh to see the
							change.
						</Caption1>
					)}

					{cancelledScopes.length > 0 && (
						<MessageBar intent="warning" layout="multiline">
							<MessageBarBody>
								<MessageBarTitle>Publish cancelled</MessageBarTitle>
								{cancelledScopes.some((e) => e.mayStillFinish)
									? "An import that was already running may still finish in Dataverse. Check Solutions › History before you publish again."
									: "What didn't publish stays to publish."}
								<ScopeErrorList
									errors={cancelledScopes}
									onViewLog={openImportLog}
								/>
							</MessageBarBody>
						</MessageBar>
					)}

					{failedScopes.length > 0 && (
						<MessageBar intent="error" layout="multiline">
							<MessageBarBody>
								<MessageBarTitle>
									Publish failed ({plural(failedScopes.length, "error")})
								</MessageBarTitle>
								<ScopeErrorList errors={failedScopes} onViewLog={openImportLog} />
								<div style={{ marginTop: tokens.spacingVerticalS }}>
									Full details are in the <strong>Console</strong> tab of the
									bottom panel.
								</div>
							</MessageBarBody>
						</MessageBar>
					)}

					{done && (
						<MessageBar intent="success" layout="multiline">
							<MessageBarBody>
								<MessageBarTitle>{publishedTitle}</MessageBarTitle>
								Unified Interface can take up to about 25 minutes to show it. To see
								it sooner, run <strong>Regenerate ribbon metadata</strong> in
								Command Checker, or hard-refresh the page (Ctrl+F5).
								{/* The application ribbon's commands follow later still, whatever is refreshed (#306). */}
								{verifications.some((v) =>
									v.result.message.includes(APPLICATION_COMMANDS_LAG),
								) && " The application ribbon's commands take longer: see below."}
							</MessageBarBody>
						</MessageBar>
					)}

					{verifications.map((v) => (
						<MessageBar
							key={v.scope}
							intent={v.result.ok ? "success" : "warning"}
							layout="multiline"
						>
							<MessageBarBody>
								<strong>{v.scope}:</strong> {v.result.message}
							</MessageBarBody>
							{v.result.importJobId && (
								<MessageBarActions>
									<Button
										size="small"
										icon={<DocumentSearchRegular />}
										onClick={() =>
											openImportLog({
												scope: v.scope,
												message: v.result.message,
												importJobId: v.result.importJobId,
											})
										}
									>
										View import log
									</Button>
								</MessageBarActions>
							)}
						</MessageBar>
					))}

					{/* After a failed or cancelled run too, so each scope's outcome stays visible. */}
					{(publishing || done || errorMessages.length > 0) && runScopes.length > 0 && (
						<div className={styles.progressList}>
							{runScopes.map((scope) => {
								const status = statusMap[scope] ?? "pending";
								return (
									<div key={scope} className={styles.progressRow}>
										<Badge
											appearance="filled"
											color={STATUS_COLOR[status]}
											size="medium"
											className={styles.badge}
										>
											{STATUS_TEXT[status]}
										</Badge>
										<Text>{scope}</Text>
										{status === "publishing" && (
											<ProgressBar thickness="large" style={{ flex: 1 }} />
										)}
									</div>
								);
							})}
							{progressMessage && publishing && (
								<Text className={styles.timing}>{progressMessage}</Text>
							)}
						</div>
					)}
				</div>
			)}
		</AppDialog>
	);
};

export default BulkPublishModal;
