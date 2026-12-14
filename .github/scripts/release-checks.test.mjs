import { describe, expect, it } from "vitest";
import {
	badgeLines,
	checkedBranch,
	changelogSections,
	checkReleaseFiles,
	compareVersions,
	expectedIconSource,
	previousInLine,
	readmeRef,
	readmeUrlFor,
	releaseNotes,
	rewriteBadgeLines,
	rewriteReadmeUrl,
	versionBadgeSvg,
} from "./release-checks.mjs";

const pkg = {
	name: "@scope/tool",
	displayName: "Tool Studio",
	version: "1.5.0-beta.18",
	features: { minAPI: "1.2.7" },
	repository: { type: "git", url: "git+https://github.com/owner/tool.git" },
	configurations: {
		readmeUrl: "https://raw.githubusercontent.com/owner/tool/refs/heads/release/1.5/README.md",
	},
};
const lock = { version: "1.5.0-beta.18", packages: { "": { version: "1.5.0-beta.18" } } };
const changelog = `# Changelog

---

## [Unreleased]

## [1.5.0-beta.18] - 2026-11-01

### 🔧 Changed

- **A change (#69).** Details.

## [1.5.0-beta.17] - 2026-10-31

- Older.
`;
const badge = versionBadgeSvg("1.5.0-beta.18");
const raw = "https://raw.githubusercontent.com/owner/tool";
const badgeLine = (ref, file, alt = "Version") => `![${alt}](${raw}/${ref}/assets/badges/${file})`;
const screenshot = `![Screenshot](${raw}/refs/heads/main/assets/screenshot.png)`;
const readme = [
	"# Tool Studio",
	"",
	badgeLine("refs/tags/v1.5.0-beta.18", "version.svg"),
	badgeLine("refs/tags/v1.5.0-beta.18", "react.svg", "React 18"),
	"",
	screenshot,
].join("\n");
const files = { pkg, lock, changelog, badge, readme };

describe("checkReleaseFiles", () => {
	it("passes when everything matches the version", () => {
		expect(checkReleaseFiles(files)).toEqual([]);
	});

	it("passes on a CHANGELOG checked out with CRLF line endings", () => {
		expect(
			checkReleaseFiles({ ...files, changelog: changelog.replace(/\n/g, "\r\n") }),
		).toEqual([]);
	});

	it("allows entries under [Unreleased] above the release", () => {
		const withPending = changelog.replace(
			"## [Unreleased]\n",
			"## [Unreleased]\n\n### 🔧 Fixed\n\n- **Pending.**\n",
		);
		expect(checkReleaseFiles({ ...files, changelog: withPending })).toEqual([]);
	});

	it("flags a version release.yml doesn't publish", () => {
		const v = "1.5.0-alpha.1";
		const problems = checkReleaseFiles({ ...files, pkg: { ...pkg, version: v } });
		expect(problems[0]).toMatch(/isn't X\.Y\.Z/);
	});

	it("flags package-lock.json left on the old version", () => {
		const problems = checkReleaseFiles({
			...files,
			lock: { ...lock, packages: { "": { version: "1.5.0-beta.17" } } },
		});
		expect(problems).toEqual([
			expect.stringMatching(/^package-lock\.json has 1\.5\.0-beta\.18 \/ 1\.5\.0-beta\.17/),
		]);
	});

	it("flags a CHANGELOG whose newest section isn't the version", () => {
		const stale = changelog.replace("## [1.5.0-beta.18] - 2026-11-01", "## [Unreleased-old]");
		expect(checkReleaseFiles({ ...files, changelog: stale }).join(" ")).toMatch(
			/newest release section is \[Unreleased-old\], not \[1\.5\.0-beta\.18\]/,
		);
	});

	it("flags a missing [Unreleased], a missing or invalid date and an empty section", () => {
		const check = (cl) => checkReleaseFiles({ ...files, changelog: cl }).join(" ");
		expect(check(changelog.replace("## [Unreleased]\n", ""))).toMatch(/must start with/);
		expect(check(changelog.replace(" - 2026-11-01", ""))).toMatch(/needs a date/);
		expect(check(changelog.replace("2026-11-01", "2026-02-30"))).toMatch(/needs a date/);
		expect(
			check(changelog.replace("### 🔧 Changed\n\n- **A change (#69).** Details.\n", "")),
		).toMatch(/has no entries/);
	});

	it("flags a duplicated section", () => {
		const twice = `${changelog}\n## [1.5.0-beta.18] - 2026-11-01\n\n- Again.\n`;
		expect(checkReleaseFiles({ ...files, changelog: twice }).join(" ")).toMatch(
			/2 \[1\.5\.0-beta\.18\] sections/,
		);
	});

	it("flags a stale or missing version badge, and accepts one checked out with CRLF", () => {
		const stale = [expect.stringMatching(/version\.svg isn't the 1\.5\.0-beta\.18 badge/)];
		expect(checkReleaseFiles({ ...files, badge: versionBadgeSvg("1.5.0-beta.17") })).toEqual(
			stale,
		);
		expect(checkReleaseFiles({ ...files, badge: undefined })).toEqual(stale);
		expect(checkReleaseFiles({ ...files, badge: badge.replace(/\n/g, "\r\n") })).toEqual([]);
	});

	it("flags README badges not read from the version's tag, and a missing version badge (#309)", () => {
		const onMain = readme.replaceAll("refs/tags/v1.5.0-beta.18", "refs/heads/main");
		expect(checkReleaseFiles({ ...files, readme: onMain }).join(" ")).toMatch(
			/badges aren't read from refs\/tags\/v1\.5\.0-beta\.18 \(version\.svg, react\.svg\)/,
		);
		const noVersion = readme.replace(/^!\[Version\].*$/m, "");
		expect(checkReleaseFiles({ ...files, readme: noVersion }).join(" ")).toMatch(
			/no version badge line/,
		);
	});

	it("wants readmeUrl on the branch the version is released from (#309)", () => {
		const url = (ref) => `${raw}/${ref}/README.md`;
		const check = (version, readmeUrl, branch) => {
			const p = { ...pkg, version, configurations: readmeUrl ? { readmeUrl } : {} };
			return checkReleaseFiles({
				pkg: p,
				lock: { version, packages: { "": { version } } },
				changelog: changelog.replaceAll("1.5.0-beta.18", version),
				badge: versionBadgeSvg(version),
				readme: rewriteBadgeLines(readme, p),
				branch,
			});
		};
		// A beta reads its release branch, wherever it's checked.
		expect(check("1.5.0-beta.18", url("refs/heads/release/1.5"))).toEqual([]);
		expect(check("1.5.0-beta.18", url("refs/heads/main"), "dev")).toHaveLength(1);
		// A stable release: main on main, support/X.Y on it, either elsewhere.
		expect(check("1.5.0", url("refs/heads/main"), "main")).toEqual([]);
		expect(check("1.5.0", url("refs/heads/support/1.5"), "main")).toHaveLength(1);
		expect(check("1.5.0", url("refs/heads/support/1.5"), "support/1.5")).toEqual([]);
		expect(check("1.5.0", url("refs/heads/main"), "support/1.5")).toHaveLength(1);
		expect(check("1.5.0", url("refs/heads/support/1.5"), "dev")).toEqual([]);
		expect(check("1.5.0", url("refs/heads/main"))).toEqual([]);
		// Missing, it's named.
		expect(check("1.5.0", undefined, "main").join(" ")).toMatch(
			/has no configurations\.readmeUrl/,
		);
	});
});

describe("README badges and readmeUrl follow the version (#309)", () => {
	it("chooses the ref the version is released from", () => {
		const at = (version, options) => readmeRef({ ...pkg, version }, options);
		expect(at("1.5.0-beta.18")).toBe("refs/heads/release/1.5");
		expect(at("1.10.0-rc.1")).toBe("refs/heads/release/1.10");
		expect(at("1.10.2")).toBe("refs/heads/main");
		expect(at("1.10.2", { support: true })).toBe("refs/heads/support/1.10");
		expect(readmeUrlFor(pkg)).toBe(`${raw}/refs/heads/release/1.5/README.md`);
	});

	it("rewrites every badge line from any ref, and nothing else", () => {
		const other = `![Other](https://raw.githubusercontent.com/other/repo/refs/heads/main/assets/badges/version.svg)`;
		const old = [
			"Intro",
			`  ${badgeLine("refs/heads/main", "version.svg")}  `,
			badgeLine("refs/tags/v1.4.0", "react.svg", "React 18"),
			badgeLine("refs/heads/main", "version.svg"),
			screenshot,
			other,
		].join("\r\n");
		const next = rewriteBadgeLines(old, pkg);
		expect(next.split("\r\n")).toEqual([
			"Intro",
			badgeLine("refs/tags/v1.5.0-beta.18", "version.svg"),
			badgeLine("refs/tags/v1.5.0-beta.18", "react.svg", "React 18"),
			badgeLine("refs/tags/v1.5.0-beta.18", "version.svg"),
			screenshot,
			other,
		]);
		expect(badgeLines(next, pkg).map((l) => l.file)).toEqual([
			"version.svg",
			"react.svg",
			"version.svg",
		]);
		expect(rewriteBadgeLines(next, pkg)).toBe(next);
	});

	it("rewrites only configurations.readmeUrl, keeping the file's formatting", () => {
		const text = `{\n\t"readmeUrl": "top",\n\t"configurations": {\n\t\t"website": "w",\n\t\t"readmeUrl": "old"\n\t}\n}\n`;
		expect(rewriteReadmeUrl(text, "new")).toBe(text.replace('"old"', '"new"'));
		expect(rewriteReadmeUrl('{ "name": "x" }', "new")).toBe('{ "name": "x" }');
		// A nested object before it, and the same value at the top level, don't get in the way.
		const nested = `{"readmeUrl":"old","configurations":{"x":{"y":1},"readmeUrl":"old"}}`;
		expect(rewriteReadmeUrl(nested, "new")).toBe(
			`{"readmeUrl":"old","configurations":{"x":{"y":1},"readmeUrl":"new"}}`,
		);
	});

	it("takes main from CI, and a support branch only when named (the release build names it)", () => {
		expect(checkedBranch({ env: { GITHUB_BASE_REF: "main" } })).toBe("main");
		expect(
			checkedBranch({
				env: { GITHUB_BASE_REF: "", GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "main" },
			}),
		).toBe("main");
		// The first push of support/0.10 still carries 0.10.0's readmeUrl (main): not strict.
		expect(
			checkedBranch({ env: { GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "support/0.10" } }),
		).toBeUndefined();
		expect(checkedBranch({ env: { GITHUB_BASE_REF: "support/0.10" } })).toBeUndefined();
		expect(checkedBranch({ env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v0.10.0" } })).toBe(
			undefined,
		);
		expect(checkedBranch({ env: { GITHUB_BASE_REF: "release/0.10" } })).toBeUndefined();
		expect(checkedBranch({ branch: "support/0.10", env: { GITHUB_BASE_REF: "main" } })).toBe(
			"support/0.10",
		);
	});
});

describe("versionBadgeSvg / expectedIconSource / changelogSections", () => {
	it("draws the version, yellow for a pre-release and blue for a release", () => {
		expect(versionBadgeSvg("1.5.0-beta.18")).toContain("<title>version: 1.5.0-beta.18</title>");
		expect(versionBadgeSvg("1.5.0-beta.18")).toContain('fill="#dfb317"');
		expect(versionBadgeSvg("1.4.6")).toContain('fill="#007ec6"');
	});

	it("bundles the Insider icon for pre-releases only", () => {
		expect(expectedIconSource("1.5.0-beta.18")).toBe("icons/icon-insider.svg");
		expect(expectedIconSource("1.5.0-rc.1")).toBe("icons/icon-insider.svg");
		expect(expectedIconSource("1.5.0")).toBe("icons/icon.svg");
	});

	it("reads the date of headings with text after it, and keeps their bodies apart", () => {
		const extra = changelog.replace(
			"## [1.5.0-beta.17] - 2026-10-31",
			"## [1.5.0-beta.17] - 2026-10-31 [YANKED]",
		);
		const sections = changelogSections(extra);
		expect(sections[2]).toMatchObject({
			name: "1.5.0-beta.17",
			date: "2026-10-31",
			body: "- Older.",
		});
		expect(sections[1].body).not.toContain("Older");
		const stable = changelog.replace(
			"## [1.5.0-beta.18] - 2026-11-01",
			"## [1.5.0-beta.18] - 2026-11-01 (stable)",
		);
		expect(checkReleaseFiles({ ...files, changelog: stable })).toEqual([]);
	});

	it("reads headings and bodies, normalizing CRLF line endings", () => {
		const sections = changelogSections(changelog.replace(/\n/g, "\r\n"));
		expect(sections.map((s) => [s.name, s.date])).toEqual([
			["Unreleased", undefined],
			["1.5.0-beta.18", "2026-11-01"],
			["1.5.0-beta.17", "2026-10-31"],
		]);
		expect(sections[1].body).toBe("### 🔧 Changed\n\n- **A change (#69).** Details.");
	});
});

describe("releaseNotes", () => {
	it("leads with the channel and the PPTB requirement, then the CHANGELOG section", () => {
		const notes = releaseNotes({ pkg, changelog, distTag: "beta", repository: "o/r" });
		expect(notes)
			.toBe(`**Beta: preview of Tool Studio 1.5.0.** Install it from npm \`beta\`; the stable release stays on npm \`latest\`. The gold Insider icon marks this build in the ToolBox.

> ⚠️ **Requires Power Platform ToolBox 1.2.7 or later** (\`minAPI\` 1.2.7).

### 🔧 Changed

- **A change (#69).** Details.

See [CHANGELOG.md](https://github.com/o/r/blob/v1.5.0-beta.18/CHANGELOG.md) for earlier versions.
`);
	});

	it("calls an rc a release candidate", () => {
		const rc = { ...pkg, version: "1.5.0-rc.1" };
		const cl = changelog.replace("[1.5.0-beta.18]", "[1.5.0-rc.1]");
		expect(
			releaseNotes({ pkg: rc, changelog: cl, distTag: "beta", repository: "o/r" }),
		).toMatch(/^\*\*Release candidate: preview of Tool Studio 1\.5\.0\.\*\*/);
	});

	it("words stable and support releases for their channel", () => {
		const stable = { ...pkg, version: "1.5.0" };
		const cl = changelog.replace("[1.5.0-beta.18]", "[1.5.0]");
		expect(
			releaseNotes({ pkg: stable, changelog: cl, distTag: "latest", repository: "o/r" }),
		).toMatch(/^\*\*Tool Studio 1\.5\.0\.\*\* Install or update it from npm `latest`\./);
		expect(
			releaseNotes({ pkg: stable, changelog: cl, distTag: "support-1.5", repository: "o/r" }),
		).toMatch(/support release published to npm `support-1\.5`/);
	});

	it("fails without the version's section", () => {
		expect(() =>
			releaseNotes({
				pkg: { ...pkg, version: "9.9.9" },
				changelog,
				distTag: "beta",
				repository: "o/r",
			}),
		).toThrow(/no \[9\.9\.9\] section/);
	});
});

describe("CHANGELOG headings stay in order and in place (the 1.0.1 slip)", () => {
	it("orders versions as releases go: betas, rcs, then the release", () => {
		const order = [
			"0.9.1",
			"0.10.0-beta.1",
			"0.10.0-beta.2",
			"0.10.0-rc.1",
			"0.10.0",
			"0.10.1",
			"1.0.0",
		];
		for (let i = 1; i < order.length; i++) {
			expect(compareVersions(order[i - 1], order[i])).toBeLessThan(0);
			expect(compareVersions(order[i], order[i - 1])).toBeGreaterThan(0);
		}
		expect(compareVersions("1.0.0-beta.10", "1.0.0-beta.9")).toBeGreaterThan(0);
		expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
	});

	it("names the release just before a patch or a later beta, and nothing it can't tell", () => {
		expect(previousInLine("1.0.1")).toBe("1.0.0");
		expect(previousInLine("1.0.12")).toBe("1.0.11");
		expect(previousInLine("1.1.0-beta.2")).toBe("1.1.0-beta.1");
		expect(previousInLine("1.1.0-rc.3")).toBe("1.1.0-rc.2");
		expect(previousInLine("1.1.0-beta.1")).toBeUndefined();
		expect(previousInLine("1.1.0")).toBeUndefined();
		expect(previousInLine("nonsense")).toBeUndefined();
	});

	it("fails when the release before this one lost its heading", () => {
		const lost = changelog.replace("## [1.5.0-beta.17] - 2026-10-31\n\n", "");
		expect(checkReleaseFiles({ ...files, changelog: lost }).join(" ")).toMatch(
			/no \[1\.5\.0-beta\.17\] section\. 1\.5\.0-beta\.18 follows it/,
		);
		// The 1.0.1 case: a patch needs its X.Y.(Z-1).
		const v = "1.5.1";
		const p = {
			...pkg,
			version: v,
			configurations: { readmeUrl: `${raw}/refs/heads/main/README.md` },
		};
		const patch = (cl) =>
			checkReleaseFiles({
				pkg: p,
				lock: { version: v, packages: { "": { version: v } } },
				changelog: cl,
				badge: versionBadgeSvg(v),
				readme: rewriteBadgeLines(readme, p),
				branch: "main",
			});
		const withPrevious = changelog
			.replace("## [1.5.0-beta.18] - 2026-11-01", "## [1.5.1] - 2026-11-02")
			.replace("## [1.5.0-beta.17] - 2026-10-31", "## [1.5.0] - 2026-10-31");
		expect(patch(withPrevious)).toEqual([]);
		expect(patch(withPrevious.replace("## [1.5.0] - 2026-10-31\n\n", "")).join(" ")).toMatch(
			/no \[1\.5\.0\] section/,
		);
	});

	it("fails when an older section sits above a newer one", () => {
		const swapped = changelog.replace(
			"## [1.5.0-beta.17] - 2026-10-31\n\n- Older.\n",
			"## [1.5.0-beta.17] - 2026-10-31\n\n- Older.\n\n## [1.5.0-beta.19] - 2026-10-30\n\n- Misplaced.\n",
		);
		expect(checkReleaseFiles({ ...files, changelog: swapped }).join(" ")).toMatch(
			/\[1\.5\.0-beta\.19\] comes after the older \[1\.5\.0-beta\.17\]/,
		);
	});
});
