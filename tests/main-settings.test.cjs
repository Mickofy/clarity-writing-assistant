const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  DEFAULT_SETTINGS,
  sanitizeSettingsPatch,
  acceleratorToWindowsVirtualKeys,
  shortcutAcceleratorForAction,
  loadSettings,
} = require("../src/main/settings");

test("sanitizeSettingsPatch allowlists known keys and rejects pollution or invalid types", () => {
  const payload = JSON.parse(
    '{"floatingEnabled":true,"localOnly":"yes","extraKey":"evil","__proto__":{"polluted":true},"floatingPosition":{"x":120.4,"y":44.6},"shortcuts":{"quickExpress":"CommandOrControl+Alt+X","bogus":"Ctrl+Z"}}',
  );
  const next = sanitizeSettingsPatch(DEFAULT_SETTINGS, payload);
  assert.equal(next.floatingEnabled, true);
  assert.equal(next.localOnly, undefined);
  assert.equal("extraKey" in next, false);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(next.floatingPosition, { x: 120, y: 45 });
  assert.equal(next.shortcuts.quickExpress, "CommandOrControl+Alt+X");
  assert.equal("bogus" in next.shortcuts, false);
});

test("grammar mode migrates legacy local-only settings and rejects invalid modes", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [localOnly, mode] of [[true, "local-only"], [false, "local-first"]]) {
    fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ localOnly }));
    const loaded = loadSettings(dir);
    assert.equal(loaded.grammarMode, mode);
    assert.equal("localOnly" in loaded, false);
  }
  assert.equal(sanitizeSettingsPatch(DEFAULT_SETTINGS, { grammarMode: "ai-only" }).grammarMode, "ai-only");
  assert.equal(sanitizeSettingsPatch({ ...DEFAULT_SETTINGS, grammarMode: "local-only" }, { grammarMode: "invalid" }).grammarMode, "local-only");
});

test("Client Reply keeps custom shortcuts from either version of tool 03", () => {
  assert.equal(shortcutAcceleratorForAction(DEFAULT_SETTINGS, "client_reply"), "CommandOrControl+Alt+R");
  for (const key of ["quickConcise", "quickClientReply"]) {
    const settings = sanitizeSettingsPatch({ shortcuts: { [key]: "CommandOrControl+Shift+C" } }, {});
    assert.equal(shortcutAcceleratorForAction(settings, "client_reply"), "CommandOrControl+Shift+C");
    assert.equal("quickConcise" in settings.shortcuts, false);
  }
});

test("acceleratorToWindowsVirtualKeys converts accelerators to Windows VK codes", () => {
  assert.deepEqual(acceleratorToWindowsVirtualKeys("CommandOrControl+Alt+Q"), [0x11, 0x12, 0x51]);
  assert.deepEqual(acceleratorToWindowsVirtualKeys("Shift+F5"), [0x10, 0x74]);
  assert.deepEqual(acceleratorToWindowsVirtualKeys("Ctrl+Super+A"), [0x11, 0x5b, 0x5c, 0x41]);
});
