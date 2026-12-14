// What every release must update, checked against package.json's version (RELEASING.md): the
// version's shape, package-lock.json, the CHANGELOG section, the version badge, the README's badge
// lines (at the version's tag), configurations.readmeUrl and the bundled icon. Also builds the
// version badge and the GitHub Release notes from the CHANGELOG section.
// Used by check-release.mjs and version-badge.mjs; pure functions, so they're unit tested
// (release-checks.test.mjs). Ported from FetchXML Studio (#246).

/** X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N: the shapes release.yml publishes */
export const VERSION_PATTERN =
	/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(beta|rc)\.(0|[1-9]\d*))?$/;

export const isPrerelease = (version) => version.includes("-");

/**
 * Release order of two versions of VERSION_PATTERN's shapes: negative when a is older. A
 * pre-release comes before its release, and beta before rc.
 */
export function compareVersions(a, b) {
	const parts = (v) => {
		const m = VERSION_PATTERN.exec(v);
		if (!m) return undefined;
		// No pre-release sorts after any: [label rank, N]
		const pre = m[5] ? [m[5] === "beta" ? 0 : 1, Number(m[6])] : [2, 0];
		return [Number(m[1]), Number(m[2]), Number(m[3]), ...pre];
	};
	const x = parts(a);
	const y = parts(b);
	if (!x || !y) return 0;
	for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
	return 0;
}

/**
 * The version released just before this one in its line, when it can be told: X.Y.(Z-1) before a
 * patch, and the previous beta or rc of the same version. Undefined for a first beta or rc, or an
 * X.Y.0 (what came before depends on the betas).
 */
export function previousInLine(version) {
	const m = VERSION_PATTERN.exec(version ?? "");
	if (!m) return undefined;
	const [, major, minor, patch, , label, n] = m;
	if (label)
		return Number(n) > 1 ? `${major}.${minor}.${patch}-${label}.${Number(n) - 1}` : undefined;
	return Number(patch) > 0 ? `${major}.${minor}.${Number(patch) - 1}` : undefined;
}

/** Where the README's version badge lives: repo-hosted, since PPTB's README viewer doesn't allow img.shields.io */
export const BADGE_PATH = "assets/badges/version.svg";

/** owner/name, from package.json's repository */
export function repositoryOf(pkg) {
	const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
	const match = /github\.com[/:]([^/]+\/[^/]+?)(\.git)?$/.exec(url ?? "");
	if (!match) throw new Error(`package.json repository "${url}" isn't a GitHub repository.`);
	return match[1];
}

/**
 * The git ref a version's README badges are read from: its release tag (#309). npm keeps each
 * version's README, so its badges must be that version's, not main's (0.10.0-beta.1's npm page
 * showed 0.9.0's). The tag is immutable, and it exists once the release is tagged, before npm and
 * ToolBox show the package.
 */
export const versionRef = (pkg) => `refs/tags/v${pkg.version}`;

/** "0.10.3" → "0.10" */
const lineOf = (pkg) => String(pkg.version).split(".").slice(0, 2).join(".");

/** The release branch of a version's line: release/X.Y */
export const releaseBranchOf = (pkg) => `release/${lineOf(pkg)}`;

/** The support branch of a version's line: support/X.Y */
export const supportBranchOf = (pkg) => `support/${lineOf(pkg)}`;

/**
 * The git ref of the README Power Platform ToolBox's details page shows
 * (`configurations.readmeUrl`, #309). `pptb-validate` fetches it in CI and in the release build,
 * before the version's tag exists, so it can't be the tag. It's the branch the version is released
 * from, which holds its line's README, not main's:
 * - a prerelease: its release branch, release/X.Y (kept, frozen at X.Y.0 once the line ships);
 * - a support release (`support: true`, released from support/X.Y): that branch;
 * - any other stable release: main, which moves on with the next minor.
 * As FetchXML Studio does (#379 there).
 * @param {{ support?: boolean }} [options]
 */
export const readmeRef = (pkg, { support = false } = {}) => {
	if (isPrerelease(String(pkg.version))) return `refs/heads/${releaseBranchOf(pkg)}`;
	return support ? `refs/heads/${supportBranchOf(pkg)}` : "refs/heads/main";
};

/**
 * package.json `configurations.readmeUrl` for this version
 * @param {{ support?: boolean }} [options]
 */
export const readmeUrlFor = (pkg, options) =>
	`https://raw.githubusercontent.com/${repositoryOf(pkg)}/${readmeRef(pkg, options)}/README.md`;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A README line that is only a repo-hosted badge image: its alt text, ref and file */
const badgeLinePattern = (pkg) =>
	new RegExp(
		String.raw`^[ \t]*!\[([^\]\r\n]*)\]\(https://raw\.githubusercontent\.com/${escapeRegExp(repositoryOf(pkg))}/([^)\s]*)/assets/badges/([^)\s/]+)\)[ \t]*$`,
		"gm",
	);

/** The README's badge lines: each one's alt text, the ref it's read from and the file */
export const badgeLines = (readme, pkg) =>
	[...readme.matchAll(badgeLinePattern(pkg))].map(([, alt, ref, file]) => ({ alt, ref, file }));

/**
 * The README with every badge line, whatever ref it reads now, read from the version's tag (#309).
 * Only lines that are one badge image change (every copy; spaces around it are dropped).
 */
export const rewriteBadgeLines = (readme, pkg) =>
	readme.replace(
		badgeLinePattern(pkg),
		(_, alt, _ref, file) =>
			`![${alt}](https://raw.githubusercontent.com/${repositoryOf(pkg)}/${versionRef(pkg)}/assets/badges/${file})`,
	);

/**
 * package.json's text with only `configurations.readmeUrl`'s value changed, so the file keeps its
 * formatting. Unchanged when there's no such key. The key is found by its current value after
 * `"configurations"`, so nested objects before it and a top-level `readmeUrl` don't matter.
 */
export function rewriteReadmeUrl(pkgText, readmeUrl) {
	const current = JSON.parse(pkgText).configurations?.readmeUrl;
	if (typeof current !== "string") return pkgText;
	const start = pkgText.search(/"configurations"\s*:/);
	const key = new RegExp(
		String.raw`("readmeUrl"\s*:\s*)${escapeRegExp(JSON.stringify(current))}`,
	);
	return (
		pkgText.slice(0, start) +
		pkgText.slice(start).replace(key, (_, prefix) => `${prefix}${JSON.stringify(readmeUrl)}`)
	);
}

/**
 * The branch whose `readmeUrl` rule applies (#309): `--branch`, or main when CI checks a PR into
 * main or a push to it. A support branch only counts when named with `--branch` (the release
 * build does, for a support release): CI on support/X.Y also runs on the branch's first push,
 * which still carries the stable release's `readmeUrl`, and on fixes that aren't releases yet.
 * @param {{ branch?: string, env?: Record<string, string | undefined> }} input
 */
export function checkedBranch({ branch, env = {} }) {
	if (branch) return branch;
	const ci = env.GITHUB_BASE_REF || (env.GITHUB_REF_TYPE === "branch" ? env.GITHUB_REF_NAME : "");
	return ci === "main" ? "main" : undefined;
}

/**
 * The version badge for a version, as `npm run version-badge` writes it: shields.io's look,
 * yellow for a pre-release.
 */
export function versionBadgeSvg(version) {
	const label = "version";
	const color = isPrerelease(version) ? "#dfb317" : "#007ec6";
	// Approximate Verdana 11px advance widths, in px (close to what shields.io measures).
	const widthOf = (text) =>
		[...text].reduce(
			(w, c) => w + (/[0-9]/.test(c) ? 7 : /[.\-]/.test(c) ? 4 : /[a-z]/.test(c) ? 6.5 : 7.5),
			0,
		);
	const pad = 10;
	const lw = Math.round(widthOf(label) + pad);
	const vw = Math.round(widthOf(version) + pad);
	const w = lw + vw;
	const tl = (text) => Math.round(widthOf(text) * 10);
	const text = (x, s) =>
		`<text aria-hidden="true" x="${x}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${tl(s)}">${s}</text>` +
		`<text x="${x}" y="140" transform="scale(.1)" fill="#fff" textLength="${tl(s)}">${s}</text>`;
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${label}: ${version}">` +
		`<title>${label}: ${version}</title>` +
		`<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
		`<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>` +
		`<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/><rect width="${w}" height="20" fill="url(#s)"/></g>` +
		`<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="110">` +
		text(lw * 5, label) +
		text(lw * 10 + vw * 5, version) +
		`</g></svg>\n`
	);
}

/** The CHANGELOG's `## [name] - date` headings, in order, with their bodies */
export function changelogSections(changelog) {
	const lines = changelog.split(/\r?\n/);
	const sections = [];
	for (const line of lines) {
		// `## [name]`, `## [name] - YYYY-MM-DD`, and anything after the date (`(stable)`, `[YANKED]`)
		const heading = /^## \[([^\]]+)\](.*)$/.exec(line);
		if (heading)
			sections.push({
				name: heading[1],
				date: /^\s+-\s+(\S+)/.exec(heading[2])?.[1],
				body: [],
			});
		else if (sections.length > 0) sections[sections.length - 1].body.push(line);
	}
	return sections.map((s) => ({ ...s, body: s.body.join("\n").trim() }));
}

const isIsoDate = (date) =>
	/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") &&
	!Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
	new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);

/**
 * Problems with the release metadata, or [] when it's consistent.
 * @param {{ pkg: any, lock: any, changelog: string, badge: string | undefined, readme: string, branch?: string }} files
 *   branch: the branch being checked or merged into, when known (it decides a stable release's
 *   readmeUrl)
 */
export function checkReleaseFiles({ pkg, lock, changelog, badge, readme, branch }) {
	const problems = [];
	const version = pkg.version;
	if (!VERSION_PATTERN.test(version ?? "")) {
		problems.push(`package.json version "${version}" isn't X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N.`);
	}
	if (lock?.version !== version || lock?.packages?.[""]?.version !== version) {
		problems.push(
			`package-lock.json has ${lock?.version} / ${lock?.packages?.[""]?.version}, not ${version}. Set the version with \`npm version ${version} --no-git-tag-version\`.`,
		);
	}
	const sections = changelogSections(changelog);
	if (sections[0]?.name !== "Unreleased") {
		problems.push("CHANGELOG.md must start with a `## [Unreleased]` section.");
	}
	const released = sections.find((s) => s.name !== "Unreleased");
	if (released?.name !== version) {
		problems.push(
			`CHANGELOG.md's newest release section is [${released?.name}], not [${version}]. Rename [Unreleased] to \`## [${version}] - YYYY-MM-DD\` and add an empty [Unreleased] above it.`,
		);
	} else {
		if (!isIsoDate(released.date))
			problems.push(
				`CHANGELOG.md's [${version}] section needs a date: \`## [${version}] - YYYY-MM-DD\`.`,
			);
		if (!/^\s*- /m.test(released.body))
			problems.push(`CHANGELOG.md's [${version}] section has no entries.`);
	}
	const duplicates = sections.filter((s) => s.name === version).length;
	if (duplicates > 1) problems.push(`CHANGELOG.md has ${duplicates} [${version}] sections.`);
	// Newest first: a section out of order is usually a merge resolved the wrong way round.
	const dated = sections.filter((s) => VERSION_PATTERN.test(s.name));
	const outOfOrder = dated.findIndex(
		(s, i) => i > 0 && compareVersions(dated[i - 1].name, s.name) < 0,
	);
	if (outOfOrder > 0)
		problems.push(
			`CHANGELOG.md's [${dated[outOfOrder].name}] comes after the older [${dated[outOfOrder - 1].name}]: sections go newest first.`,
		);
	// The release before this one keeps its heading: an edit that drops it runs two releases'
	// notes together, as the 1.0.1 prep did with [1.0.0].
	const previous = previousInLine(version);
	if (previous && !sections.some((s) => s.name === previous))
		problems.push(
			`CHANGELOG.md has no [${previous}] section. ${version} follows it, so its heading must still be there: check that adding [${version}] didn't replace it.`,
		);
	// git can check the badge out with CRLF endings; compare the content
	if (badge?.replace(/\r\n/g, "\n") !== versionBadgeSvg(version)) {
		problems.push(`${BADGE_PATH} isn't the ${version} badge. Run \`npm run version-badge\`.`);
	}
	// Each version's README reads its badges at its own tag (#309)
	const lines = badgeLines(readme ?? "", pkg);
	if (!lines.some((l) => l.file === "version.svg"))
		problems.push("README.md has no version badge line (assets/badges/version.svg).");
	const stale = [...new Set(lines.filter((l) => l.ref !== versionRef(pkg)).map((l) => l.file))];
	if (stale.length > 0)
		problems.push(
			`README.md's badges aren't read from ${versionRef(pkg)} (${stale.join(", ")}): run \`npm run version-badge\`.`,
		);
	// PPTB's details page reads configurations.readmeUrl: this version's README (#309). A stable
	// release reads main, or support/X.Y for a support release; on those branches only their own
	// is right, elsewhere (a feature branch, a tag build) either is.
	const onMain = readmeUrlFor(pkg);
	const onSupport = readmeUrlFor(pkg, { support: true });
	const accepted = isPrerelease(version ?? "")
		? [onMain]
		: branch === supportBranchOf(pkg)
			? [onSupport]
			: branch === "main"
				? [onMain]
				: [onMain, onSupport];
	if (!pkg.configurations?.readmeUrl)
		problems.push(`package.json has no configurations.readmeUrl: add it as ${accepted[0]}.`);
	else if (!accepted.includes(pkg.configurations.readmeUrl))
		problems.push(
			`package.json configurations.readmeUrl isn't ${accepted.join(" or ")}: run \`npm run version-badge\` (with \`-- --support\` for a support release).`,
		);
	return problems;
}

/** The icon the build must bundle at dist/icons/icon.svg (vite.config.ts toolIcon) */
export const expectedIconSource = (version) =>
	isPrerelease(version) ? "icons/icon-insider.svg" : "icons/icon.svg";

/**
 * The GitHub Release notes: a line on the channel and the PPTB requirement, then the version's
 * CHANGELOG section. release.yml appends GitHub's generated list of PRs and the compare link.
 * @param {{ pkg: any, changelog: string, distTag: string, repository: string }} input
 */
export function releaseNotes({ pkg, changelog, distTag, repository }) {
	const version = pkg.version;
	const name = pkg.displayName ?? pkg.name;
	const section = changelogSections(changelog).find((s) => s.name === version);
	if (!section) throw new Error(`CHANGELOG.md has no [${version}] section.`);
	const minApi = pkg.features?.minAPI;
	let lead;
	if (distTag === "beta") {
		const kind = version.includes("-rc.") ? "Release candidate" : "Beta";
		lead = `**${kind}: preview of ${name} ${version.replace(/-.*/, "")}.** Install it from npm \`beta\`; the stable release stays on npm \`latest\`. The gold Insider icon marks this build in the ToolBox.`;
	} else if (distTag === "latest") {
		lead = `**${name} ${version}.** Install or update it from npm \`latest\`.`;
	} else {
		lead = `**${name} ${version}**, a support release published to npm \`${distTag}\`. The current release is on npm \`latest\`.`;
	}
	const parts = [lead];
	if (minApi)
		parts.push(
			`> ⚠️ **Requires Power Platform ToolBox ${minApi} or later** (\`minAPI\` ${minApi}).`,
		);
	parts.push(section.body);
	parts.push(
		`See [CHANGELOG.md](https://github.com/${repository}/blob/v${version}/CHANGELOG.md) for earlier versions.`,
	);
	return `${parts.join("\n\n")}\n`;
}
