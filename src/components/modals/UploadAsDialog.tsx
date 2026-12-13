import { useEffect, useId, useMemo, useState } from "react";
import {
	Button,
	Caption1,
	Dropdown,
	Field,
	Input,
	Option,
	makeStyles,
	tokens,
} from "@fluentui/react-components";
import { AppDialog } from "@/components/shared/AppDialog";
import { useSessionStore } from "@/store/sessionStore";
import { fetchPublishers, type PublisherChoice } from "@/services/dataverse/solutionService";
import { defaultUploadPath, uploadNameProblem, webResourceName } from "@/utils/webResourceName";

/**
 * Upload as (#341): before a file is uploaded, choose the publisher whose prefix names it (the
 * working solution's, or another of the org's) and the path after it. The name is checked as
 * Dataverse checks it, and the whole name is shown before it's created.
 */

const useStyles = makeStyles({
	body: { display: "flex", flexDirection: "column", gap: tokens.spacingVerticalM },
	path: { display: "flex", alignItems: "center", gap: tokens.spacingHorizontalXS },
	prefix: { fontFamily: tokens.fontFamilyMonospace, color: tokens.colorNeutralForeground3 },
	grow: { flex: 1 },
	name: { fontFamily: tokens.fontFamilyMonospace, wordBreak: "break-all" },
});

export interface UploadAsDialogProps {
	/** The file to upload; null when closed. */
	file: File | null;
	/** The folder offered (the icon picker's SVGs go to `icons`). */
	folder?: string;
	onCancel(): void;
	onUpload(name: string): void;
}

/** Opened afresh for each file: nothing of the last one shows, not even for a frame (review). */
export function UploadAsDialog(props: UploadAsDialogProps) {
	const { file } = props;
	if (!file) return null;
	return (
		<UploadAsOpen
			key={`${file.name}|${file.size}|${file.lastModified}`}
			{...props}
			file={file}
		/>
	);
}

function UploadAsOpen({ file, folder, onCancel, onUpload }: UploadAsDialogProps & { file: File }) {
	const styles = useStyles();
	const previewId = useId();
	const connection = useSessionStore((s) => s.connectionUrl);
	const solution = useSessionStore((s) => s.activeSolution);
	const sessionPrefix = useSessionStore((s) => s.publisherPrefix);
	// As the dialog opened: a later change (another connection) doesn't rewrite what you chose.
	const [openedOn] = useState(connection);
	const [workingPrefix] = useState(
		() => solution?.publisherPrefix?.trim() || sessionPrefix?.trim() || "new",
	);
	const [publishers, setPublishers] = useState<PublisherChoice[]>([]);
	const [prefix, setPrefix] = useState(workingPrefix);
	const [path, setPath] = useState(() => defaultUploadPath(file.name, folder));

	// Another connection while it's open: the file was picked for the one before (#120), so it
	// isn't uploaded to this one.
	useEffect(() => {
		if (connection !== openedOn) onCancel();
	}, [connection, openedOn, onCancel]);

	useEffect(() => {
		let live = true;
		void fetchPublishers(openedOn).then((list) => {
			if (live) setPublishers(list);
		});
		return () => {
			live = false;
		};
	}, [openedOn]);

	// The working solution's publisher first, then the org's others; it's offered even when the
	// publishers can't be read.
	const choices = useMemo(() => {
		const working: PublisherChoice = {
			prefix: workingPrefix,
			name: solution?.publisherName || "The working solution's publisher",
			uniqueName: solution?.publisherUniqueName ?? "",
		};
		return [working, ...publishers.filter((p) => p.prefix !== workingPrefix)];
	}, [publishers, workingPrefix, solution]);
	const label = (p: PublisherChoice) =>
		`${p.name} (${p.prefix}_)${p.prefix === workingPrefix ? " — the working solution's" : ""}`;
	const chosen = choices.find((p) => p.prefix === prefix) ?? choices[0];
	const name = webResourceName(chosen.prefix, path);
	const problem = uploadNameProblem(path, name);

	return (
		<AppDialog
			open
			onOpenChange={(open) => !open && onCancel()}
			title={`Upload ${file.name}`}
			size="medium"
			actions={
				<>
					<Button appearance="secondary" onClick={onCancel}>
						Cancel
					</Button>
					<Button
						appearance="primary"
						disabled={!!problem}
						onClick={() => onUpload(name)}
					>
						Upload
					</Button>
				</>
			}
		>
			<div className={styles.body}>
				<Field
					label="Publisher"
					hint="Its prefix starts the web resource's name. It's added to your working solution whichever you choose."
				>
					<Dropdown
						value={label(chosen)}
						selectedOptions={[chosen.prefix]}
						onOptionSelect={(_, d) => d.optionValue && setPrefix(d.optionValue)}
					>
						{choices.map((p) => (
							<Option key={p.prefix} value={p.prefix} text={label(p)}>
								{label(p)}
							</Option>
						))}
					</Dropdown>
				</Field>
				<Field
					label="Name after the prefix"
					validationState={problem ? "error" : "none"}
					validationMessage={problem ?? undefined}
				>
					<div className={styles.path}>
						<span className={styles.prefix} aria-hidden>
							{chosen.prefix}_/
						</span>
						<Input
							className={styles.grow}
							value={path}
							aria-describedby={previewId}
							onChange={(_, d) => setPath(d.value)}
						/>
					</div>
				</Field>
				<Caption1 id={previewId} aria-live="polite">
					Uploaded as <span className={styles.name}>{name}</span>
				</Caption1>
			</div>
		</AppDialog>
	);
}
