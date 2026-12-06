// A fault planted in each rule of scripts/register-rules.mjs, and the near miss it must let through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formulaProblem, norm, quantities, quotationProblems, quotations, registerProblems, timeWords, unquoted, valueQuoted } from "../scripts/register-rules.mjs";

test("quantities reads numbers in digits and words, and leaves dates out", () => {
  assert.deepEqual([...quantities("On 6 April 2026 the rate rose by 4.8% to £1,241.30, in eight of the years 2011 to 2026 and 2026/27")].sort(), ["1241.3", "4.8", "8"]);
  assert.deepEqual([...quantities("£2,000 and 2,026 people")].sort(), ["2000", "2026"]);
  assert.deepEqual([...quantities("from 66 in 2026 to 67, and from 4% in 2025 to 12.40%")].sort(), ["12.4", "4", "66", "67"]);
});

test("a claim fails on a quantity its passage lacks, and not on a date", () => {
  assert.deepEqual(unquoted({ statement: "In 2026 it rose by 4.9%.", passage: "an increase of 4.8%" }), ["4.9"]);
  assert.deepEqual(unquoted({ statement: "In 2026 it rose in eight years.", passage: "in 8 of the years" }), []);
  assert.deepEqual(unquoted({ statement: "We found 3.", passage: null }), []);
});

test("a figure's value must be in its passage, in any scale and not rounded", () => {
  assert.equal(valueQuoted({ value: 241.3, passage: "is £241.30 a week" }), true);
  assert.equal(valueQuoted({ value: 260000, passage: "0.26 million more" }), true);
  assert.equal(valueQuoted({ value: 250.7, passage: "is £241.30 a week" }), false);
  assert.equal(valueQuoted({ value: 8.6, passage: "to 9 per cent of GDP" }), false);
});

test("a calculated figure fails when its sum is wrong, or an input has moved on", () => {
  const figures = { rate: { value: 241.3 }, now: { value: 149.2 }, then: { value: 112.6 } };
  assert.equal(formulaProblem({ value: 12547.6, formula: "£241.30 × 52", inputs: ["rate"] }, figures), null);
  assert.equal(formulaProblem({ value: 32.5, formula: "(149.2 ÷ 112.6 − 1) × 100", inputs: ["now", "then"] }, figures), null);
  assert.match(formulaProblem({ value: 12547.7, formula: "£241.30 × 52", inputs: ["rate"] }, figures), /gives 12547.6/);
  assert.match(formulaProblem({ value: 12547.6, formula: "£241.30 × 52", inputs: ["rate"] }, { rate: { value: 250.7 } }), /does not use rate/);
  assert.match(formulaProblem({ value: 1, formula: "rate times 52", inputs: [] }, figures), /cannot be worked out/);
});

test("time words are found whole", () => {
  assert.deepEqual(timeWords("The latest figure, now for this year"), ["latest", "now", "this year"]);
  assert.deepEqual(timeWords("It is known that the concurrent rate rose"), []);
});

test("a quotation is read across inline tags, not across blocks, and not from the gap after a short one", () => {
  assert.deepEqual(quotations('<p>It says "the full <b>rate</b> is paid" here.</p>'), ["the full rate is paid"]);
  assert.deepEqual(quotations('<p>For "pension" and then also for "uprating".</p>'), []);
  assert.deepEqual(quotations('<p>An odd " mark</p><p>and another " mark in this block</p>'), []);
  assert.deepEqual(quotations("<p>He said: <q>the rate is paid weekly</q></p><blockquote><p>It is paid monthly.</p></blockquote>"), ["the rate is paid weekly", "It is paid monthly."]);
  assert.equal(norm("The  DWP’s words."), "the dwp's words");
});

const none = { claim_numbers: {}, figure_values: {}, time_words: {} };
const figure = { label: "Rate", definition: "Gross current expenditure.", value: 8.6, passage: "to 9 per cent", classification: "estimate" };
const excused = { ...none, figure_values: { f: { value: 8.6, why: "From the table." } }, time_words: { f: { phrases: ["Gross current expenditure"], until: null, why: "An accounting term." } } };

test("an exception covers what it names and nothing more", () => {
  assert.equal(registerProblems({ f: figure }, {}, none, "2026-12-06").length, 2);
  assert.deepEqual(registerProblems({ f: figure }, {}, excused, "2026-12-06"), []);
  assert.match(registerProblems({ f: { ...figure, value: 8.7 } }, {}, excused, "2026-12-06").join(), /f is 8.7/);
  assert.match(registerProblems({ f: { ...figure, label: "The current rate" } }, {}, excused, "2026-12-06").join(), /says "current" with no date/);
  const claim = { c: { statement: "It rose from 66 to 67.", passage: "to 67" } };
  const sixtySix = { ...none, claim_numbers: { c: { numbers: ["66"], why: "The heading." } } };
  assert.deepEqual(registerProblems({}, claim, sixtySix, "2026-12-06"), []);
  assert.match(registerProblems({}, { c: { ...claim.c, statement: "It rose from 66 to 68." } }, sixtySix, "2026-12-06").join(), /states 66, 68/);
});

test("an exception fails when it is out of date, not needed or gives no reason", () => {
  const until = (date) => ({ ...excused, time_words: { f: { ...excused.time_words.f, until: date } } });
  assert.deepEqual(registerProblems({ f: figure }, {}, until("2026-12-06"), "2026-12-06"), []);
  assert.match(registerProblems({ f: figure }, {}, until("2026-12-05"), "2026-12-06").join(), /held until 2026-12-05/);
  assert.match(registerProblems({}, {}, excused, "2026-12-06").join(), /"f" is no longer needed/);
  assert.match(registerProblems({ f: figure }, {}, { ...excused, figure_values: { f: { value: 8.6 } } }, "2026-12-06").join(), /gives no reason/);
});

test("a page may quote a passage or the site's own label, and nothing else without a reason", () => {
  const page = [["/", '<button>Copy a link to this</button><p>Press "Copy a link to this". It says "the rate is paid weekly".</p>']];
  assert.deepEqual(quotationProblems(page, ["We say the rate is paid weekly here", null], {}), []);
  assert.match(quotationProblems(page, ["the rate is paid monthly"], {}).join(), /quotes "the rate is paid weekly"/);
  assert.deepEqual(quotationProblems(page, [], { "the rate is paid weekly": "A report's title." }), []);
  assert.match(quotationProblems([], [], { "gone from the page": "Was a title." }).join(), /no longer needed/);
});
