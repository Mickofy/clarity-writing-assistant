const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");

app.disableHardwareAcceleration();
let window;
let copies = [];
let requests = [];
let hides = 0;
let failCopy = false;
let rejectRequest = false;
let deferred = null;
const controls = [];
ipcMain.handle("test-control", (_, action) => {
  controls.push(action);
  return { status: action === "pause" ? "paused" : "idle", canPause: true,
    paused: action === "pause", linked: true, app: "Messenger" };
});

ipcMain.handle("test-copy", (_event, text) => {
  if (failCopy) return false;
  copies.push(text);
  return true;
});
ipcMain.handle("test-hide", () => { hides += 1; return true; });
ipcMain.handle("test-paste", () => ({ ok: true }));
ipcMain.handle("test-improve", async (_event, payload) => {
  requests.push(payload);
  if (rejectRequest) throw new Error("offline");
  if (deferred) return new Promise((resolve) => { deferred.resolve = resolve; });
  return payload.mode === "client_reply"
    ? { ok: true, result: { text: "What error message do you see when you export?" } }
    : payload.mode === "understand"
      ? {
          ok: true,
          result: {
            contentType: "instructions",
            simpleMeaning: "Inspect the log first before changing anything.",
            breakdownLabel: "steps",
            keyPoints: ["Open the log file.", "Note any error lines."],
            actionNeeded: "Report the root cause without editing files.",
            unfamiliarTerms: [{ term: "root cause", meaning: "The main reason something broke." }],
            ambiguityNote: "Does not specify which environment.",
          },
        }
      : { ok: true, result: { text: "I will check it." } };
});

const evaluate = (code) => window.webContents.executeJavaScript(code);
async function until(code) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate(code)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${code}`);
}
async function click(id) {
  await evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
}
async function type(id, value) {
  await evaluate(`(() => {
    const field = document.getElementById(${JSON.stringify(id)});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}
async function screenshot(name) {
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  const folder = path.join(os.tmpdir(), "clarity-conversation-check");
  await fs.mkdir(folder, { recursive: true });
  const capture = await window.webContents.capturePage();
  const file = path.join(folder, `${name}.png`);
  await fs.writeFile(file, capture.toPNG());
  console.log(`SCREENSHOT ${file}`);
}

app.whenReady().then(async () => {
  window = new BrowserWindow({
    width: 860, height: 760, show: false, frame: false,
    webPreferences: {
      preload: path.join(__dirname, "conversation-preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    },
  });
  const errors = [];
  window.webContents.on("console-message", (_event, level, message) => {
    if (level === 3 && !message.includes("test-improve")) errors.push(message);
  });
  await window.loadFile(path.join(__dirname, "../../src/renderer/index.html"));
  await until("currentView === 'dashboard' && assistantControl.dataset.actionName === 'enable'");
  assert.equal(await evaluate("views.main.offsetHeight"), 0);
  await until("requestsTotal.textContent === '85'");
  assert.equal(await evaluate("formatEstimatedCost(0.0001234)"), "$0.000123");
  assert.equal(await evaluate("formatEstimatedCost(0.0000001)"), "<$0.000001");
  assert.equal(await evaluate("formatEstimatedCost(0)"), "$0.00");
  assert.equal(await evaluate("formatEstimatedCost(0.0123)"), "$0.01");
  assert.equal(await evaluate("costLabel.textContent"), "Partial estimated cost");
  assert.equal(await evaluate("costNote.textContent"), "83 of 85 requests priced");
  assert.equal(await evaluate("costNote.hidden"), false);
  await click("costNote");
  assert.equal(await evaluate("activityHelp.open"), true);
  assert.equal(await evaluate("document.activeElement.tagName"), "SUMMARY");
  assert.match(await evaluate("activityHelp.textContent"), /failed attempts/);
  await screenshot("dashboard-help");
  await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  assert.equal(await evaluate("activityHelp.open"), false);
  await evaluate("plot.children[0].focus(); plot.children[0].click()");
  const selectedDate = await evaluate("chartDay.textContent");
  await evaluate("plot.children[0].blur()");
  assert.equal(await evaluate("chartDay.textContent"), selectedDate);
  assert.equal(await evaluate("plot.children[0].getAttribute('aria-pressed')"), "true");
  await screenshot("dashboard");
  await click("openLog");
  await until("logList.children.length === 4");
  assert.equal(await evaluate("saveRequestText.checked"), false);
  await click("saveRequestText");
  await until("currentSettings.saveRequestText && !savingDashboard");
  await screenshot("request-log");
  await click("unchangedOnly");
  await until("logList.children.length === 1");
  assert.match(await evaluate("logList.textContent"), /sent the files yesterday/);
  await click("unchangedOnly");
  await evaluate("reasonFilter.value = 'spelling'; reasonFilter.dispatchEvent(new Event('change'))");
  await until("logList.children.length === 2");
  await click("clearLog");
  assert.equal(await evaluate("logList.children.length"), 2);
  await click("clearLog");
  await until("!logList.children.length");
  await click("logBack");
  assert.equal(await evaluate("currentView"), "dashboard");
  assert.equal(requests.length, 0);
  await evaluate("document.querySelectorAll('[data-days]')[1].click()");
  await until("plot.children.length === 30");
  await click("slow");
  await until("currentSettings.slow && !savingDashboard");
  await click("slow");
  await until("!currentSettings.slow && !savingDashboard");
  await click("openReview");
  await until("reviewList.querySelector('mark') !== null");
  assert.match(await evaluate("insightList.textContent"), /Subject and verb agreement/);
  assert.equal(await evaluate("dashboardBtn.getAttribute('aria-current')"), "page");
  assert.equal(await evaluate("insightList.querySelector('summary span').textContent"), "2 corrections");
  assert.equal(await evaluate("learnPatterns.checked"),true);
  await screenshot("review");
  await click("learnPatterns");
  await until("currentSettings.learnPatterns === false && !savingDashboard");
  await click("forgetPatterns");
  assert.equal(await evaluate("forgetPatterns.textContent"), "Confirm deletion");
  await click("forgetPatterns");
  await until("forgetPatterns.hidden && !patternList.children.length");
  assert.ok(await evaluate("reviewList.querySelector('mark') !== null"));
  await click("clearReview");
  await click("clearReview");
  await until("!reviewList.querySelector('mark')");
  assert.equal(await evaluate("insightList.children.length"), 0);
  await click("reviewBack");
  const shellScroll = await evaluate("document.querySelector('.workspace').scrollLeft");
  const originalFocus = await evaluate("document.activeElement.id");
  await click("drawerToggleBtn");
  assert.equal(await evaluate("document.querySelector('.workspace').scrollLeft"), shellScroll);
  assert.equal(await evaluate("document.activeElement.id"), "drawerCloseBtn");
  assert.equal(await evaluate("utilityDrawer.inert"), false);
  await click("drawerCloseBtn");
  assert.equal(await evaluate("document.activeElement.id"), originalFocus);
  assert.equal(await evaluate("utilityDrawer.inert"), true);
  await click("drawerToggleBtn");
  assert.equal(await evaluate("document.querySelector('.workspace').scrollLeft"), shellScroll);
  await evaluate("Promise.all(utilityDrawer.getAnimations().map(animation => animation.finished.catch(() => {})))");
  assert.equal(await evaluate("Math.round(utilityDrawer.getBoundingClientRect().right)"), await evaluate("Math.round(document.querySelector('.workspace').getBoundingClientRect().right) - 1"));
  await click("assistantControl");
  await until("currentSettings.floatingEnabled && !savingDashboard");
  window.webContents.send("test-status", {status:"ready"});
  await until("assistantControl.dataset.actionName === 'write'");
  assert.equal(await evaluate("views.dashboard.scrollHeight <= views.dashboard.clientHeight"), true);
  await screenshot("dashboard-ready");
  window.webContents.send("test-status", {status:"idle", app:"Messenger", linked:true, canPause:true});
  await until("assistantControl.dataset.actionName === 'pause'");
  await screenshot("dashboard-active");
  await click("assistantControl");
  await until("assistantControl.dataset.actionName === 'resume'");
  await click("assistantControl");
  await until("assistantControl.dataset.actionName === 'pause'");
  assert.deepEqual(controls, ["pause", "resume"]);
  await evaluate("grammarMode.value = 'local-only'; grammarMode.dispatchEvent(new Event('change', { bubbles: true }))");
  await until("currentSettings.grammarMode === 'local-only' && !savingDashboard");
  assert.match(await evaluate("grammarModeHelp.textContent"), /this device/);
  await evaluate("grammarMode.value = 'ai-only'; grammarMode.dispatchEvent(new Event('change', { bubbles: true }))");
  await until("currentSettings.grammarMode === 'ai-only' && !savingDashboard");
  assert.match(await evaluate("grammarModeHelp.textContent"), /AI service/);
  await click("tabByDefault");
  await until("currentSettings.tabByDefault === false");
  await until("localEngines.textContent.includes('Harper + LanguageTool')");
  await screenshot("settings");
  await until("drawerOpen");
  await until("!modelConnectionFields.disabled");
  await type("modelUrl", "https://first.example");
  await type("modelApiKey", "synthetic-only");
  await type("modelUrl", "https://second.example");
  assert.equal(await evaluate("modelApiKey.value"), "");
  await type("modelApiKey", "synthetic-only");
  await evaluate("modelProvider.value = 'worker'; modelProvider.dispatchEvent(new Event('change'))");
  assert.equal(await evaluate("modelApiKey.value + modelUrl.value"), "");
  assert.match(await evaluate("modelApiKeyHelp.textContent"), /WRITING_APP_TOKEN/);
  await click("drawerCloseBtn");
  assert.equal(requests.length, 0);
  await click("toolsBtn");
  await until("currentView === 'main'");
  await evaluate("document.getAnimations().forEach(animation => animation.finish())");
  await screenshot("writing-tools");
  await type("sourceText", "");
  await evaluate("document.querySelector('[data-action=client_reply]').click()");
  assert.equal(await evaluate("currentView"), "writingResult");
  assert.equal(await evaluate("document.activeElement.id"), "clientMessage");
  assert.equal(requests.length, 0);
  assert.equal(await evaluate("generateReplyBtn.disabled"), true);
  assert.equal(await evaluate("suggestionCard.classList.contains('hidden')"), false);
  await evaluate("document.querySelector('[data-reply-tone=friendly]').click()");
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=friendly]').getAttribute('aria-pressed')"), "true");
  assert.equal(requests.length, 0);
  await type("clientMessage", "Can you check the invoice?");
  assert.equal(await evaluate("clientMessage.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',shiftKey:true,cancelable:true}))"), true);
  assert.equal(requests.length, 0);
  await evaluate("clientMessage.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',bubbles:true,cancelable:true}))");
  await until("suggestionText.value === 'What error message do you see when you export?'");
  assert.equal(requests[0].text, "Can you check the invoice?");
  assert.equal(requests[0].tone, "friendly");
  assert.equal(await evaluate("clientMessage.value"), requests[0].text);
  await type("clientMessage", "A different client message");
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=casual]').disabled"), false);
  rejectRequest = true;
  await click("generateReplyBtn");
  await until("replyToneStatus.textContent.includes('Try again')");
  assert.equal(await evaluate("clientMessage.value"), "A different client message");
  assert.equal(await evaluate("suggestionText.value"), "What error message do you see when you export?");
  rejectRequest = false;
  await evaluate("document.querySelector('#writingResultView [data-back]').click()");
  requests.length = 0;
  await type("sourceText", "The export failed again. Can you help?");
  await evaluate("document.querySelector('[data-action=client_reply]').click()");
  await until("currentView === 'writingResult' && currentWritingMode === 'client_reply'");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].mode, "client_reply");
  assert.equal(requests[0].text, "The export failed again. Can you help?");
  assert.equal(await evaluate("clientMessage.value"), requests[0].text);
  assert.equal(await evaluate("suggestionText.value"), "What error message do you see when you export?");
  assert.equal(await evaluate("document.activeElement.id"), "suggestionText");
  assert.equal(await evaluate("replaceSuggestionBtn.offsetHeight"), 0);
  assert.equal(await evaluate("copySuggestionBtn.textContent"), "COPY REPLY");
  await screenshot("client-reply");
  await type("suggestionText", "Could you send a screenshot of the export error?");
  failCopy = true;
  await click("copySuggestionBtn");
  await until("!copySuggestionBtn.disabled && !notice.classList.contains('hidden')");
  assert.equal(copies.length, 0);
  assert.equal(await evaluate("suggestionText.value"), "Could you send a screenshot of the export error?");
  failCopy = false;
  await click("copySuggestionBtn");
  await until("!copySuggestionBtn.disabled");
  assert.deepEqual(copies, ["Could you send a screenshot of the export error?"]);
  assert.equal(await evaluate("currentView"), "writingResult");
  assert.equal(requests.length, 1);
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=auto]').getAttribute('aria-pressed')"), "true");
  await evaluate("document.querySelector('[data-reply-tone=casual]').click()");
  await until("replyToneStatus.textContent === 'Reply updated.'");
  assert.deepEqual(requests[1], { mode: "client_reply", text: requests[0].text, tone: "casual" });
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=casual]').getAttribute('aria-pressed')"), "true");
  assert.equal(await evaluate("suggestionText.value"), "What error message do you see when you export?");
  await type("suggestionText", "Keep this edit if the request fails.");
  rejectRequest = true;
  await evaluate("document.querySelector('[data-reply-tone=friendly]').click()");
  await until("!document.querySelector('[data-reply-tone=friendly]').disabled && replyToneStatus.textContent.includes('still here')");
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=casual]').getAttribute('aria-pressed')"), "true");
  assert.equal(await evaluate("suggestionText.value"), "Keep this edit if the request fails.");
  rejectRequest = false;
  await evaluate("document.querySelector('#writingResultView [data-back]').click()");
  // Verify Understand This renders adaptive breakdown, type badge, action heading, terms, ambiguity, and copies plain text.
  await type("sourceText", "Inspect the log first, note error lines, do not edit files.");
  await evaluate("document.querySelector('[data-action=understand]').click()");
  await until("currentView === 'understandResult'");
  assert.equal(await evaluate("understandTypeBadge.textContent"), "INSTRUCTIONS");
  assert.equal(await evaluate("understandTypeBadge.classList.contains('hidden')"), false);
  assert.equal(await evaluate("breakdownLabel.textContent"), "STEP-BY-STEP");
  assert.equal(await evaluate("breakdownList.querySelectorAll('ol li').length"), 2);
  assert.equal(await evaluate("whatTheyWantLabel.textContent"), "WHAT YOU NEED TO DO");
  assert.equal(await evaluate("termsList.querySelectorAll('.term-row').length"), 1);
  assert.equal(await evaluate("ambiguityCard.classList.contains('hidden')"), false);
  await click("copyUnderstandBtn");
  await until("!copyUnderstandBtn.disabled");
  assert.match(copies.at(-1), /Step-by-step:\n1\. Open the log file\.\n2\. Note any error lines\./);
  assert.match(copies.at(-1), /What you need to do:\nReport the root cause without editing files\./);
  copies.length = 0;
  requests.length = 0;
  await click("helpReplyBtn");
  await until("currentView === 'writingResult' && currentWritingMode === 'client_reply'");
  assert.equal(await evaluate("document.querySelector('[data-reply-tone=auto]').getAttribute('aria-pressed')"), "true");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].text, "Inspect the log first, note error lines, do not edit files.");
  assert.equal(requests[0].context, undefined);
  await evaluate("document.querySelector('#writingResultView [data-back]').click()");
  const invoice = "Can you review the invoice?\n" + "Detailed item description. ".repeat(400).trim();
  await type("sourceText", invoice);
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'3',altKey:true}))");
  await until("currentView === 'writingResult' && currentWritingMode === 'client_reply'");
  assert.equal(requests.length, 2);
  assert.equal(requests[1].text, invoice);
  assert.ok(await evaluate("clientMessage.scrollHeight > clientMessage.clientHeight"));
  assert.ok(await evaluate("suggestionText.clientHeight > 100 && copySuggestionBtn.getBoundingClientRect().bottom <= innerHeight"));
  assert.equal(requests[1].context, undefined);
  assert.equal(await evaluate("clientMessage.value"), requests[1].text);
  await evaluate("document.querySelector('#writingResultView [data-back]').click()");
  assert.equal(await evaluate("currentView"), "main");
  await type("sourceText", "Draft to keep");
  await click("dashboardBtn");
  await click("toolsBtn");
  assert.equal(await evaluate("sourceText.value"), "Draft to keep");
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))");
  assert.equal(await evaluate("currentView"), "dashboard");
  window.webContents.send("test-open", {source:"selected", captured:true, text:"Shortcut selection", phase:"ready"});
  await until("currentView === 'main' && sourceText.value === 'Shortcut selection'");
  window.webContents.send("test-open", {action:"client_reply", source:"selected", phase:"ready",
    captured:true, text:"Can you review the design?"});
  await until("currentView === 'writingResult' && currentWritingMode === 'client_reply'");
  assert.equal(requests.at(-1).text, "Can you review the design?");
  assert.equal(requests.at(-1).context, undefined);
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))");
  assert.equal(await evaluate("currentView"), "main");
  // Escape cancels a pending request. A late reply must not replace the source.
  deferred = {};
  await evaluate("document.querySelector('[data-action=client_reply]').click()");
  await until("currentView === 'loading'");
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))");
  deferred.resolve({ ok: true, result: { text: "Late result" } });
  deferred = null;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(await evaluate("currentView"), "main");
  deferred = {};
  await evaluate("document.querySelector('[data-action=client_reply]').click()");
  await until("currentView === 'loading'");
  deferred.resolve({ ok: true, result: { text: "  " } });
  deferred = null;
  await until("currentView === 'main' && noticeTitle.textContent === 'Could not draft a reply'");
  assert.equal(await evaluate("sourceText.value"), "Can you review the design?");
  rejectRequest = true;
  await evaluate("document.querySelector('[data-action=client_reply]').click()");
  await until("currentView === 'main' && !notice.classList.contains('hidden')");
  assert.equal(await evaluate("sourceText.value"), "Can you review the design?");
  rejectRequest = false;
  // Copy and Replace in Grammar/Express keep the result on screen.
  await evaluate("showView('main')");
  await type("sourceText", "i will check it");
  await evaluate("document.querySelector('[data-action=grammar]').click()");
  await until("currentView === 'writingResult'");
  await click("copySuggestionBtn");
  await until("!copySuggestionBtn.disabled");
  await click("replaceSuggestionBtn");
  await until("!replaceSuggestionBtn.disabled");
  assert.equal(await evaluate("currentView"), "writingResult");
  assert.equal(await evaluate("suggestionText.value"), "I will check it.");
  assert.equal(hides, 0);
  assert.equal(copies.length, 1);
  assert.equal(await evaluate("clientMessageCard.offsetHeight"), 0);
  assert.equal(await evaluate("copySuggestionBtn.textContent"), "COPY");
  assert.ok(await evaluate("replaceSuggestionBtn.offsetHeight") > 0);
  await evaluate("showView('main')");
  await click("writeSourceBtn");
  await evaluate("document.getAnimations().forEach(animation => animation.finish())");
  assert.equal(await evaluate("document.querySelector('.source-tab.active').id"), "writeSourceBtn");
  const count = requests.length;
  const draft = "Another paragraph.\n  i will checks it.  ";
  await type("sourceText", draft);
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(requests.length, count);
  await click("liveGrammar");
  await until("!!draftSuggestion");
  assert.deepEqual(requests.at(-1), { mode: "grammar", text: "i will checks it.", live: true });
  assert.equal(await evaluate("livePreview.textContent"), "I will check it.");
  assert.ok(await evaluate("livePreview.querySelectorAll('mark').length >= 2"));
  await screenshot("grammar");
  await click("ignoreGrammar");
  assert.equal(await evaluate("sourceText.value"), draft);
  assert.equal(await evaluate("draftSuggestion"), null);
  deferred = {};
  await type("sourceText", "Old sentence.");
  for (let i = 0; i < 100 && !deferred.resolve; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await type("sourceText", draft);
  deferred.resolve({ ok: true, result: { text: "Late result" } });
  deferred = null;
  await until("!!draftSuggestion");
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',ctrlKey:true}))");
  assert.equal(await evaluate("sourceText.value"), "Another paragraph.\n  I will check it.  ");
  await click("copyDraft");
  await until("!copyDraft.disabled");
  assert.equal(copies.at(-1), "Another paragraph.\n  I will check it.  ");
  await click("selectedSourceBtn");
  assert.equal(await evaluate("sourceText.value"), "i will check it");
  await click("writeSourceBtn");
  assert.equal(await evaluate("sourceText.value"), copies.at(-1));
  await type("sourceText", "i will checks it.");
  await until("!!draftSuggestion");
  await click("acceptGrammar");
  assert.equal(await evaluate("sourceText.selectionStart"), "I will check it.".length);
  assert.equal(await evaluate("sourceText.selectionEnd"), "I will check it.".length);
  await click("drawerToggleBtn");
  await click("floatingEnabled");
  await until("currentSettings.floatingEnabled === true");
  await evaluate("document.getAnimations().forEach(animation => animation.finish())");
  await screenshot("grammar-settings");
  await click("drawerCloseBtn");
  await click("dashboardBtn");
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', {key:'4',altKey:true}))");
  await until("currentView === 'writingResult'");
  assert.equal(requests.at(-1).mode, "grammar");
  await click("dashboardBtn");
  window.webContents.send("test-open", {action:"express", source:"selected", phase:"ready",
    captured:true, text:"Test the shortcut"});
  await until("currentView === 'writingResult' && currentWritingMode === 'express'");
  assert.equal(requests.at(-1).mode, "express");
  window.webContents.send("test-open", {reason:"startup"});
  await until("currentView === 'dashboard'");
  assert.deepEqual(errors, []);
  const dictionary = require("../../src/local-checker").createLocalChecker();
  try {
    assert.deepEqual(await dictionary.analyze("We was here."), {text:"We were here.",needsAI:false});
  } finally {
    dictionary.stop();
  }
  console.log("CONVERSATION_CHECK_OK");
  app.exit(0);
}).catch((error) => {
  console.error(error.stack);
  app.exit(1);
});
