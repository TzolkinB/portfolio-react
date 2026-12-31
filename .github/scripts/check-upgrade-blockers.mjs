// Checks whether upstream blockers tracked in issue #204 have cleared: packages blocking the
// ESLint 10 / TypeScript 7 upgrades (peer ranges), the cypress-axe override, and the advisories
// behind npm audit.
//
// Prints one tab-separated line per blocker: package, cleared|blocked, latest version, detail, hint.
// Exits 0 always; the workflow decides what to do with the output.
/* global process, console */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

// semver is installed into a temp dir by the workflow (SEMVER_DIR) so the repo's
// own dependencies stay untouched.
const require = createRequire(`${process.env.SEMVER_DIR ?? process.cwd()}/`);
// semver is deliberately not a repo dependency (see above), so the lint rule does not apply.
// eslint-disable-next-line import/no-extraneous-dependencies
const semver = require("semver");

// Peer-range blockers are "cleared" when the latest release's peer range accepts `needs`.
const ESLINT_HINT =
  "Tick its box in the issue body. Once both eslint-plugin-import and eslint-plugin-react are cleared, upgrade eslint, @eslint/js and eslint-plugin-cypress to 10-compatible versions together.";
const TYPESCRIPT_HINT = "Tick its box in the issue body, then retry the TypeScript 7 upgrade.";

const PEER_BLOCKERS = [
  { pkg: "eslint-plugin-import", peer: "eslint", needs: "10.0.0", hint: ESLINT_HINT },
  { pkg: "eslint-plugin-react", peer: "eslint", needs: "10.0.0", hint: ESLINT_HINT },
  { pkg: "typescript-eslint", peer: "typescript", needs: "7.0.0", hint: TYPESCRIPT_HINT },
  {
    pkg: "cypress-axe",
    peer: "cypress",
    needs: "16.0.0",
    hint: "Upgrade cypress-axe, then remove its `overrides` entry from package.json.",
  },
];

// Advisory blockers are "cleared" when the latest release is newer than the last vulnerable one.
// picomatch ReDoS GHSA-fc5q-39xc-vjpf affects <=4.0.7 and is the root of the remaining npm audit findings.
const ADVISORY_BLOCKERS = [
  {
    pkg: "picomatch",
    lastVulnerable: "4.0.7",
    hint: "Run `npm audit fix` and confirm the remaining findings clear.",
  },
];

const npmView = (pkg, field) =>
  execFileSync("npm", ["view", pkg, field, "--json"], { encoding: "utf8" }).trim();

// Output: package, status, latest version, detail, hint (tab-separated).
// html-minifier-terser advisories cover every release up to this one, and html-webpack-plugin
// pulls it in, so a new minifier release only helps if the plugin's range can reach it.
const MINIFIER_LAST_VULNERABLE = "8.0.0";
// Newest 6.x when the advisories landed, so anything later on that line is likely a security backport.
const MINIFIER_LAST_VULNERABLE_6X = "6.1.0";

// range: what the latest html-webpack-plugin asks for (undefined if it dropped the dependency).
// versions: every published html-minifier-terser version.
const isMinifierCleared = (range, versions) => {
  if (!range) return true;
  const picked = semver.maxSatisfying(versions, range);
  if (!picked) return false;
  return (
    semver.gt(picked, MINIFIER_LAST_VULNERABLE) ||
    (semver.major(picked) === 6 && semver.gt(picked, MINIFIER_LAST_VULNERABLE_6X))
  );
};

for (const { pkg, peer, needs, hint } of PEER_BLOCKERS) {
  const version = JSON.parse(npmView(pkg, "version"));
  const range = JSON.parse(npmView(pkg, `peerDependencies.${peer}`) || '""');
  const cleared = Boolean(range) && semver.satisfies(needs, range);
  const detail = `peer range: ${range}`;
  console.log([pkg, cleared ? "cleared" : "blocked", version, detail, hint].join("\t"));
}

{
  const pkg = "html-webpack-plugin";
  const version = JSON.parse(npmView(pkg, "version"));
  const dependencies = JSON.parse(npmView(pkg, "dependencies"));
  const range = dependencies["html-minifier-terser"];
  const versions = JSON.parse(npmView("html-minifier-terser", "versions"));
  const cleared = isMinifierCleared(range, versions);
  const detail = `html-minifier-terser range: ${range ?? "none"}`;
  const hint = "Upgrade html-webpack-plugin, then run `npm audit`. The pretty-error findings are separate and may remain.";
  console.log([pkg, cleared ? "cleared" : "blocked", version, detail, hint].join("\t"));
}

for (const { pkg, lastVulnerable, hint } of ADVISORY_BLOCKERS) {
  const version = JSON.parse(npmView(pkg, "version"));
  const cleared = semver.gt(version, lastVulnerable);
  const detail = `latest is newer than last vulnerable ${lastVulnerable}`;
  console.log([pkg, cleared ? "cleared" : "blocked", version, detail, hint].join("\t"));
}
