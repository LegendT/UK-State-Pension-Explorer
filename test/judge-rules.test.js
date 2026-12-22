// What scripts/judge-rules.mjs sends to the judge, and how it reads the answer. No model is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUESTIONS, changedItems, papers, prompt, trusted, verdicts } from "../scripts/judge-rules.mjs";

const source = { publisher: "The Institute", title: "A report", url: "https://example.org/report", published_date: "2026-01-02" };
const claim = { statement: "The Institute says costs could double.", passage: "costs could double", note: "Read in a browser.", source };
const page = (body) => [["/a/", `<header><p>A menu that is not judged</p></header><main><h2 id="x">Costs over time</h2>${body}</main>`]];

test("only changed text is judged, with its heading, its neighbours and its evidence", () => {
  const before = page("<p>This sentence stays the same.</p>");
  const after = page('<p>This sentence stays the same.</p><p>The bill for pensions will double. <a href="https://example.org/report">The Institute</a></p>');
  assert.deepEqual(changedItems(before, before, [claim]), []);
  const [item, ...rest] = changedItems(before, after, [claim, { ...claim, passage: "unrelated", statement: "Another thing entirely.", source: { ...source, url: "https://example.org/other" } }]);
  assert.equal(rest.length, 0);
  assert.equal(item.heading, "Costs over time");
  assert.equal(item.before, "This sentence stays the same.");
  assert.equal(item.evidence.length, 1);
  assert.match(item.evidence[0], /"costs could double"/);
});

test("evidence is also found from the source line under a paragraph, and from a claim's own words", () => {
  const under = changedItems(page(""), page('<p>The bill for pensions will double.</p><p>Source: <a class="cite" href="https://example.org/report">The Institute</a>.</p>'), [claim]);
  assert.equal(under.find((i) => /double/.test(i.text)).evidence.length, 1);
  assert.equal(changedItems(page(""), page("<p>The Institute says costs could double.</p>"), [claim])[0].evidence.length, 1);
});

test("a figure's definition is judged with the label, period and place printed beside it", () => {
  const figure = { label: "Saving in 2050, in cash", definition: "How much lower spending would be.", value: 50, period_label: "2049 to 2050", geography: "Great Britain.", price_basis: "cash", source };
  const [item] = changedItems(page(""), page("<dl><dd>How much lower spending would be.</dd></dl>"), [figure]);
  assert.equal(item.beside, "Saving in 2050, in cash. 2049 to 2050. Great Britain. Price basis: cash");
  assert.match(prompt("", [item]), /Printed beside it: Saving in 2050, in cash/);
});

test("a moved check date, a record's note, a short label and a repeat are not judged", () => {
  assert.deepEqual(changedItems(page("<p>It was checked against the source on 1 May 2026.</p>"), page("<p>It was checked against the source on 2 June 2026.</p>"), []), []);
  assert.deepEqual(changedItems(page(""), page("<p>Read in a browser.</p><p>Two more words</p>"), [claim], [claim.note]), []);
  assert.equal(changedItems(page(""), page("<p>Costs could double by then. More follows here.</p><table><tr><td>Costs could double by then.</td></tr></table>"), []).length, 1);
});

test("an answer that is short, out of order, unreadable or without a reason is no result", () => {
  assert.deepEqual(verdicts("S1 yes yes yes yes yes\n\nS2 no yes no yes yes | \"will\": the source says could", 2), [
    { passed: true, failed: [], why: null },
    { passed: false, failed: ["source", "fair"], why: "\"will\": the source says could" },
  ]);
  for (const [answer, count] of [["", 1], ["S1 yes yes yes yes yes", 2], ["S2 yes yes yes yes yes", 1], ["S1 yes yes yes yes", 1], ["All fine.", 1], ["S1 no yes yes yes yes", 1]]) assert.throws(() => verdicts(answer, count), answer);
});

test("the test shows one of each pair at a time, half of them faulty, and does not say which", () => {
  const { cases } = JSON.parse(readFileSync("scripts/judge-cases.json", "utf8"));
  const [one, two] = papers(cases);
  assert.equal(one.filter((c) => c.faulty).length, cases.length / 2);
  cases.forEach((c, i) => {
    assert.notEqual(one[i].faulty, two[i].faulty);
    assert.notEqual(one[i].text, two[i].text);
    assert.ok(QUESTIONS.includes(c.question) && c.evidence.length && c.commit);
  });
  const sent = prompt("", one);
  one.forEach((c, i) => assert.ok(sent.includes(c.text) && !sent.includes(two[i].text) && !sent.includes(c.fault) && !sent.includes(c.commit)));
});

test("the judge is trusted at 9 in 10 caught and 1 in 10 false, and not below", () => {
  assert.deepEqual([trusted(9, 1, 10), trusted(8, 0, 10), trusted(10, 2, 10)], [true, false, false]);
});
