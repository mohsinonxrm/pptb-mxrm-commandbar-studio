import { isMenuNotYours, MENU_NOT_YOURS_NOTE } from "@/utils/ribbonMenu";
import {
	Menu,
	MenuDivider,
	MenuGroupHeader,
	MenuItem,
	MenuList,
	MenuPopover,
	MenuTrigger,
	makeStyles,
	tokens,
} from "@fluentui/react-components";
import {
	AppsAddInRegular,
	ArrowMoveRegular,
	CopyRegular,
	DeleteRegular,
	EditRegular,
	EyeOffRegular,
	EyeRegular,
	ImageRegular,
	TranslateRegular,
} from "@fluentui/react-icons";
import { CustomiseMenuItems } from "@/components/ribbon-canvas/CustomiseMenuItems";
import { useButtonActions } from "@/hooks/useButtonActions";
import { useDisplayText } from "@/hooks/useDisplayText";
import { isOverrideLocked, useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { useUIStore } from "@/store/uiStore";
import { CONTROL_KIND_LABELS, isReadOnlyControlKind } from "@/utils/controlKinds";
import { moveTargets } from "@/utils/moveTargets";
import { canDeleteControl, isGlobalOobReadOnly } from "@/utils/ribbonProvenance";
import type { RibbonButton, RibbonLocation, RibbonTab } from "@/types/ribbon";
import { newButtonBlockedReason } from "@/utils/globalTab";

/**
 * The one menu for a ribbon button (#182, #190), wherever it is shown: the
 * Classic and Modern canvases now, Properties, the Edit-mode tree and the
 * Simulate preview later. It opens at the button's element (so Shift+F10 and
 * the Menu key work, not only a right-click), always lists the same items in
 * the same order, moves through a "Move to" submenu, and asks before Delete.
 */

export interface ButtonMenuTarget {
	button: RibbonButton;
	groupId: string;
	/** The element the menu opens against: the tile or chip that was used. */
	anchor: HTMLElement;
}

interface ButtonContextMenuProps {
	location: RibbonLocation;
	tab: RibbonTab;
	/** null when closed. */
	target: ButtonMenuTarget | null;
	onClose: () => void;
	/** Items of the surface it's opened on, first (the command designer's bar: add, move). */
	leading?: React.ReactNode;
}

const useStyles = makeStyles({
	danger: { color: tokens.colorPaletteRedForeground1 },
	note: { maxWidth: "280px", whiteSpace: "normal" },
});

export function ButtonContextMenu({
	location,
	tab,
	target,
	onClose,
	leading,
}: ButtonContextMenuProps) {
	const styles = useStyles();
	const captionOf = useDisplayText();
	const locLabels = useRibbonStore((s) => s.locLabels);
	const lang = useRibbonStore((s) => s.baseLanguageCode);
	const baseline = useRibbonStore((s) => s.baseline);
	const customizeOobButton = useRibbonStore((s) => s.customizeOobButton);
	// Its override is being removed, or was (#324): no new one until the entity is reloaded.
	const overrideLocked = useRibbonStore((s) => !!target && isOverrideLocked(s, target.button.id));
	const duplicateButton = useRibbonStore((s) => s.duplicateButton);
	const moveButton = useRibbonStore((s) => s.moveButton);
	const selectButtonInContext = useSelectionStore((s) => s.selectButtonInContext);
	const openIconPicker = useUIStore((s) => s.openIconPicker);
	const openLocalizationEditor = useUIStore((s) => s.openLocalizationEditor);
	// The dialogs outlive the menu, so they keep their own copy of the target.
	const actions = useButtonActions(location);

	const textOf = (b: RibbonButton) =>
		captionOf(b.label, locLabels, undefined, b.source?.labelToken);

	const menu =
		target &&
		(() => {
			const { button, groupId } = target;
			const locked = isGlobalOobReadOnly(location, tab.id, button);
			const readOnlyKind = isReadOnlyControlKind(button.kind);
			// Not into a global command bar group that wouldn't show it (#166)
			const targets = moveTargets(tab, groupId, button.id, locLabels, lang, captionOf).filter(
				(t) => !newButtonBlockedReason(location, tab.id, t.groupId),
			);
			const run = (action: () => void) => () => {
				action();
				onClose();
			};
			return (
				<Menu
					open
					onOpenChange={(_, d) => !d.open && onClose()}
					positioning={{ target: target.anchor, position: "below", align: "start" }}
				>
					{/* The menu is opened from the canvas, not from a trigger of its own. */}
					<MenuTrigger disableButtonEnhancement>
						<span hidden />
					</MenuTrigger>
					<MenuPopover>
						<MenuList aria-label={`Actions for ${textOf(button)}`}>
							{leading && (
								<>
									{leading}
									<MenuDivider />
								</>
							)}
							{locked && (
								<MenuGroupHeader className={styles.note}>
									Microsoft&apos;s global command bar buttons can&apos;t be
									changed.
								</MenuGroupHeader>
							)}
							{!locked && readOnlyKind && (
								<MenuGroupHeader className={styles.note}>
									{CONTROL_KIND_LABELS[button.kind]}: shown read-only. You can
									hide, move or delete it.
								</MenuGroupHeader>
							)}
							<MenuItem
								icon={<EditRegular />}
								onClick={run(() =>
									selectButtonInContext(location, tab.id, groupId, button.id),
								)}
							>
								Edit properties
							</MenuItem>
							<MenuItem
								icon={<ImageRegular />}
								disabled={locked || readOnlyKind}
								onClick={run(() => {
									selectButtonInContext(location, tab.id, groupId, button.id);
									openIconPicker();
								})}
							>
								Change icon…
							</MenuItem>
							<MenuItem
								icon={<TranslateRegular />}
								disabled={locked || readOnlyKind}
								onClick={run(() => openLocalizationEditor(button.id))}
							>
								Edit labels…
							</MenuItem>
							<MenuDivider />
							{button.hidden ? (
								<MenuItem
									icon={<EyeRegular />}
									disabled={locked}
									onClick={run(() =>
										actions.show({ tabId: tab.id, groupId, button }),
									)}
								>
									Show button
								</MenuItem>
							) : (
								<MenuItem
									icon={<EyeOffRegular />}
									disabled={locked}
									onClick={run(() =>
										actions.hide({ tabId: tab.id, groupId, button }),
									)}
								>
									{button.oob ? "Hide button…" : "Hide button"}
								</MenuItem>
							)}
							{(button.origin === "oob" || button.origin === "managed") && (
								<MenuItem
									icon={<AppsAddInRegular />}
									disabled={locked || readOnlyKind || overrideLocked}
									onClick={run(() =>
										customizeOobButton(location, tab.id, groupId, button.id),
									)}
								>
									Create override…
								</MenuItem>
							)}
							<CustomiseMenuItems
								location={location}
								tabId={tab.id}
								groupId={groupId}
								button={button}
								onDone={onClose}
							/>
							<MenuDivider />
							<MenuItem
								icon={<CopyRegular />}
								disabled={
									locked || !!newButtonBlockedReason(location, tab.id, groupId)
								}
								subText={
									locked
										? undefined
										: newButtonBlockedReason(location, tab.id, groupId)
								}
								onClick={run(() =>
									duplicateButton(location, tab.id, groupId, button.id),
								)}
							>
								Duplicate
							</MenuItem>
							{targets.length === 0 || locked || isMenuNotYours(button) ? (
								<MenuItem
									icon={<ArrowMoveRegular />}
									disabled
									secondaryContent={
										locked
											? undefined
											: isMenuNotYours(button)
												? MENU_NOT_YOURS_NOTE
												: "No other groups"
									}
								>
									Move to
								</MenuItem>
							) : (
								<Menu>
									<MenuTrigger disableButtonEnhancement>
										<MenuItem icon={<ArrowMoveRegular />}>Move to</MenuItem>
									</MenuTrigger>
									<MenuPopover>
										<MenuList aria-label="Move to group">
											{targets.map((t) => (
												<MenuItem
													key={t.groupId}
													onClick={run(() => {
														const movedId = moveButton(
															{
																groupId,
																buttonId: button.id,
																tabId: tab.id,
																location,
															},
															{
																groupId: t.groupId,
																tabId: tab.id,
																location,
															},
														);
														// A button that isn't yours moves as a copy (#26): select the copy.
														if (movedId)
															selectButtonInContext(
																location,
																tab.id,
																t.groupId,
																movedId,
															);
													})}
												>
													{t.text}
												</MenuItem>
											))}
										</MenuList>
									</MenuPopover>
								</Menu>
							)}
							{canDeleteControl(button, baseline[location]) && (
								<>
									<MenuDivider />
									<MenuItem
										icon={<DeleteRegular className={styles.danger} />}
										className={styles.danger}
										disabled={locked}
										onClick={run(() =>
											actions.requestDelete({
												tabId: tab.id,
												groupId,
												button,
											}),
										)}
									>
										Delete…
									</MenuItem>
								</>
							)}
						</MenuList>
					</MenuPopover>
				</Menu>
			);
		})();

	return (
		<>
			{menu}
			{actions.dialogs}
		</>
	);
}
