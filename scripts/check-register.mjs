// Checks that the registers and the built pages say no more than their sources' words hold. No network.
//   1. Every quantity in a claim's statement is in its passage.
//   2. Every figure's value is in its passage, where it has one.
//   3. Every calculated figure follows from its formula, and the formula uses its inputs' values now.
//   4. Every quotation on a page is in a passage, a source's title, a figure's table reference or a label
//      of the site itself.
//   5. A label, definition or statement that says "this year", "now" or the like says until when.
// What is let through, and why, is in register-exceptions.json. A pass shows the words and numbers are
// there. It does not show that the site reads them fairly, and a figure or claim with no passage is not
// covered by 1 or 2. Run by "npm run verify", after a build. It is not part of the build, so a word that
// runs out cannot stop a correction being published.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { quotationProblems, quotations, registerProblems } from "./register-rules.mjs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const figures = read("src/_data/figures.json");
const claims = read("src/_data/claims.json");
const sources = read("src/_data/sources.json");
const allowed = read("scripts/register-exceptions.json");
const pages = readdirSync("_site", { recursive: true }).filter((path) => path.endsWith(".html")).map((path) => [`/${path}`.replace(/index\.html$/, ""), readFileSync(join("_site", path), "utf8")]);
const held = [...Object.values(figures).flatMap((f) => [f.passage, f.table_reference]), ...Object.values(claims).map((c) => c.passage), ...Object.values(sources).map((s) => s.title)];
const problems = [...registerProblems(figures, claims, allowed, new Date().toISOString().slice(0, 10)), ...quotationProblems(pages, held, allowed.quotations)];

const passages = (register) => Object.values(register).filter((r) => r.passage).length;
const quoted = pages.reduce((sum, [, html]) => sum + quotations(html).length, 0);
console.log(`check-register: ${passages(claims)} of ${Object.keys(claims).length} claims and ${passages(figures)} of ${Object.keys(figures).length} figures have a passage and were checked against it, with ${quoted} quotations on ${pages.length} pages. ${problems.length} problem(s).`);
for (const problem of problems) console.log(`  - ${problem}`);
process.exit(problems.length ? 1 : 0);
