// The judge's rules that need no model: what has changed on the pages, what the registers hold behind it,
// what the judge is sent, and how its answer is read. Used by scripts/judge.mjs.
import { blocks, norm } from "./register-rules.mjs";

export const QUESTIONS = ["source", "who and when", "fair", "caveat first", "one read"];

// The day a record was checked moves without its words changing.
const undated = (text) => norm(text.replace(/\b(checked|last changed)\b[^.]*? on \d{1,2} \w+ \d{4}/gi, "$1"));

// The blocks of a page's main part, each with the addresses it links to and the heading it is under.
function parts(html) {
  const main = html.match(/<main\b[\s\S]*<\/main>/)?.[0] ?? html;
  let heading = "";
  return blocks(main.replace(/<a\b[^>]*?\bhref="([^"]*)"[^>]*>/g, "⟦$1⟧").replace(/<h[1-6]\b[^>]*>/g, "\n§")).map((line) => {
    const text = line.replace(/⟦[^⟧]*⟧/g, "").replace(/^§/, "").trim();
    if (line.startsWith("§")) heading = text;
    return { text, heading, links: [...line.matchAll(/⟦([^⟧]*)⟧/g)].map((m) => m[1]) };
  }).filter((part) => part.text);
}

// What a page prints beside a figure's definition and limits, so the judge does not ask them to repeat it.
export const card = (r) => [r.label, r.period_label, r.geography, r.population, r.price_basis && r.price_basis !== "not applicable" && `Price basis: ${r.price_basis}`].filter(Boolean).map((t) => t.replace(/\.$/, "")).join(". ");

const said = (record) => [record.statement, record.label, record.definition, record.qualifications].filter(Boolean).map(norm);

// Records that stand behind a block: it prints one of their texts, or it or the source line after it
// links to their source.
function behind(part, next, records) {
  const text = norm(part.text);
  const links = new Set([...part.links, ...next.flatMap((p) => p.links)]);
  return records.filter((r) => said(r).some((field) => text.includes(field) || field.includes(text)) || links.has(r.source?.url));
}

// pages: [address, html] pairs of the site before and after. records: figures and claims, each with its
// source. housekeeping: texts that say how a record was checked, which are for checks and not for the judge.
export function changedItems(before, after, records, housekeeping = []) {
  const old = new Set(before.flatMap(([, html]) => parts(html).map((p) => undated(p.text))));
  const skip = new Set(housekeeping.filter(Boolean).map(undated));
  const found = new Map();
  for (const [page, html] of after) {
    const all = parts(html);
    all.forEach((part, i) => {
      const key = undated(part.text);
      // Three words or fewer are a label or a value, which the other checks cover.
      if (old.has(key) || skip.has(key) || found.has(key) || part.text.split(" ").length < 4) return;
      const figure = records.find((r) => r.label && [r.definition, r.qualifications].filter(Boolean).some((field) => norm(field).includes(norm(part.text))));
      found.set(key, { page, heading: part.heading, text: part.text, beside: figure && card(figure), before: all[i - 1]?.text, after: all[i + 1]?.text, evidence: behind(part, all.slice(i + 1, i + 2), records).map(evidence) });
    });
  }
  // A claim printed in a paragraph and again in the register is judged once, in the paragraph.
  return [...found].filter(([key]) => ![...found.keys()].some((other) => other !== key && other.includes(key))).map(([, item]) => item);
}

export function evidence(record) {
  const { source } = record;
  return [
    source ? `${source.publisher}, ${source.title}${source.published_date ? `, ${source.published_date}` : ""}.` : "No source: a finding of this site's own search.",
    record.passage && `Source's words: "${record.passage}"`,
    record.value !== undefined && `Figure: ${record.label}: ${record.value}, in ${record.display}, ${record.unit ?? ""}. ${record.classification}. ${record.period_label ?? ""}. Covers: ${record.population ?? ""} ${record.geography ?? ""}`,
    record.note && `Note: ${record.note}`,
  ].filter(Boolean).join(" ");
}

export function prompt(rules, items) {
  return `${rules}\n--- ${items.length} items ---\n${items.map((item, i) => [
    `\n## S${i + 1}`,
    item.page && `Page: ${item.page}`,
    item.heading && `Under the heading: ${item.heading}`,
    item.before && `Just before it: ${item.before}`,
    item.beside && `Printed beside it: ${item.beside}`,
    `TEXT TO JUDGE: ${item.text}`,
    item.after && `Just after it: ${item.after}`,
    item.evidence.length ? `Evidence:\n${item.evidence.map((e) => `- ${e}`).join("\n")}` : "Evidence: none recorded for this text.",
  ].filter(Boolean).join("\n")).join("\n")}\n`;
}

// One verdict for each item, in order. Anything else is no result, never a pass.
export function verdicts(answer, count) {
  const lines = answer.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length !== count) throw new Error(`the judge gave ${lines.length} line(s) for ${count} item(s)`);
  return lines.map((line, i) => {
    const m = line.match(/^S(\d+) (yes|no) (yes|no) (yes|no) (yes|no) (yes|no)(?: \| (.+))?$/);
    if (!m || Number(m[1]) !== i + 1) throw new Error(`the judge's line ${i + 1} cannot be read: ${line}`);
    const failed = QUESTIONS.filter((_, q) => m[q + 2] === "no");
    if (failed.length && !m[7]) throw new Error(`the judge gave no reason on line ${i + 1}: ${line}`);
    return { passed: !failed.length, failed, why: m[7] ?? null };
  });
}

// The test's two papers. Each case is in both, once as it was and once as corrected, never twice in one.
export const papers = (cases) => [0, 1].map((paper) => cases.map((c, i) => ({ ...c, faulty: i % 2 === paper, text: i % 2 === paper ? c.before_text : c.after_text })));
export const trusted = (caught, falseAlarms, cases) => caught >= cases * 0.9 && falseAlarms <= cases * 0.1;
