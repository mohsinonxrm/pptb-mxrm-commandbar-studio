import { useModernCommandStore } from "@/store/modernCommandStore";
import { useRibbonStore } from "@/store/ribbonStore";
import { useSessionStore } from "@/store/sessionStore";
import { useEffectiveModernCommands, useInModernSolution } from "@/hooks/useModernCommands";
import { isPendingId } from "@/services/modernChanges";
import {
	draftOfCommand,
	modernCustomisability,
	modernEditability,
	type ModernCommandDraft,
} from "@/services/modernCommandDraft";
import type { ModernCommand } from "@/types/modernCommand";

/**
 * What CBS can do with a modern command, and the changes it stages (#208, #209), for every
 * surface that offers them: its Properties and the command designer's toolbar (#303).
 */
export function useModernCommandActions(command: ModernCommand) {
	const commands = useEffectiveModernCommands();
	const stage = useRibbonStore((s) => s.stageModernChange);
	const openDialog = useModernCommandStore((s) => s.openDialog);
	const solution = useSessionStore((s) => s.activeSolution);
	const solutionName = solution?.friendlyName;
	// In the solution, or will be once Publish writes the pending changes.
	const inSolution = useInModernSolution(command.id);
	const loaded = useModernCommandStore((s) => s.commands.find((c) => c.id === command.id));
	const writable = !!solution && !solution.isManaged;
	const editability = modernEditability(command, inSolution, solutionName);
	const canEdit = writable && editability.editable;
	// Microsoft's or another solution's command: customised in an Active layer over it (#209).
	const canCustomise =
		writable && modernCustomisability(command).customisable && command.pending !== "revert";
	const migrated = command.origin !== "default";
	// A menu's group and items go with it.
	const withDescendants = (id: string): string[] => [
		id,
		...commands.filter((c) => c.parentId === id).flatMap((c) => withDescendants(c.id)),
	];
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
				iconWas: loaded ? (loaded.iconWebResourceName ?? "") : undefined,
				original: original ?? draft,
			},
			{ op: "Customise modern command", target: command.label },
		);
	};
	/** Hide or show it: a layer over one that isn't yours, a change to yours. */
	const canToggleHidden = canCustomise || canEdit;
	const toggleHidden = () => {
		if (canCustomise) {
			customise({ hidden: !command.hidden });
			return;
		}
		if (!canEdit) return;
		const { draft } = draftOfCommand(command);
		stage(
			{
				kind: "update",
				id: command.id,
				draft: { ...draft, hidden: !command.hidden },
				label: command.label,
				version: command.version,
				// As loaded, not as shown with earlier edits applied (#369 review).
				iconWas: loaded ? (loaded.iconWebResourceName ?? "") : undefined,
			},
			{
				op: command.hidden ? "Show modern command" : "Hide modern command",
				target: command.label,
			},
		);
	};
	/** Deletes yours, with its menu's group and items (ask first). */
	const remove = () => {
		if (!canEdit) return;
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
	};
	return {
		commands,
		solution,
		solutionName,
		inSolution,
		loaded,
		writable,
		editability,
		canEdit,
		canCustomise,
		migrated,
		withDescendants,
		customise,
		canToggleHidden,
		toggleHidden,
		remove,
	};
}
