// Writes assets/badges/version.svg from package.json's version (`npm run version-badge`), points
// the README's badge lines at the version's tag, and sets package.json's
// `configurations.readmeUrl` for the version (#309): `npm run version-badge -- --support` for a
// support release (automatic on its support/X.Y branch). The README shows repo-hosted badges
// because PPTB's README viewer doesn't allow img.shields.io (RELEASING.md → Tool icon and README
// images). check-release.mjs fails when any of them isn't this version's (#246, #309).
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import {
	BADGE_PATH,
	badgeLines,
	readmeUrlFor,
	rewriteBadgeLines,
	rewriteReadmeUrl,
	supportBranchOf,
	versionBadgeSvg,
	versionRef,
} from "./release-checks.mjs";

const root = new URL("../../", import.meta.url);
const pkgText = readFileSync(new URL("package.json", root), "utf8");
const pkg = JSON.parse(pkgText);

writeFileSync(new URL(BADGE_PATH, root), versionBadgeSvg(pkg.version));
console.log(`${BADGE_PATH} → ${pkg.version}`);

const readmePath = new URL("README.md", root);
const readme = readFileSync(readmePath, "utf8");
const nextReadme = rewriteBadgeLines(readme, pkg);
if (nextReadme !== readme) writeFileSync(readmePath, nextReadme);
console.log(`README.md: ${badgeLines(nextReadme, pkg).length} badge lines → ${versionRef(pkg)}`);

// A support release reads its README from support/X.Y: with --support, or when run on that branch
const currentBranch = () => {
	try {
		return execSync("git rev-parse --abbrev-ref HEAD", { encoding: "utf8" }).trim();
	} catch {
		return undefined;
	}
};
const support = process.argv.includes("--support") || currentBranch() === supportBranchOf(pkg);
const readmeUrl = readmeUrlFor(pkg, { support });
const nextPkg = rewriteReadmeUrl(pkgText, readmeUrl);
if (nextPkg !== pkgText) writeFileSync(new URL("package.json", root), nextPkg);
if (JSON.parse(nextPkg).configurations?.readmeUrl === readmeUrl)
	console.log(`package.json readmeUrl → ${readmeUrl}`);
else console.warn(`package.json has no configurations.readmeUrl; add it: ${readmeUrl}`);
