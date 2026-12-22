// Judges the sentences a branch changes: "npm run judge". Each is put to a model in a new session with the
// evidence the registers hold and five questions (scripts/judge-prompt.md), and one no to any question
// fails the run. The session has no tools, no settings and none of the conversation that wrote the words.
//   --test           judge the known faults and their corrections in scripts/judge-cases.json instead,
//                    and say whether the judge can be trusted. Run it after changing the prompt or model.
//   --list           print what would be judged, with its evidence, and stop. Costs nothing.
//   --since REF      judge what has changed since the branch left REF, "origin/main" unless named.
//   --model NAME     the model, "fable" unless named. Use one that did not write the words.
// Needs the claude command, signed in, so it runs on the owner's computer and not on GitHub. It spends
// part of the plan's allowance and prints the cost. Results: reports/judge.json or reports/judge-test.json.
// Exit 0 pass, 1 fail, 2 no result. A pass is one model's reading: it does not replace the owner's.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { changedItems, papers, prompt, trusted, verdicts } from "./judge-rules.mjs";

const args = process.argv.slice(2);
const option = (name, otherwise) => (args.includes(name) ? args[args.indexOf(name) + 1] : otherwise);
const model = option("--model", "fable");
const BATCH = 20;
const rules = readFileSync("scripts/judge-prompt.md", "utf8");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1e9 }).trim();
const work = mkdtempSync(join(tmpdir(), "judge-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));
const stop = (why) => { console.error(`judge: no result. ${why}`); process.exit(2); };

let cost = 0;
let judge = null;
function ask(items) {
  const empty = mkdtempSync(join(work, "session-"));
  const run = spawnSync("claude", ["-p", "--model", model, "--effort", "high", "--permission-mode", "manual", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json"], { cwd: empty, input: prompt(rules, items), encoding: "utf8", maxBuffer: 1e9 });
  let reply;
  try { reply = JSON.parse(run.stdout); } catch { stop(`The claude command gave no answer: ${(run.stderr || run.error?.message || run.stdout || "").trim().slice(0, 300)}`); }
  cost += reply.total_cost_usd ?? 0;
  judge = Object.keys(reply.modelUsage ?? {}).join(", ");
  if (reply.is_error || reply.num_turns !== 1) stop(`The session failed or took more than one turn: ${String(reply.result).slice(0, 300)}`);
  try { return verdicts(reply.result, items.length); } catch (error) { stop(`${error.message}\n${reply.result}`); }
}
function save(name, report) {
  mkdirSync("reports", { recursive: true });
  writeFileSync(`reports/${name}.json`, `${JSON.stringify({ run: new Date().toISOString(), commit: git("rev-parse", "HEAD"), uncommitted_files: git("status", "--porcelain").split("\n").filter(Boolean).length, judge, cost_usd: cost, ...report }, null, 2)}\n`);
}

if (args.includes("--test")) {
  const { cases } = read("scripts/judge-cases.json");
  const results = papers(cases).flatMap((items) => ask(items).map((verdict, i) => ({ fault: items[i].fault, faulty: items[i].faulty, set: items[i].set, text: items[i].text, expected: items[i].question, ...verdict })));
  const caught = results.filter((r) => r.faulty && !r.passed).length;
  const alarms = results.filter((r) => !r.faulty && !r.passed).length;
  const passed = trusted(caught, alarms, cases.length);
  save("judge-test", { passed, caught, false_alarms: alarms, cases: cases.length, results });
  for (const r of results.filter((x) => x.faulty === x.passed)) console.log(`\n${r.faulty ? "MISSED" : "FALSE ALARM"}: ${r.fault}\n  ${r.text}${r.why ? `\n  ${r.failed.join(", ")}: ${r.why}` : ""}`);
  for (const r of results.filter((x) => x.faulty && !x.passed && !x.failed.includes(x.expected))) console.log(`\nCaught for another reason (${r.failed.join(", ")}, not ${r.expected}): ${r.fault}\n  ${r.why}`);
  for (const set of new Set(results.map((r) => r.set))) {
    const mine = results.filter((r) => r.set === set);
    console.log(`\nSet ${set}: ${mine.filter((r) => r.faulty && !r.passed).length} of ${mine.length / 2} faults caught, ${mine.filter((r) => !r.faulty && !r.passed).length} false alarm(s)`);
  }
  console.log(`\njudge test: ${judge} caught ${caught} of ${cases.length} faults, with ${alarms} false alarm(s) on ${cases.length} corrected sentences. ${passed ? "Trusted" : "NOT trusted"}: it needs 9 in 10 caught and no more than 1 in 10 false. Cost $${cost.toFixed(2)}. Saved to reports/judge-test.json`);
  process.exit(passed ? 0 : 1);
}

// The site as it was where this branch left main, and as it is in the working folder, each built afresh.
function build(root, name) {
  const out = join(work, name);
  execFileSync(resolve("node_modules/.bin/eleventy"), ["--quiet", `--output=${out}`], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  return readdirSync(out, { recursive: true }).filter((path) => path.endsWith(".html")).map((path) => [`/${path}`.replace(/index\.html$/, ""), readFileSync(join(out, path), "utf8")]);
}
const base = git("merge-base", option("--since", "origin/main"), "HEAD");
const was = join(work, "was");
mkdirSync(was);
execFileSync("tar", ["-x", "-C", was], { input: execFileSync("git", ["archive", base], { maxBuffer: 1e9 }) });
symlinkSync(resolve("node_modules"), join(was, "node_modules"));

const sources = read("src/_data/sources.json");
const records = [...Object.values(read("src/_data/claims.json")), ...Object.values(read("src/_data/figures.json"))].map((r) => ({ ...r, source: sources[r.source_id] }));
const housekeeping = [...records, ...Object.values(sources)].flatMap((r) => [r.note, r.passage, r.passage && `"${r.passage}"`, r.table_reference, r.next_review, r.formula]);
const items = changedItems(build(was, "before"), build(process.cwd(), "after"), records, housekeeping);

if (args.includes("--list")) {
  console.log(`${prompt("", items)}\njudge: ${items.length} changed item(s) since ${base.slice(0, 7)}.`);
  process.exit(0);
}
const results = [];
for (let i = 0; i < items.length; i += BATCH) results.push(...ask(items.slice(i, i + BATCH)).map((verdict, j) => ({ ...items[i + j], ...verdict })));
const failed = results.filter((r) => !r.passed);
save("judge", { base, passed: !failed.length, items: results });
for (const r of failed) console.log(`\n${r.page} (${r.failed.join(", ")})\n  ${r.text}\n  ${r.why}`);
console.log(`\njudge: ${failed.length ? "FAIL" : "pass"}. ${results.length} changed item(s) since ${base.slice(0, 7)}, ${failed.length} with a fault${results.length ? `, read by ${judge} for $${cost.toFixed(2)}` : ", so nothing was sent"}. Saved to reports/judge.json`);
process.exit(failed.length ? 1 : 0);
