const assert = require("node:assert/strict");
const test = require("node:test");
const { createLiveGrammar } = require("../src/live-grammar");

const wait = () => new Promise((resolve) => setImmediate(resolve));
const ok = (text) => ({ ok: true, result: { text } });

test("debounces edits, scopes paragraphs and preserves surrounding whitespace", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  let state;
  const grammar = createLiveGrammar(async (text) => {
    calls.push(text);
    return ok("We were here.");
  }, (next) => { state = next; });
  grammar.edit("We");
  t.mock.timers.tick(1499);
  assert.deepEqual(calls, []);
  const first = "One.\n  We was here.  \n";
  grammar.edit(first + "Unrelated.", first.length);
  t.mock.timers.tick(450);
  await wait();
  assert.deepEqual(calls, ["We was here."]);
  assert.equal(state.offset, 7);
  assert.equal(state.replacement, "We were here.");
  grammar.edit("We were here.");
  t.mock.timers.tick(450);
  await wait();
  assert.equal(state.status, "clean");
  grammar.edit("x".repeat(2001));
  assert.equal(state.status, "tooLong");
  grammar.edit("  ");
  t.mock.timers.tick(2000);
  assert.equal(calls.length, 2);
});

test("runs only the latest queued edit and ignores results after reset", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let resolve;
  const calls = [];
  let state;
  const grammar = createLiveGrammar((text) => {
    calls.push(text);
    return new Promise((done) => { resolve = done; });
  }, (next) => { state = next; });
  for (const input of ["First", "Next", "Latest"]) {
    grammar.edit(input);
    t.mock.timers.tick(1500);
  }
  assert.deepEqual(calls, ["First"]);
  resolve(ok("Old suggestion"));
  await wait();
  assert.deepEqual(calls, ["First", "Latest"]);
  assert.equal(state.status, "checking");
  grammar.reset();
  resolve(ok("Late suggestion"));
  await wait();
  assert.equal(state.status, "idle");
});

test("failure leaves the draft alone and the next edit can retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let state;
  const grammar = createLiveGrammar(async (text) => {
    if (text === "First.") throw new Error("offline");
    return ok("Fixed.");
  }, (next) => { state = next; });
  grammar.edit("First.");
  t.mock.timers.tick(450);
  await wait();
  assert.equal(state.status, "error");
  grammar.edit("next");
  t.mock.timers.tick(1500);
  await wait();
  assert.equal(state.status, "suggestion");
});

test("saving settings skip fragments and wait three seconds for a finished sentence", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const calls = [];
  const grammar = createLiveGrammar(async text => {
    calls.push(text);
    return ok(text);
  }, () => {}, () => ({slow:true, finished:true}));
  grammar.edit("We are");
  t.mock.timers.tick(4000);
  grammar.edit("We are here.");
  t.mock.timers.tick(2999);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  await wait();
  assert.deepEqual(calls, ["We are here."]);
});
