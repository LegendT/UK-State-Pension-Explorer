// The rules of check-register.mjs, apart from the files they read, so test/register-rules.test.js can
// plant a fault in each.

const MONTH = "January|February|March|April|May|June|July|August|September|October|November|December";
const WORDS = { two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12" };

// The quantities a text states, as plain numbers. Days of the month, years and spans of years are left
// out: a statement may date what its passage does not. "one" is left out, being mostly a pronoun.
export function quantities(text) {
  const bare = String(text || "")
    .replace(new RegExp(`\\b\\d{1,2}(?=\\s(?:${MONTH})\\b)`, "g"), "")
    .replace(/\b(?:19|20)\d\d\s?[-/–]\s?(?:\d{4}|\d\d)\b(?![,.]\d)/g, "")
    .replace(/\b(?:19|20)\d\d\b(?![,.]\d)/g, "");
  const found = new Set((bare.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => String(Number(n.replace(/,/g, "")))));
  for (const [word, digit] of Object.entries(WORDS)) if (new RegExp(`\\b${word}\\b`, "i").test(bare)) found.add(digit);
  return found;
}

// Quantities in a claim's statement that its passage does not hold.
export function unquoted(claim) {
  if (!claim.passage) return [];
  const held = quantities(claim.passage);
  return [...quantities(claim.statement)].filter((n) => !held.has(n));
}

// Whether a figure's value is in its passage, as written or in thousands, millions or billions.
export function valueQuoted(figure) {
  if (!figure.passage || typeof figure.value !== "number") return true;
  const held = [...quantities(figure.passage)].map(Number);
  return [1, 1e3, 1e6, 1e9].some((scale) => held.some((n) => Math.abs(n - figure.value / scale) < 1e-9 || Math.abs(n - figure.value * scale) < 1e-6));
}

// What is wrong with a calculated figure's formula, or null. The formula is worked out and rounded to
// the decimal places of the value, and must use the value each of its inputs holds now.
export function formulaProblem(figure, figures) {
  const sum = figure.formula.replace(/[£,\s]/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  if (!/^[\d.+\-*/()]+$/.test(sum)) return `its formula cannot be worked out: ${figure.formula}`;
  const used = (sum.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  for (const id of figure.inputs) if (!used.includes(figures[id].value)) return `its formula does not use ${id}, now ${figures[id].value}: ${figure.formula}`;
  const places = (String(figure.value).split(".")[1] || "").length;
  const worked = Number(Function(`"use strict"; return (${sum})`)().toFixed(places));
  return worked === figure.value ? null : `its formula gives ${worked}, not ${figure.value}: ${figure.formula}`;
}

// Words that stop being true when time passes.
export const timeWords = (text) => [...new Set((String(text || "").match(/\b(?:latest|currently|current|now|most recent|(?:this|next|last) (?:tax |financial )?year|today|so far|recently|at present)\b/gi) || []).map((w) => w.toLowerCase()))];

const ENTITIES = { amp: "&", quot: '"', lt: "<", gt: ">", nbsp: " ", ndash: "–", lsquo: "'", rsquo: "'", ldquo: "“", rdquo: "”" };
const decode = (html) => html.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, code) => (code[0] === "#" ? String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : ENTITIES[code] ?? whole));
export const norm = (text) => text.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase().replace(/[.,;:]+$/, "");

// A page's text, one line for each block, so a quotation mark in one block never pairs with one in the next.
export function blocks(html) {
  return decode(html
    .replace(/<(head|script|style|svg)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<\/?(?:a|abbr|b|cite|code|em|i|q|small|span|strong|sub|sup)\b[^>]*>/g, "")
    .replace(/<[^>]+>/g, "\n")).split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

// Each quotation of 12 characters or more, in marks or in a q or blockquote element. A shorter one is a
// word or a label more often than a quotation.
export function quotations(html) {
  const marked = blocks(html).flatMap((line) => [...line.matchAll(/"([^"]*)"|“([^”]*)”/g)].map((m) => m[1] ?? m[2]));
  const elements = [...html.matchAll(/<(q|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => blocks(m[2]).join(" "));
  return [...marked, ...elements].filter((text) => text.length >= 12);
}

// Exceptions, as scripts/register-exceptions.json holds them. Each covers only what it names, gives its
// reason, and fails once nothing needs it.
const needless = (list, entries, needed) => Object.entries(entries).flatMap(([id, entry]) => [
  ...(needed.has(id) ? [] : [`register-exceptions.json, ${list}: "${id}" is no longer needed`]),
  ...((typeof entry === "string" ? entry : entry.why) ? [] : [`register-exceptions.json, ${list}: "${id}" gives no reason`]),
]);

export function registerProblems(figures, claims, allowed, today) {
  const problems = [];
  const needed = { claim_numbers: new Set(), figure_values: new Set(), time_words: new Set() };
  for (const [id, claim] of Object.entries(claims)) {
    const missing = unquoted(claim);
    if (!missing.length) continue;
    needed.claim_numbers.add(id);
    const excused = allowed.claim_numbers[id]?.numbers || [];
    if ([...missing].sort().join() !== [...excused].sort().join()) problems.push(`claim ${id} states ${missing.join(", ")}, not in its passage`);
  }
  for (const [id, figure] of Object.entries(figures)) {
    if (!valueQuoted(figure)) {
      needed.figure_values.add(id);
      if (allowed.figure_values[id]?.value !== figure.value) problems.push(`figure ${id} is ${figure.value}, not in its passage`);
    }
    const wrong = figure.classification === "derived-calculation" && formulaProblem(figure, figures);
    if (wrong) problems.push(`figure ${id}: ${wrong}`);
  }
  const texts = [...Object.entries(figures).map(([id, f]) => [id, `${f.label}. ${f.definition}`]), ...Object.entries(claims).map(([id, c]) => [id, c.statement])];
  for (const [id, text] of texts) {
    if (!timeWords(text).length) continue;
    needed.time_words.add(id);
    const { phrases = [], until } = allowed.time_words[id] || {};
    // The phrase is excused, not the word, so the same word used another way is still found.
    const left = timeWords(phrases.reduce((rest, phrase) => rest.replaceAll(phrase, "|"), text));
    if (left.length) problems.push(`${id} says "${left.join('", "')}" with no date it holds until: ${text}`);
    for (const phrase of phrases) if (!text.includes(phrase)) problems.push(`register-exceptions.json, time_words: ${id} no longer says "${phrase}"`);
    if (until && until < today) problems.push(`${id} says "${phrases.join('", "')}", which held until ${until}: ${text}`);
  }
  for (const list of Object.keys(needed)) problems.push(...needless(list, allowed[list], needed[list]));
  return problems;
}

// pages: [address, html] pairs. held: every text a page may quote from, beside the site's own labels.
export function quotationProblems(pages, held, allowed) {
  const source = norm(held.filter(Boolean).join(" | "));
  // A label's hidden end, such as the name of the figure a button is about, is not part of what a page quotes.
  const labels = new Set(pages.flatMap(([, html]) => [...html.matchAll(/<(a|button|caption|h[1-6]|label|legend|option|summary|td|th)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => norm(blocks(m[2].replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, "")).join(" ")))));
  const needed = new Set();
  const problems = new Set();
  for (const [url, html] of pages) {
    for (const text of quotations(html).map(norm)) {
      if (source.includes(text) || labels.has(text)) continue;
      needed.add(text);
      if (!(text in allowed)) problems.add(`${url} quotes "${text}", which no passage or title holds`);
    }
  }
  return [...problems, ...needless("quotations", allowed, needed)];
}
