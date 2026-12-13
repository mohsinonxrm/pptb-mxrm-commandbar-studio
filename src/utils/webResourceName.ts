/**
 * Web resource names for an upload (#341): a publisher's prefix, then a path. Dataverse accepts
 * letters, numbers, periods and non-consecutive forward slashes, and, checked live on CRM279420,
 * underscores and hyphens; a space is refused (0x8004F117).
 */

/** The folder an uploaded file goes in, by its extension. */
export function uploadFolder(fileName: string): string {
	const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
	if (["js", "css", "html", "htm", "xml", "xsl", "resx"].includes(ext)) return "scripts";
	if (["svg", "png", "jpg", "jpeg", "gif", "ico"].includes(ext)) return "icons";
	return "webresources";
}

/** A file name Dataverse takes: anything it refuses (spaces first) becomes an underscore. */
export function safeFileName(fileName: string): string {
	return fileName.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/_+/g, "_") || "file";
}

/** The path an upload is offered under, after the prefix: `scripts/my_file.js`. */
export function defaultUploadPath(fileName: string, folder = uploadFolder(fileName)): string {
	return `${folder}/${safeFileName(fileName)}`;
}

/** The whole name: `cbstest_/scripts/my_file.js`. */
export function webResourceName(prefix: string, path: string): string {
	return `${prefix}_/${path.replace(/^\/+/, "")}`;
}

/** Why a path can't be a web resource name, or null when it can. */
export function uploadPathProblem(path: string): string | null {
	if (!path.trim()) return "Give it a name.";
	if (/\s/.test(path)) return "A name can't have spaces.";
	if (/[^A-Za-z0-9_./-]/.test(path))
		return "A name can only have letters, numbers, underscores, hyphens, periods and slashes.";
	if (/\/\//.test(path)) return "A name can't have two slashes in a row.";
	if (path.startsWith("/") || path.endsWith("/"))
		return "A name can't start or end with a slash.";
	if (/\.(aspx|ascx|asmx|ashx)$/i.test(path))
		return "Dataverse doesn't allow .aspx, .ascx, .asmx or .ashx web resources.";
	// The browser would resolve them, so a reference to it would point somewhere else.
	if (path.split("/").some((seg) => seg === "." || seg === ".."))
		return "A folder can't be . or ..";
	return null;
}

/** Dataverse keeps a web resource's name in 256 characters. */
export const WEB_RESOURCE_NAME_MAX = 256;

/** Why the whole name can't be created, or null: the path's rules, then the length. */
export function uploadNameProblem(path: string, name: string): string | null {
	return (
		uploadPathProblem(path) ??
		(name.length > WEB_RESOURCE_NAME_MAX
			? `The whole name is ${name.length} characters; Dataverse allows ${WEB_RESOURCE_NAME_MAX}.`
			: null)
	);
}

/** A display name Dataverse keeps (200 characters). */
export function uploadDisplayName(fileName: string): string {
	return fileName.slice(0, 200);
}
