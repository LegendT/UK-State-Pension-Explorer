// Every pass-or-fail check, in one run: "npm run verify". It stops if the build fails, since the
// rest read the built site, and otherwise runs them all, so one failure does not hide another.
// Each check's result and the totals it printed are saved to reports/verify.json with the commit, and
// whether files had changed since it: cite that file, do not copy it.
//   --no-fetch   leave out the passage check, the one that uses the network. The pull request check does,
//                because publishers refuse GitHub's servers.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const CHECKS = [
  ["Tests", "npm test"],
  ["Build and its checks", "npm run build", true],
  ["Registers against their sources' words", "node scripts/check-register.mjs"],
  ["Tools in a browser", "npm run test:tools"],
  ["Accessibility, axe-core", "npm run a11y"],
  ["Accessibility, scripted measurements", "npm run a11y:manual"],
  ["Passages changed since origin/main", "python3 scripts/check-passages.py --since origin/main"],
];
const skipped = process.argv.includes("--no-fetch") ? [CHECKS.pop()[0]] : [];

const git = (...args) => spawnSync("git", args, { encoding: "utf8" }).stdout.trim();
const report = { run: new Date().toISOString(), commit: git("rev-parse", "HEAD"), uncommitted_files: git("status", "--porcelain").split("\n").filter(Boolean).length, checks: [] };
for (const [name, command, needed] of CHECKS) {
  console.log(`\n== ${name}: ${command}`);
  const run = spawnSync(command, { shell: true, encoding: "utf8", maxBuffer: 1e9 });
  const output = `${run.stdout}${run.stderr}`;
  const passed = run.status === 0;
  // A pass prints its totals only. A failure prints everything.
  const totals = output.split("\n").filter((line) => /^([ℹ#] (tests|pass|fail) |(check-\w+|a11y|manual-assist|passages): )/.test(line));
  console.log(passed ? totals.join("\n") : output);
  report.checks.push({ name, command, passed, totals });
  if (!passed && needed) break;
}
report.not_run = [...CHECKS.slice(report.checks.length).map(([name]) => name), ...skipped];
report.passed = report.checks.every((check) => check.passed);
mkdirSync("reports", { recursive: true });
writeFileSync("reports/verify.json", `${JSON.stringify(report, null, 2)}\n`);

console.log(`\nverify: ${report.commit.slice(0, 7)}${report.uncommitted_files ? ` with ${report.uncommitted_files} uncommitted file(s)` : ""}. Saved to reports/verify.json`);
for (const { name, passed } of report.checks) console.log(`  ${passed ? "pass" : "FAIL"}  ${name}`);
for (const name of report.not_run) console.log(`  not run  ${name}`);
process.exit(report.passed ? 0 : 1);
