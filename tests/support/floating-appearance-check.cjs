const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

app.disableHardwareAcceleration();
let win;
const root = path.join(__dirname, "../..");
const read = code => win.webContents.executeJavaScript(code);
async function setState(state) {
  win.webContents.send("field-state", { revision: 1, defaults: {}, ...state });
  await read("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
}
async function capture(name) {
  const shot = await win.webContents.capturePage();
  fs.writeFileSync(path.join(os.tmpdir(), `clarity-pill-${name}.png`), shot.toPNG());
}
async function checkBounds() {
  const result = await read(`(() => {
    const controls = [...document.querySelectorAll("header button")].filter(b => b.getClientRects().length);
    return controls.map(b => {
      const r = b.getBoundingClientRect();
      return {left:r.left, right:r.right, top:r.top, bottom:r.bottom};
    });
  })()`);
  for (const [i, rect] of result.entries()) {
    assert.ok(rect.left >= 0 && rect.right <= 360 && rect.top >= 0 && rect.bottom <= 42);
    if (i) assert.ok(result[i-1].right <= rect.left, "header controls overlap");
  }
}

app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 360, height: 42, show: false, frame: false, transparent: true,
    webPreferences: { preload:path.join(root, "src/field-preload.js"), contextIsolation:true, nodeIntegration:false, sandbox:true, backgroundThrottling:false },
  });
  await win.loadFile(path.join(root, "src/renderer/field.html"));
  await setState({status:"ready", linked:false});
  assert.equal(await read("document.querySelector('.field-wordmark').textContent"), "Clarity");
  assert.equal(await read("label.textContent"), "Ready");
  const geometry = await read(`(() => {
    const segment = modeSeg.getBoundingClientRect();
    const connect = buttons.link.getBoundingClientRect();
    const selected = document.querySelector('[data-mode-pick="grammar"]').getBoundingClientRect();
    return {segmentHeight:segment.height, connectHeight:connect.height, selectedWidth:selected.width, selectedHeight:selected.height, gap:connect.left-segment.right};
  })()`);
  assert.ok(Math.abs(geometry.segmentHeight - geometry.connectHeight) <= 2, "mode selector and Connect share a visual height");
  assert.ok(geometry.selectedWidth > geometry.selectedHeight, "selected mode has a horizontal shape");
  assert.ok(geometry.gap >= 6, "mode selector and Connect have breathing room");
  await checkBounds();
  await capture("ready");
  let action;
  ipcMain.once("field-action", (_event, value) => { action = value; });
  await read("buttons.link.click()");
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(action, "link");
  await setState({status:"idle", linked:true, app:"A long application name that should never overlap the controls", following:true});
  assert.equal(await read("label.textContent"), "Live");
  await checkBounds();
  await capture("connected");
  await setState({status:"idle", linked:true, app:"Notepad", following:true});
  assert.equal(await read("label.textContent"), "Notepad");
  await checkBounds();
  await setState({status:"paused", linked:true, paused:true, following:false});
  await checkBounds();
  await capture("paused");
  win.setSize(396, 98);
  await setState({status:"applied", linked:true, canUndo:true});
  assert.equal(await read("hint.textContent"), "Correction applied");
  const centered = await read(`(() => {
    const footer = document.querySelector("footer").getBoundingClientRect();
    const undo = buttons.undo.getBoundingClientRect();
    const hintBox = hint.getBoundingClientRect();
    return {footerCenter:(footer.top+footer.bottom)/2, undoCenter:(undo.top+undo.bottom)/2, hintCenter:(hintBox.top+hintBox.bottom)/2};
  })()`);
  assert.ok(Math.abs(centered.footerCenter - centered.undoCenter) < 1);
  assert.ok(Math.abs(centered.footerCenter - centered.hintCenter) < 1);
  await capture("applied");
  win.setSize(396, 336);
  await setState({status:"paused", draft:true, paused:true, draftStarted:false, hasText:false, defaults:{grammarMode:"ai-only"}});
  assert.equal(await read("getComputedStyle(document.querySelector('.field-wordmark')).display"), "none");
  assert.equal(await read("reply.hidden"), false);
  assert.match(await read("preview.textContent"), /AI checks may send/);
  await capture("draft");
  console.log("PILL_APPEARANCE_OK");
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
