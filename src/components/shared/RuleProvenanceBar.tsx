import { useState } from "react";
import {
	Badge,
	Button,
	MessageBar,
	MessageBarActions,
	MessageBarBody,
	Text,
	makeStyles,
	tokens,
} from "@fluentui/react-components";
import { useRibbonStore, type LayerScope, type RuleKind } from "@/store/ribbonStore";
import { COMMAND_PROVENANCE_LABEL } from "@/utils/commandProvenance";
import type { RuleProvenance } from "@/utils/ruleProvenance";
import { useRuleProvenance } from "@/hooks/useRuleProvenance";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";

const useStyles = makeStyles({
	row: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: tokens.spacingHorizontalS,
	},
});

const BADGE_COLOR: Record<
	RuleProvenance,
	"informative" | "warning" | "brand" | "danger" | "success"
> = {
	oob: "informative",
	customising: "warning",
	customised: "brand",
	uncustomising: "danger",
	custom: "success",
	reloadRequired: "danger",
};

const whereText = (scope: LayerScope) =>
	scope === "application"
		? "the application ribbon's layer (every entity)"
		: "this entity's layer";

/**
 * The rule's provenance with its Uncustomise / Undo uncustomise / Discard actions (#325), as the
 * command editor's bar (#31). Nothing for a rule that's out of the box and unchanged, or your own.
 */
export function RuleProvenanceBar({ kind, ruleId }: { kind: RuleKind; ruleId: string }) {
	const styles = useStyles();
	const info = useRuleProvenance(kind, ruleId);
	const uncustomiseRule = useRibbonStore((s) => s.uncustomiseRule);
	const discardRuleChanges = useRibbonStore((s) => s.discardRuleChanges);
	const edited = useRibbonStore((s) => {
		const [rules, baseline] =
			kind === "enable"
				? [s.enableRules, s.baselineEnableRules]
				: [s.displayRules, s.baselineDisplayRules];
		const current = rules.find((r) => r.id === ruleId);
		const loaded = baseline.find((r) => r.id === ruleId);
		return !!current && !!loaded && JSON.stringify(current) !== JSON.stringify(loaded);
	});
	// The action waiting for the user to confirm dropping their edits (#18: window.confirm
	// doesn't work in PPTB).
	const [pending, setPending] = useState<{
		what: string;
		confirmLabel: string;
		run: () => void;
	} | null>(null);
	if (!info || info.provenance === "oob" || info.provenance === "custom") return null;

	const confirmDropEdits = (what: string, confirmLabel: string, run: () => void) => {
		if (edited) setPending({ what, confirmLabel, run });
		else run();
	};

	const { provenance, scope } = info;
	const action =
		provenance === "customising" ? (
			<Button
				size="small"
				appearance="subtle"
				onClick={() =>
					confirmDropEdits("This deletes", "Discard changes", () =>
						discardRuleChanges(kind, ruleId),
					)
				}
			>
				Discard changes
			</Button>
		) : provenance === "customised" ? (
			<Button
				size="small"
				appearance="subtle"
				onClick={() =>
					confirmDropEdits("Uncustomising discards", "Uncustomise", () =>
						uncustomiseRule(kind, ruleId, scope),
					)
				}
			>
				Uncustomise
			</Button>
		) : provenance === "uncustomising" ? (
			<Button
				size="small"
				appearance="subtle"
				onClick={() => discardRuleChanges(kind, ruleId)}
			>
				Undo uncustomise
			</Button>
		) : null;

	const message: Record<
		"customising" | "customised" | "uncustomising" | "reloadRequired",
		string
	> = {
		customising:
			"On publish, this rule is copied into your layer and replaces the original there for every " +
			"command that uses it.",
		customised:
			`${whereText(scope).replace(/^./, (c) => c.toUpperCase())} has a copy of this rule that replaces ` +
			"the original. Uncustomise to remove the copy so the original applies again.",
		uncustomising:
			`On publish, the copy of this rule in ${whereText(scope)} is removed and the original applies ` +
			"again. Reload the entity after publishing to see the original definition.",
		reloadRequired:
			"Your layer's copy of this rule was removed, so the original applies. What is shown here is the " +
			"removed copy: reload the entity to load the original before changing it again.",
	};

	return (
		<>
			<MessageBar
				layout="multiline"
				intent={
					provenance === "uncustomising" || provenance === "reloadRequired"
						? "warning"
						: "info"
				}
			>
				<MessageBarBody>
					<div className={styles.row}>
						<Badge appearance="filled" color={BADGE_COLOR[provenance]} size="medium">
							{COMMAND_PROVENANCE_LABEL[provenance]}
						</Badge>
						<Text size={200}>{message[provenance]}</Text>
					</div>
				</MessageBarBody>
				{action && <MessageBarActions>{action}</MessageBarActions>}
			</MessageBar>
			{pending && (
				<ConfirmDialog
					open
					title="Discard unpublished changes?"
					confirmLabel={pending.confirmLabel}
					destructive
					onConfirm={() => {
						pending.run();
						setPending(null);
					}}
					onCancel={() => setPending(null)}
				>
					{pending.what} your unpublished changes to <code>{ruleId}</code>.
				</ConfirmDialog>
			)}
		</>
	);
}

export default RuleProvenanceBar;
