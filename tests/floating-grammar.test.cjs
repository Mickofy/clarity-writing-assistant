const assert = require("node:assert/strict");
const test = require("node:test");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { createFloatingGrammar } = require("../src/floating-grammar");

const wait = () => new Promise((resolve) => setImmediate(resolve));
const encode = (text) => Buffer.from(text).toString("base64");

async function setup(t, options = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ipcMain = new EventEmitter();
  const child = new EventEmitter();
  const commands = [];
  const reads = [];
  const writes = [];
  const requests = [];
  let state;
  let tabHandler;
  const registrations = [];
  let visible = false;
  const sender = { mainFrame: {}, send: (_, next) => { state = next; } };
  const area = { workArea: { x: 0, y: 0, width: 1280, height: 720 } };
  child.stdout = new PassThrough();
  child.stdin = new PassThrough();
  child.stdin.on("data", (chunk) => {
    const command = JSON.parse(chunk);
    commands.push(command.action);
    if (command.action === "read") reads.push(command);
    if (command.action === "accept") writes.push(command);
  });
  child.kill = () => child.stdout.end();
  const app = createFloatingGrammar({
    ipcMain,
    initialBounds: options.initialBounds,
    onMove: options.onMove,
    addWord: options.addWord,
    hasWord: options.hasWord,
    onAccept: options.onAccept,
    onStatus: options.onStatus,
    preferences: () => ({ tab: options.tab === true, follow: options.follow === true, ...(options.preferences?.() || {}) }),
    globalShortcut: {
      isRegistered: () => !!tabHandler,
      register(key, handler) {
        registrations.push(key);
        if (options.conflict) return false;
        tabHandler = handler;
        return true;
      },
      unregister(key) {
        assert.equal(key, "Tab");
        assert.ok(tabHandler);
        tabHandler = undefined;
      },
    },
    screen: { getCursorScreenPoint: () => ({}), getDisplayNearestPoint: () => area, getDisplayMatching: () => area },
    BrowserWindow: class extends EventEmitter {
      webContents = sender;
      constructor(opts) {
        super();
        this.options = opts;
        this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
        options.onWindow?.(this);
      }
      async loadFile() {}
      getBounds() { return this.bounds; }
      setBounds(next) { this.bounds = next; }
      isVisible() { return visible; }
      showInactive() { visible = true; }
      setFocusable() {}
      focus() {}
      isDestroyed() { return false; }
      destroy() { visible = false; }
    },
    connect: () => child,
    check: options.check || (async (text) => {
      requests.push(text);
      return { ok: true, result: { text: text.replace("was", "were") } };
    }),
    copy: options.copy || (async () => true),
  });
  t.after(() => app.stop());
  const respond = (message) => child.stdout.write(JSON.stringify(message) + "\n");
  const act = (action, tabArg = options.tab, followArg = options.follow) =>
    ipcMain.emit("field-action", { sender, senderFrame: sender.mainFrame }, action, state.revision, tabArg, followArg);
  app.toggle();
  await wait();
  if (options.standby) {
    respond({ status: "standby" });
    return { requests, commands, reads, writes, respond, act, app, registrations, tab: () => tabHandler,
      state: () => state, status: () => state.status, visible: () => visible };
  }
  respond({ status: "ready", app: encode("Test") });
  assert.equal(state.status, "idle");
  assert.deepEqual(commands, ["read"]);
  return { requests, commands, reads, writes, respond, act, app, registrations, tab: () => tabHandler,
    edit: text => ipcMain.emit("field-edit", { sender, senderFrame: sender.mainFrame }, text, text.length),
    reply: (action, value) => ipcMain.emit("field-reply", { sender, senderFrame: sender.mainFrame }, action, value),
    state: () => state, status: () => state.status, visible: () => visible };
}

test("changing grammar mode invalidates a pending draft result and rechecks in the new mode", async t => {
  let mode = "local-first";
  const pending = [];
  const f = await setup(t, {
    preferences: () => ({ localOnly: mode === "local-only", grammarMode: mode }),
    check: text => new Promise(resolve => pending.push({ text, mode, resolve })),
  });
  f.act("write");
  f.edit("A draft.");
  if (f.state().paused) f.act("resume");
  t.mock.timers.tick(450);
  await wait();
  assert.equal(pending.length, 1);
  mode = "local-only";
  f.app.refreshPreferences(true);
  pending[0].resolve({ ok:true, result:{ text:"Stale result." } });
  await wait();
  assert.notEqual(f.state().replacement, "Stale result.");
  t.mock.timers.tick(450);
  await wait();
  assert.equal(pending.length, 2);
  assert.equal(pending[1].mode, "local-only");
  pending[1].resolve({ ok:true, local:true, result:{ text:"A draft." } });
  await wait();
  assert.equal(f.status(), "clean");
});

test("Reply drafts on demand, copies edits and discards stale requests", async t => {
  let localOnly = false;
  const calls = [];
  const copies = [];
  let resolve;
  const f = await setup(t, {
    preferences: () => ({ localOnly }),
    copy: async text => { copies.push(text); return true; },
    check: (text, current, mode, tone) => {
      calls.push({ text, mode, tone });
      return new Promise(done => { resolve = done; });
    },
  });
  f.act("mode-reply");
  assert.equal(f.state().rewriteMode, "grammar");
  f.act("write");
  f.act("mode-reply");
  f.edit("Hello!\nAny news?");
  t.mock.timers.tick(4000);
  assert.equal(calls.length, 0);
  f.reply("create", "friendly");
  assert.deepEqual(calls, [{ text: "Hello!\nAny news?", mode: "client_reply", tone: "friendly" }]);
  resolve({ ok: true, result: { text: "Hi! Which project?" } });
  await wait();
  assert.equal(f.state().replyText, "Hi! Which project?");
  f.reply("copy", "Which project do you mean?");
  await wait();
  assert.deepEqual(copies, ["Which project do you mean?"]);
  f.reply("create", "auto");
  f.edit("Different message");
  resolve({ ok: true, result: { text: "Old result" } });
  await wait();
  assert.equal(f.status(), "idle");
  assert.equal(f.state().replyText, undefined);
  localOnly = true;
  f.app.refreshPreferences();
  f.act("mode-reply");
  f.reply("create", "auto");
  assert.equal(calls.length, 2);
  assert.equal(f.state().rewriteMode, "grammar");
});

test("floating bar window disables native shadows and supports transparent rounded corners", async (t) => {
  let created;
  await setup(t, { standby: true, onWindow: (win) => { created = win; } });
  assert.ok(created);
  assert.equal(created.options.hasShadow, false);
  assert.equal(created.options.thickFrame, false);
  assert.equal(created.options.transparent, true);
  assert.equal(created.options.roundedCorners, false);
  assert.equal(created.options.backgroundColor, "#00000000");
});

test("dashboard controls the active session without exposing the draft or starting a new connection", async (t) => {
  const summaries = [];
  const defaults = { tab: false, follow: false };
  const f = await suggest(t, stable, { onStatus: info => summaries.push(info), preferences: () => defaults });
  assert.deepEqual(f.state().defaults, defaults);
  assert.equal(f.app.snapshot().linked, true);
  assert.equal(f.app.control("pause").paused, true);
  assert.equal(f.app.control("pause").paused, true);
  assert.equal(f.app.control("resume").paused, false);
  assert.equal(f.app.control("close").linked, true);
  assert.equal(summaries.some(info => "text" in info || "value" in info || "replacement" in info), false);
  f.app.stop();
  assert.deepEqual(summaries.at(-1), { status: "closed" });
  assert.equal(f.app.control("resume").status, "closed");
  assert.equal(f.app.control("show").status, "ready");
  await wait();
  assert.equal(f.app.control("write").draft, true);
  assert.equal(f.app.control("close").draft, true);
  assert.equal(f.requests.length, 1);
});

test("waits for the original field and reuses a reviewed result without another request", async (t) => {
  const f = await setup(t);
  const value = { status: "value", data: encode("We was here.") };
  f.respond(value);
  t.mock.timers.tick(300);
  f.respond({ status: "waiting" });
  t.mock.timers.tick(650);
  assert.equal(f.status(), "waiting");
  assert.deepEqual(f.requests, []);
  f.respond(value);
  t.mock.timers.tick(450);
  await wait();
  assert.equal(f.status(), "suggestion");
  f.respond({ status: "waiting" });
  t.mock.timers.tick(650);
  f.respond(value);
  assert.equal(f.status(), "suggestion");
  f.act("copy");
  await wait();
  assert.equal(f.status(), "copied");
  for (let i = 0; i < 450; i++) {
    t.mock.timers.tick(300);
    f.respond(value);
  }
  assert.equal(f.visible(), true);
  assert.equal(f.status(), "copied");
  assert.deepEqual(f.requests, ["We was here."]);
  t.mock.timers.tick(300);
  f.respond({ status: "value", data: encode("They was here.") });
  // Only the first word changed, so use the mid-sentence debounce.
  t.mock.timers.tick(1500);
  await wait();
  assert.equal(f.status(), "suggestion");
  assert.equal(f.requests.length, 2);
});

test("pause ignores an outstanding read, stops polling, and leaves the bar in place", async (t) => {
  const f = await setup(t);
  f.act("pause");
  f.respond({ status: "value", data: encode("Private text.") });
  t.mock.timers.tick(180000);
  assert.deepEqual(f.commands, ["read"]);
  assert.deepEqual(f.requests, []);
  assert.equal(f.visible(), true);
  assert.equal(f.status(), "paused");
  f.app.toggle();
  assert.deepEqual(f.commands, ["read", "read"]);
  f.respond({ status: "stopped" });
  t.mock.timers.tick(180000);
  assert.equal(f.status(), "unsupported");
  assert.equal(f.visible(), true);
  f.act("close");
  assert.equal(f.visible(), false);
});

const original = "Hi!\n  We was here.  ";
const corrected = "Hi!\n  We were here.  ";
const editRequest = {
  action: "accept", expected: encode(original), offset: 6, length: 12, replacement: encode("We were here."),
};
const stable = { status: "value", data: encode(original), writable: true, quiet: true };

async function suggest(t, field = stable, options = {}) {
  const f = await setup(t, options);
  f.respond(field);
  t.mock.timers.tick(450);
  await wait();
  assert.equal(f.status(), "suggestion");
  assert.equal(f.tab(), undefined, "wait for focus confirmation");
  f.respond(field);
  return f;
}

test("a failed manual switch keeps automatic following available", async (t) => {
  const f = await suggest(t, stable, { follow: true });
  f.respond({ status: "waiting" });
  f.act("link");
  assert.equal(f.commands.at(-1), "switch");
  f.respond({ status: "waiting" });
  t.mock.timers.tick(300);
  assert.equal(f.reads.at(-1).follow, true);
  f.respond({ status: "followed", app: encode("Notepad") });
  assert.equal(f.state().app, "Notepad");
  assert.equal(f.status(), "idle");
});

test("Switch starts checking the new field directly and retains the Tab preference", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  f.respond({ status: "waiting" });
  t.mock.timers.tick(650);
  f.act("link");
  f.respond(stable);
  assert.equal(f.commands.at(-1), "switch");
  f.respond({ status: "ready", app: encode("New chat") });
  assert.equal(f.status(), "idle");
  assert.equal(f.state().app, "New chat");
  assert.equal(f.commands.at(-1), "read");
  f.respond(stable);
  t.mock.timers.tick(450);
  await wait();
  f.respond(stable);
  assert.equal(f.state().tabActive, true);
  assert.equal(f.requests.length, 2);
});

test("Tab uses the same one-shot acceptance and verification as a click", async (t) => {
  const saved = [];
  const f = await suggest(t, stable, { tab: true, onAccept: (...pair) => saved.push(pair) });
  assert.deepEqual(f.registrations, ["Tab"]);
  assert.equal(f.state().tabActive, true);
  const press = f.tab();
  press();
  press();
  assert.equal(f.tab(), undefined);
  assert.equal(f.status(), "applying");
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(300);
    f.respond(stable);
  }
  assert.deepEqual(f.writes, [editRequest]);
  f.respond({ status: "verify" });
  t.mock.timers.tick(300);
  f.respond({ ...stable, data: encode(corrected) });
  assert.equal(f.status(), "applied");
  assert.deepEqual(saved, [["We was here.", "We were here.", true]]);
  assert.equal(f.tab(), undefined);
});

test("following a new chat clears the old Tab binding and checks even identical text afresh", async (t) => {
  const f = await suggest(t, stable, { tab: true, follow: true });
  assert.equal(f.reads[0].follow, true);
  const old = f.tab();
  f.respond({ status: "followed", app: encode("Chat B") });
  assert.equal(f.state().app, "Chat B");
  assert.equal(f.status(), "idle");
  assert.equal(f.tab(), undefined);
  old();
  assert.equal(f.status(), "idle");
  f.respond(stable);
  t.mock.timers.tick(450);
  await wait();
  assert.equal(f.requests.length, 2);
  assert.equal(f.status(), "suggestion");
  f.respond(stable);
  assert.ok(f.tab());
  assert.deepEqual(f.writes, []);
});

test("clicking another chat during Accept cancels the edit", async (t) => {
  const f = await suggest(t, stable, { follow: true });
  f.act("accept");
  t.mock.timers.tick(300);
  f.respond({ status: "followed", app: encode("Other") });
  for (let i = 0; i < 4; i++) {
    f.respond(stable);
    t.mock.timers.tick(300);
  }
  assert.deepEqual(f.writes, []);
  assert.equal(f.state().app, "Other");
});

test("pause suspends click detection and resume re-enables it", async (t) => {
  const f = await setup(t, { follow: true });
  f.respond({ status: "waiting" });
  f.act("pause");
  t.mock.timers.tick(2000);
  assert.deepEqual(f.commands, ["read", "suspend"]);
  f.act("resume");
  assert.equal(f.reads.at(-1).follow, true);
});

test("disabled follow never requests automatic changes and rejects unsolicited switches", async (t) => {
  const f = await setup(t, { follow: false });
  assert.equal(f.reads[0].follow, undefined);
  f.respond({ status: "followed", app: encode("Unrelated") });
  assert.equal(f.status(), "unsupported");
  assert.deepEqual(f.commands, ["read"]);
  assert.deepEqual(f.requests, []);
});

for (const action of ["pause", "ignore", "close", "copy", "blur", "edit", "timeout", "stop"]) {
  test("Tab is released on " + action, async (t) => {
    const f = await suggest(t, stable, { tab: true });
    const old = f.tab();
    assert.equal(typeof old, "function");
    if (action === "blur") f.respond({ status: "waiting" });
    else if (action === "edit") f.respond({ ...stable, data: encode("Changed.") });
    else if (action === "timeout") {
      t.mock.timers.tick(350);
      assert.equal(typeof f.tab(), "function");
      t.mock.timers.tick(650);
    }
    else if (action === "stop") f.app.stop();
    else f.act(action);
    assert.equal(f.tab(), undefined);
    old();
    assert.notEqual(f.status(), "applying");
    assert.equal(f.writes.length, 0);
  });
}

test("a Tab conflict leaves the other shortcut alone and the button usable", async (t) => {
  const f = await suggest(t, stable, { tab: true, conflict: true });
  assert.equal(f.tab(), undefined);
  assert.equal(f.state().tabConflict, true);
  f.act("accept");
  assert.equal(f.status(), "applying");
});

test("Tab recovers after a temporary conflict only on a fresh field read", async (t) => {
  const options = { tab: true, conflict: true };
  const f = await suggest(t, stable, options);
  options.conflict = false;
  t.mock.timers.tick(300);
  f.respond(stable);
  assert.equal(f.registrations.length, 1);
  t.mock.timers.tick(700);
  assert.equal(f.tab(), undefined);
  f.respond(stable);
  assert.equal(f.state().tabConflict, false);
  assert.equal(f.state().tabActive, true);
  f.tab()();
  assert.equal(f.status(), "applying");
});

for (const app of ["Messenger", "WhatsApp", "Chrome", "Telegram"]) {
  test(app + " accepts only the reviewed paragraph of a multiline draft", async (t) => {
    const f = await setup(t, { follow: true, tab: true });
    f.respond({ status: "followed", app: encode(app) });
    const prefix = "Hello 👋\r\nWe was here.\r\n  ";
    const value = prefix + "We was here.  \r\n";
    const message = { ...stable, data: encode(value) };
    f.respond(message);
    t.mock.timers.tick(1500);
    await wait();
    f.respond(message);
    assert.deepEqual(f.requests, ["We was here."]);
    f.tab()();
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(300);
      f.respond(message);
    }
    assert.deepEqual(f.writes, [{ ...editRequest, follow: true, expected: encode(value), offset: prefix.length }]);
    f.respond({ status: "verify" });
    t.mock.timers.tick(300);
    f.respond({ ...stable, data: encode(prefix + "We were here.  \r\n") });
    assert.equal(f.status(), "applied");
  });
}

test("a rejected text range releases Tab and keeps Copy available without a retry", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  f.tab()();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(300);
    f.respond(stable);
  }
  f.respond({ status: "blocked", copyOnly: true });
  t.mock.timers.tick(300);
  f.respond(stable);
  assert.equal(f.status(), "suggestion");
  assert.equal(f.state().canAccept, false);
  assert.equal(f.tab(), undefined);
  f.act("accept");
  assert.equal(f.writes.length, 1);
  f.act("copy");
  await wait();
  assert.equal(f.status(), "copied");
});

test("no Tab registration for opt-out", async (t) => {
  const f = await suggest(t, stable, { tab: false });
  assert.deepEqual(f.registrations, []);
});

test("no Tab registration for paragraph-only connections", async (t) => {
  const other = await suggest(t, { ...stable, writable: false }, { tab: true });
  assert.deepEqual(other.registrations, []);
});

test("accept changes one paragraph once and only claims success after reading it back", async (t) => {
  const f = await suggest(t);
  assert.equal(f.state().canAccept, true);
  f.act("accept");
  f.act("accept");
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(300);
    f.respond(stable);
  }
  assert.deepEqual(f.writes, [editRequest]);
  f.respond({ status: "verify" });
  t.mock.timers.tick(300);
  f.respond(stable);
  assert.equal(f.status(), "applying");
  t.mock.timers.tick(300);
  f.respond({ ...stable, data: encode(corrected) });
  assert.equal(f.status(), "applied");
  assert.equal(f.writes.length, 1);
  assert.equal(f.requests.length, 1);
  assert.equal(f.visible(), true);
});

for (const reason of ["typing", "focus loss", "pause", "unsupported", "recent input"]) {
  test("accept does not write after " + reason, async (t) => {
    const f = await suggest(t, { ...stable, writable: reason !== "unsupported" });
    if (reason === "unsupported") assert.equal(f.state().canAccept, false);
    f.act("accept");
    if (reason === "pause") f.act("pause");
    const message = reason === "typing" ? { ...stable, data: encode("New draft.") }
      : reason === "focus loss" ? { status: "waiting" }
      : { ...stable, quiet: reason !== "recent input" };
    if (reason !== "pause") {
      for (let i = 0; i < 8; i++) {
        t.mock.timers.tick(300);
        f.respond(message);
      }
    }
    assert.equal(f.writes.length, 0);
    assert.notEqual(f.status(), "applied");
  });
}

test("an unconfirmed edit never repeats automatically or shows as applied", async (t) => {
  const f = await suggest(t);
  f.act("accept");
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  f.respond({ status: "verify" });
  for (let i = 0; i < 8; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  assert.equal(f.state().unverified, true);
  assert.equal(f.state().canAccept, false);
  assert.equal(f.status(), "suggestion");
  f.act("accept");
  assert.equal(f.writes.length, 1);
});

test("in-flight non-review read does not burn a review poll", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  t.mock.timers.tick(100);
  const preCount = f.reads.length;
  assert.equal(f.reads.at(-1).review, undefined);
  f.tab()();
  assert.equal(f.status(), "applying");
  // Stale non-review read finishes with unchanged text: must not count toward 3 review polls.
  f.respond(stable);
  t.mock.timers.tick(200);
  assert.equal(f.reads.length, preCount + 1);
  assert.equal(f.reads.at(-1).review, true);
  f.respond(stable);
  t.mock.timers.tick(200);
  f.respond(stable);
  assert.equal(f.writes.length, 0);
  t.mock.timers.tick(200);
  f.respond(stable);
  assert.deepEqual(f.writes, [editRequest]);
});

test("in-flight non-review read with edited text cancels acceptance immediately", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  t.mock.timers.tick(100);
  f.tab()();
  assert.equal(f.status(), "applying");
  f.respond({ ...stable, data: encode("New draft.") });
  assert.equal(f.writes.length, 0);
  assert.notEqual(f.status(), "applying");
});

test("partial replacement during verify waits for completion", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  f.tab()();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  assert.equal(f.writes.length, 1);
  f.respond({ status: "verify" });
  t.mock.timers.tick(200);
  f.respond({ ...stable, data: encode("Hi!\n  We wer  ") });
  assert.equal(f.status(), "applying");
  t.mock.timers.tick(200);
  f.respond({ ...stable, data: encode(corrected) });
  assert.equal(f.status(), "applied");
});

test("unrelated edit during verify cancels and re-checks", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  f.tab()();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  f.respond({ status: "verify" });
  t.mock.timers.tick(200);
  f.respond({ ...stable, data: encode("Completely different text.") });
  assert.notEqual(f.status(), "applying");
  assert.notEqual(f.status(), "applied");
});

test("standby connect immediately listens using saved preferences and waits for a followed editor", async (t) => {
  const f = await setup(t, { standby: true, follow: true, tab: true });
  assert.equal(f.status(), "waiting");
  assert.equal(f.state().tabEnabled, true);
  assert.equal(f.state().following, true);
  assert.equal(f.reads.at(-1).follow, true);
  f.respond({ status: "followed", app: encode("Slack") });
  assert.equal(f.status(), "idle");
  assert.equal(f.state().app, "Slack");
  f.respond(stable);
  t.mock.timers.tick(450);
  await wait();
  assert.equal(f.status(), "suggestion");
});

test("connecting directly honors disabled tab and follow preferences without confirmation", async (t) => {
  const f = await setup(t, { standby: false, preferences: () => ({ tab: false, follow: false }) });
  assert.equal(f.status(), "idle");
  assert.equal(f.state().tabEnabled, false);
  assert.equal(f.state().following, false);
  assert.equal(f.reads.at(-1).follow, undefined);
});

test("remembers and clamps dragged floating bar position", async (t) => {
  let win;
  const moves = [];
  const f = await setup(t, {
    initialBounds: () => ({ x: 5000, y: -200 }),
    onMove: (pos) => moves.push(pos),
    onWindow: (instance) => { win = instance; },
  });
  assert.equal(win.bounds.x, 1280 - 360);
  assert.equal(win.bounds.y, 0);
  win.setBounds({ ...win.bounds, x: 240, y: 120 });
  win.emit("moved");
  assert.equal(moves.length, 0);
  t.mock.timers.tick(250);
  assert.deepEqual(moves, [{ x: 240, y: 120 }]);
  f.app.stop();
});

test("compact floating bar expands width for panels and restores right-edge anchor on collapse", async (t) => {
  let win;
  const f = await setup(t, {
    standby: true,
    initialBounds: () => ({ x: 920, y: 24 }),
    onWindow: (instance) => { win = instance; },
  });
  assert.equal(f.status(), "waiting");
  assert.equal(win.bounds.width, 360);
  assert.equal(win.bounds.height, 42);
  assert.equal(win.bounds.x, 920);
  // Opening options shifts the expanded panel left to stay on screen.
  f.act("toggle-options");
  assert.equal(win.bounds.width, 396);
  assert.equal(win.bounds.height, 166);
  assert.equal(win.bounds.x, 1280 - 396);
  // Collapsing restores the compact bounds and original anchor.
  f.act("toggle-options");
  assert.equal(win.bounds.width, 360);
  assert.equal(win.bounds.height, 42);
  assert.equal(win.bounds.x, 920);
});

test("mid-session options toggle Tab and Follow clicks without reconnecting", async (t) => {
  const f = await suggest(t, stable, { tab: true, follow: true });
  assert.ok(f.tab());
  f.act("toggle-options");
  assert.equal(f.state().optionsOpen, true);
  f.act("set-options", false, false);
  assert.equal(f.tab(), undefined);
  assert.equal(f.state().tabEnabled, false);
  assert.equal(f.state().following, false);
  assert.ok(f.commands.includes("suspend"));
  f.act("set-options", true, false);
  f.respond(stable);
  assert.equal(f.state().tabEnabled, true);
  assert.ok(f.tab());
});

test("one-click + Dict adds a replaced spelling word and re-checks the field", async (t) => {
  const added = [];
  const words = new Set();
  const f = await suggest(t, { ...stable, data: encode("Hello Micko.") }, {
    addWord: (word) => { added.push(word); words.add(word.toLowerCase()); return true; },
    hasWord: (word) => words.has(word.toLowerCase()),
    check: async (text) => words.has("micko")
      ? { ok: true, local: true, result: { text } }
      : { ok: true, local: true, spellingWords: ["Micko"], result: { text: text.replace("Micko", "Micro") } },
  });
  assert.equal(f.state().dictWord, "Micko");
  f.act("add-word");
  assert.deepEqual(added, ["Micko"]);
  assert.equal(f.status(), "idle");
  f.respond({ ...stable, data: encode("Hello Micko.") });
  t.mock.timers.tick(450);
  await wait();
  assert.equal(f.status(), "clean");
});

test("grammar-only suggestion does not expose dictWord", async (t) => {
  const grammarOnly = await suggest(t, stable);
  assert.equal(grammarOnly.state().dictWord, null);
});

test("quick Undo restores the applied correction without recounting acceptance", async (t) => {
  const saved = [];
  const f = await suggest(t, stable, { tab: true, onAccept: (...pair) => saved.push(pair) });
  f.tab()();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  f.respond({ status: "verify" });
  t.mock.timers.tick(200);
  f.respond({ ...stable, data: encode(corrected) });
  assert.equal(f.status(), "applied");
  assert.equal(f.state().canUndo, true);
  assert.equal(saved.length, 1);

  f.act("undo");
  assert.equal(f.status(), "applying");
  assert.equal(f.state().undoing, true);
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond({ ...stable, data: encode(corrected) });
  }
  assert.deepEqual(f.writes.at(-1), {
    action: "accept",
    expected: encode(corrected),
    offset: 6,
    length: "We were here.".length,
    replacement: encode("We was here."),
  });
  f.respond({ status: "verify" });
  t.mock.timers.tick(200);
  f.respond(stable);
  assert.equal(f.status(), "undone");
  assert.equal(f.state().canUndo, false);
  assert.equal(saved.length, 1);
});

test("editing after applied clears Undo availability", async (t) => {
  const f = await suggest(t, stable, { tab: true });
  f.tab()();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(200);
    f.respond(stable);
  }
  f.respond({ status: "verify" });
  t.mock.timers.tick(200);
  f.respond({ ...stable, data: encode(corrected) });
  assert.equal(f.state().canUndo, true);
  t.mock.timers.tick(300);
  f.respond({ ...stable, data: encode("Edited something else.") });
  assert.equal(f.state().canUndo, false);
  f.act("undo");
  assert.equal(f.writes.length, 1);
});

test("toggle-mode switches between grammar and express, re-checks the field, blocks localOnly, and resets on close", async (t) => {
  const seen = [];
  let localOnly = false;
  const f = await setup(t, {
    preferences: () => ({ localOnly }),
    check: async (text, _current, mode) => {
      seen.push({ text, mode });
      return {
        ok: true,
        local: mode === "grammar",
        result: { text: mode === "express" ? "When should they be used?" : text },
      };
    },
  });
  assert.equal(f.state().rewriteMode, "grammar");
  f.respond({ status: "value", writable: true, data: encode("When are they recommended to use?") });
  t.mock.timers.tick(450);
  await wait();
  assert.deepEqual(seen.at(-1), { text: "When are they recommended to use?", mode: "grammar" });
  assert.equal(f.status(), "clean");

  f.act("mode-express");
  assert.equal(f.state().rewriteMode, "express");
  assert.equal(f.status(), "idle");
  f.respond({ status: "value", writable: true, data: encode("When are they recommended to use?") });
  t.mock.timers.tick(450);
  await wait();
  assert.deepEqual(seen.at(-1), { text: "When are they recommended to use?", mode: "express" });
  assert.equal(f.status(), "suggestion");
  assert.equal(f.state().replacement, "When should they be used?");

  localOnly = true;
  f.app.refreshPreferences();
  assert.equal(f.state().rewriteMode, "grammar");
  f.act("mode-express");
  assert.equal(f.state().rewriteMode, "grammar");

  localOnly = false;
  f.app.refreshPreferences();
  f.act("mode-express");
  assert.equal(f.state().rewriteMode, "express");
  f.act("mode-grammar");
  assert.equal(f.state().rewriteMode, "grammar");
  f.act("mode-express");
  f.act("close");
  f.app.show();
  await wait();
  assert.equal(f.state().rewriteMode, "grammar");
});

test("toggle-mode while paused keeps paused state and applies new mode on resume", async (t) => {
  const seen = [];
  const f = await setup(t, {
    check: async (text, _current, mode) => {
      seen.push({ text, mode });
      return { ok: true, local: mode === "grammar", result: { text } };
    },
  });
  f.act("pause");
  assert.equal(f.status(), "paused");
  assert.equal(f.state().rewriteMode, "grammar");

  f.act("toggle-mode");
  assert.equal(f.status(), "paused");
  assert.equal(f.state().rewriteMode, "express");
  assert.equal(seen.length, 0);

  f.act("resume");
  f.respond({ status: "value", writable: true, data: encode("Hello there.") });
  t.mock.timers.tick(450);
  await wait();
  assert.deepEqual(seen.at(-1), { text: "Hello there.", mode: "express" });

  f.act("pause");
  f.act("toggle-mode");
  assert.equal(f.status(), "paused");
  assert.equal(f.state().rewriteMode, "grammar");
});

test("Write mode Understand explains full multiline draft on demand, expands height, copies cleanly, and restores field mode", async (t) => {
  let win;
  const seen = [];
  const copied = [];
  const accepted = [];
  let localOnly = false;
  let pendingExplain;
  const sampleResult = {
    contentType: "instructions",
    simpleMeaning: "Follow these two steps carefully.",
    breakdownLabel: "steps",
    keyPoints: ["Open settings", "Turn on sync"],
    actionNeeded: "Enable sync on your device.",
    unfamiliarTerms: [],
    ambiguityNote: "",
  };
  const ipcMain = new EventEmitter();
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stdin = new PassThrough();
  child.kill = () => child.stdout.end();
  let state;
  let visible = false;
  const sender = { mainFrame: {}, send: (_, next) => { state = next; } };
  const area = { workArea: { x: 0, y: 0, width: 1280, height: 720 } };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const app = createFloatingGrammar({
    ipcMain,
    onAccept: (...args) => accepted.push(args),
    preferences: () => ({ tab: false, follow: false, localOnly }),
    globalShortcut: { isRegistered: () => false, register: () => true, unregister: () => {} },
    screen: { getCursorScreenPoint: () => ({}), getDisplayNearestPoint: () => area, getDisplayMatching: () => area },
    BrowserWindow: class extends EventEmitter {
      webContents = sender;
      constructor(opts) {
        super();
        this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
        win = this;
      }
      async loadFile() {}
      getBounds() { return this.bounds; }
      setBounds(next) { this.bounds = next; }
      isVisible() { return visible; }
      showInactive() { visible = true; }
      setFocusable() {}
      focus() {}
      isDestroyed() { return false; }
      destroy() { visible = false; }
    },
    connect: () => child,
    check: async (text, _current, mode) => {
      seen.push({ text, mode });
      if (mode === "understand" && pendingExplain) {
        return new Promise((resolve) => { pendingExplain.resolve = resolve; });
      }
      return mode === "understand"
        ? { ok: true, result: sampleResult }
        : { ok: true, local: true, result: { text } };
    },
    copy: async (text) => { copied.push(text); return true; },
  });
  t.after(() => app.stop());
  const act = (action) => ipcMain.emit("field-action", { sender, senderFrame: sender.mainFrame }, action, state.revision);
  const edit = (text) => ipcMain.emit("field-edit", { sender, senderFrame: sender.mainFrame }, text, text.length);

  app.show();
  await wait();

  // mode-understand is ignored outside Write mode.
  act("mode-understand");
  assert.equal(state.rewriteMode, "grammar");

  // Switch field mode to express, then enter Write mode and switch to Understand.
  act("mode-express");
  assert.equal(state.rewriteMode, "express");
  act("write");
  assert.equal(state.draft, true);
  act("mode-understand");
  assert.equal(state.rewriteMode, "understand");
  assert.equal(win.bounds.height, 336);

  // Typing a multiline draft does not auto-trigger check.
  const multiline = "Step 1: Open settings.\nStep 2: Turn on sync.";
  edit(multiline);
  t.mock.timers.tick(5000);
  await wait();
  assert.equal(seen.length, 0);

  // Explicit Explain sends full multiline draft and expands panel to 472px.
  act("explain");
  assert.equal(state.status, "checking");
  await wait();
  assert.deepEqual(seen.at(-1), { text: multiline, mode: "understand" });
  assert.equal(state.status, "explained");
  assert.equal(win.bounds.height, 472);
  assert.deepEqual(state.explanation, sampleResult);

  // Copy emits formatted plain text, keeps explanation visible, and does not call onAccept.
  act("copy");
  await wait();
  assert.equal(state.status, "copied");
  assert.equal(win.bounds.height, 472);
  assert.deepEqual(accepted, []);
  assert.ok(copied[0].includes("Step-by-step:\n1. Open settings\n2. Turn on sync"));

  // Editing discards stale in-flight explanation.
  pendingExplain = {};
  act("explain");
  assert.equal(state.status, "checking");
  edit("Changed text.");
  pendingExplain.resolve({ ok: true, result: sampleResult });
  pendingExplain = null;
  await wait();
  assert.equal(state.status, "idle");
  assert.equal(state.explanation, null);

  // Back restores prior field mode (express).
  act("back");
  assert.equal(state.draft, false);
  assert.equal(state.rewriteMode, "express");

  // Enabling localOnly in Write/Understand forces reset to grammar.
  act("write");
  act("mode-understand");
  assert.equal(state.rewriteMode, "understand");
  localOnly = true;
  app.refreshPreferences();
  assert.equal(state.rewriteMode, "grammar");
  act("mode-understand");
  assert.equal(state.rewriteMode, "grammar");
});
