const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createDictionary} = require("../src/dictionary");

test("personal dictionary validates, deduplicates case-insensitively, persists, and clears", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-dict-"));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  let notices = 0;
  const dict = createDictionary(dir, () => notices++);
  assert.deepEqual(dict.list(), []);
  assert.equal(dict.add("bad word"), false);
  assert.equal(dict.add("a"), false);
  assert.equal(dict.add("1234"), false);
  assert.equal(dict.add("Micko"), true);
  assert.equal(dict.add("micko"), false);
  assert.equal(dict.add("florb"), true);
  assert.equal(dict.has("MICKO"), true);
  assert.deepEqual(dict.list(), ["florb", "Micko"]);
  assert.deepEqual(dict.words(), ["florb", "micko"]);
  assert.equal(notices, 2);

  const restored = createDictionary(dir);
  assert.deepEqual(restored.list(), ["florb", "Micko"]);
  assert.equal(restored.remove("FLORB"), true);
  assert.equal(restored.remove("missing"), false);
  assert.deepEqual(createDictionary(dir).list(), ["Micko"]);
  restored.clear();
  assert.deepEqual(createDictionary(dir).list(), []);
});

test("personal dictionary caps stored entries at 500", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-dict-cap-"));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const dict = createDictionary(dir);
  for (let i = 0; i < 510; i++) dict.add(`Word${i}x`);
  assert.equal(dict.list().length, 500);
});
