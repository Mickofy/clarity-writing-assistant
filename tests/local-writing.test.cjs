const test = require("node:test");
const assert = require("node:assert/strict");
const {learningInsights} = require("../src/renderer/local-writing");

test("repeated edits count once per category per correction, with the most frequent first", () => {
  const rows = learningInsights([
    {before:"i sent it.", after:"I sent it."},
    {before:"We was here. They was late.", after:"We were here. They were late."},
    {before:"You was here.", after:"You were here."},
  ]);
  assert.deepEqual(rows.map(row => [row.title, row.count]), [
    ["Subject and verb agreement", 2], ["Capital I", 1],
  ]);
  assert.equal(rows[0].from, "We was");
  assert.equal(rows[0].to, "We were");
});

test("matches article, apostrophe, capitalization and punctuation changes", () => {
  const rows = learningInsights([
    {before:"we dont have a hour", after:"We don’t have an hour."},
  ]);
  assert.deepEqual(rows.map(row => row.title).sort(),
    ["A or an", "Apostrophes", "Sentence capitals", "Sentence endings"]);
});

test("matches preposition changes", () => {
  const rows = learningInsights([
    {before:"I will meet you in Monday.", after:"I will meet you on Monday."},
    {before:"She is proud for her work.", after:"She is proud of her work."},
  ]);
  assert.deepEqual(rows.map(row => [row.title, row.count]), [["Prepositions", 2]]);
  assert.equal(rows[0].from, "in");
  assert.equal(rows[0].to, "on");
});

test("empty, unreadable, unchanged and shifted examples do not produce speculative tips", () => {
  assert.deepEqual(learningInsights([null, {before:"Done.", after:"Done."},
    {before:"We was here", after:"Yesterday we were there."},
    {before:"She was here.", after:"She is here."}]), []);
  assert.deepEqual(learningInsights([]), []);
});
