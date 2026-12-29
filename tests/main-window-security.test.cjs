const { test } = require("node:test");
const assert = require("node:assert/strict");
const { hardenWindow, hardenSession, isMainFrame } = require("../src/main/window-security");

test("IPC accepts only the expected window's own main frame", () => {
  const sender = { mainFrame: {} };
  const win = { webContents: sender };
  assert.equal(isMainFrame({ sender, senderFrame: sender.mainFrame }, win), true);
  assert.equal(isMainFrame({ sender, senderFrame: {} }, win), false);
  assert.equal(isMainFrame({ sender, senderFrame: null }, win), false);
  assert.equal(isMainFrame({ sender: {}, senderFrame: sender.mainFrame }, win), false);
});

test("hardenWindow denies window opens and navigation", () => {
  let openHandler;
  let navHandler;
  const win = {
    webContents: {
      setWindowOpenHandler(fn) { openHandler = fn; },
      on(event, fn) {
        if (event === "will-navigate") navHandler = fn;
      },
    },
  };
  hardenWindow(win);
  assert.deepEqual(openHandler({ url: "https://example.com" }), { action: "deny" });
  let prevented = false;
  navHandler({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
});

test("hardenSession denies permission requests by default", () => {
  let permHandler;
  hardenSession({
    defaultSession: {
      setPermissionRequestHandler(fn) { permHandler = fn; },
    },
  });
  let allowed = null;
  permHandler({}, "media", (result) => { allowed = result; });
  assert.equal(allowed, false);
});
