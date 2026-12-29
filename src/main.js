const {
  app,
  BrowserWindow,
  ClipboardItem,
  globalShortcut,
  clipboard,
  ipcMain,
  Menu,
  safeStorage,
  screen,
  session,
  Tray,
} = require("electron");

const { Blob } = require("buffer");
const { spawn } = require("node:child_process");
const path = require("path");
const { createInterface } = require("node:readline");
const { createPasteSession } = require("./paste-session");
const { createFloatingGrammar } = require("./floating-grammar");
const { createLocalChecker, localFirst } = require("./local-checker");
const { createLanguageTool } = require("./language-tool");
const { createUsage } = require("./usage");
const { createDictionary } = require("./dictionary");
const { hardenWindow, hardenSession, isMainFrame } = require("./main/window-security");
const {
  DEFAULT_SETTINGS,
  sanitizeSettingsPatch,
  loadSettings,
  saveSettingsFile,
  shortcutAcceleratorForAction,
} = require("./main/settings");
const { createClipboardHelpers } = require("./main/clipboard");
const { createWindowsHelpers } = require("./main/win-helpers");
const { createApiClient } = require("./main/api-client");
const { createModelConnectionStore } = require("./main/model-connection");

let usage;
let modelConnection;
let personalDictionary;
let installingGrammar = false;
let mainWindow = null;
let tray = null;
let lastExternalWindowHandle = null;
let assistantOpenRequestId = 0;
let settings = null;
const assistantFrameWaiters = new Map();
const rendererReadyStates = new WeakMap();

const gotSingleInstanceLock = app.requestSingleInstanceLock();

const WRITING_API_URL = (process.env.WRITING_API_URL || "").replace(/\/+$/, "");
const WRITING_APP_TOKEN = process.env.WRITING_APP_TOKEN || "";

const WINDOW_WIDTH = 860;
const WINDOW_HEIGHT = 760;
const WINDOW_ICON = path.join(__dirname, "..", "build", "icon.ico");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFromMainWindow(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && isMainFrame(event, mainWindow));
}

function waitForAssistantFrameReady(requestId, timeoutMs = 300) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (assistantFrameWaiters.get(requestId) === finish) {
        assistantFrameWaiters.delete(requestId);
      }
      resolve(Boolean(ready));
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    assistantFrameWaiters.set(requestId, finish);
  });
}

function signalAssistantFrameReady(requestId) {
  const id = Number(requestId);
  if (!Number.isFinite(id)) return;
  const finish = assistantFrameWaiters.get(id);
  if (finish) finish(true);
}

function cancelAssistantFrameWaiters() {
  for (const finish of [...assistantFrameWaiters.values()]) {
    finish(false);
  }
}

function hideMainWindow() {
  assistantOpenRequestId += 1;
  cancelAssistantFrameWaiters();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.webContents.setBackgroundThrottling(true); } catch {}
  mainWindow.hide();
  try { mainWindow.setOpacity(1); } catch {}
}

function showMainWindow() {
  if (mainWindow.isMinimized()) mainWindow.restore();
  try { mainWindow.setOpacity(1); } catch {}
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  const open = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      showMainWindow();
    } else {
      showStartupWindow().catch((error) => {
        console.error("Could not show Clarity:", error);
      });
    }
  };
  tray = new Tray(WINDOW_ICON);
  tray.setToolTip("Clarity AI Assistant");
  tray.on("click", open);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Clarity", click: open },
    { label: "Quit Clarity", role: "quit" },
  ]));
}

function getNativeWindowHandle(windowRef = mainWindow) {
  try {
    const buffer = windowRef?.getNativeWindowHandle();
    if (!buffer) return null;
    if (buffer.length >= 8) {
      return Number(buffer.readBigUInt64LE(0));
    }
    return buffer.readUInt32LE(0);
  } catch {
    return null;
  }
}

function getCursorWindowPlacement() {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const area = display.workArea;
  const margin = 20;

  let x = Math.round(area.x + (area.width - WINDOW_WIDTH) / 2);
  let y = Math.round(area.y + (area.height - WINDOW_HEIGHT) / 2);

  if (WINDOW_WIDTH > area.width - margin * 2) x = area.x + margin;
  if (WINDOW_HEIGHT > area.height - margin * 2) y = area.y + margin;

  return {
    display,
    bounds: { x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
  };
}

function getWindowDisplay(windowRef = mainWindow) {
  if (!windowRef || windowRef.isDestroyed()) return null;
  try {
    return screen.getDisplayMatching(windowRef.getBounds());
  } catch {
    return null;
  }
}

function placeWindow(placement = null) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return placement || getCursorWindowPlacement();
  }
  const target = placement || getCursorWindowPlacement();
  mainWindow.setPosition(target.bounds.x, target.bounds.y, false);
  return target;
}

const clipboardHelpers = createClipboardHelpers({ clipboard, ClipboardItem, Blob });

const winHelpers = createWindowsHelpers({
  clipboardHelpers,
  getMainWindow: () => mainWindow,
  getOpenRequestId: () => assistantOpenRequestId,
  getNativeWindowHandle: () => getNativeWindowHandle(),
  getLastExternalWindowHandle: () => lastExternalWindowHandle,
  placeWindow,
  delay,
});

const { callWritingApi } = createApiClient({
  getApiUrl: () => WRITING_API_URL,
  getApiToken: () => WRITING_APP_TOKEN,
  getModelConnection: () => modelConnection.getConnection(),
  getSettings: () => settings,
  getUsage: () => usage,
});

function createWindow(initialBounds = null) {
  const options = {
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: WINDOW_WIDTH,
    maxWidth: WINDOW_WIDTH,
    minHeight: WINDOW_HEIGHT,
    maxHeight: WINDOW_HEIGHT,
    icon: WINDOW_ICON,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    minimizable: true,
    movable: true,
    backgroundColor: "#00000000",
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };

  if (
    initialBounds &&
    Number.isFinite(initialBounds.x) &&
    Number.isFinite(initialBounds.y)
  ) {
    options.x = Math.round(initialBounds.x);
    options.y = Math.round(initialBounds.y);
  }

  const windowRef = hardenWindow(new BrowserWindow(options));
  mainWindow = windowRef;

  let resolveRendererReady;
  const rendererReadyPromise = new Promise((resolve) => {
    resolveRendererReady = resolve;
  });
  const rendererReadyState = { ready: false, promise: rendererReadyPromise };
  rendererReadyStates.set(windowRef, rendererReadyState);

  windowRef.webContents.once("did-finish-load", () => {
    rendererReadyState.ready = true;
    resolveRendererReady(true);
  });

  windowRef
    .loadFile(path.join(__dirname, "renderer", "index.html"))
    .catch((error) => {
      console.error("Could not load Clarity renderer:", error);
      resolveRendererReady(false);
    });

  windowRef.on("blur", () => {
    setTimeout(async () => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow !== windowRef) {
        return;
      }
      const foreground = await winHelpers.getForegroundWindowHandle();
      const self = getNativeWindowHandle(windowRef);
      if (foreground && foreground !== self) {
        lastExternalWindowHandle = foreground;
      }
    }, 120);
  });

  windowRef.on("minimize", () => {
    if (tray && mainWindow === windowRef) hideMainWindow();
  });

  windowRef.on("closed", () => {
    if (mainWindow === windowRef) {
      mainWindow = null;
    }
  });
}

function waitForRendererReady(windowRef = mainWindow) {
  if (!windowRef || windowRef.isDestroyed()) return Promise.resolve();
  const cachedState = rendererReadyStates.get(windowRef);
  if (cachedState?.ready) return Promise.resolve();
  if (cachedState?.promise) return cachedState.promise;
  if (!windowRef.webContents.isLoadingMainFrame()) return Promise.resolve();
  return new Promise((resolve) => {
    windowRef.webContents.once("did-finish-load", resolve);
  });
}

function prepareWindowForShortcutTarget() {
  const placement = getCursorWindowPlacement();
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(placement.bounds);
    return waitForRendererReady().then(() => ({ placement }));
  }

  const currentDisplay = getWindowDisplay(mainWindow);
  const windowWasVisible = mainWindow.isVisible();
  const targetDisplay = placement.display;
  const switchingDisplays =
    !windowWasVisible &&
    currentDisplay &&
    targetDisplay &&
    String(currentDisplay.id) !== String(targetDisplay.id);

  if (switchingDisplays) {
    const previousWindow = mainWindow;
    mainWindow = null;
    try { previousWindow.destroy(); } catch {}
    createWindow(placement.bounds);
    return waitForRendererReady().then(() => ({ placement }));
  }

  placeWindow(placement);
  if (rendererReadyStates.get(mainWindow)?.ready) {
    return { placement };
  }
  return waitForRendererReady().then(() => ({ placement }));
}

async function resolveInitialInput(action = null) {
  const forceSelected = Boolean(action);
  const source = forceSelected ? "selected" : settings.defaultInputSource;

  if (source === "clipboard") {
    const text = (await clipboardHelpers.readClipboardText()).trim();
    return { source: "clipboard", text, captured: Boolean(text), reason: "clipboard" };
  }

  const shortcutAccelerator = shortcutAcceleratorForAction(settings, action);
  const selected = await winHelpers.captureSelectedTextFromForeground(shortcutAccelerator);
  if (selected.targetHwnd) {
    lastExternalWindowHandle = selected.targetHwnd;
  }
  return {
    source: "selected",
    text: selected.text,
    captured: selected.ok,
    reason: selected.reason,
  };
}

async function showStartupWindow(reason = "startup") {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  await waitForRendererReady();
  placeWindow();

  mainWindow.webContents.send("assistant-opened", {
    reason,
    action: null,
    settings,
  });

  showMainWindow();
}

async function showAssistant(action = null) {
  const requestId = ++assistantOpenRequestId;
  cancelAssistantFrameWaiters();

  const forceSelected = Boolean(action);
  const source = forceSelected ? "selected" : settings.defaultInputSource;

  const preparationResult = prepareWindowForShortcutTarget();
  if (preparationResult && typeof preparationResult.then === "function") {
    await preparationResult;
  }

  if (requestId !== assistantOpenRequestId || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  if (mainWindow.isMinimized()) mainWindow.restore();
  try { mainWindow.webContents.setBackgroundThrottling(false); } catch {}
  try { mainWindow.setOpacity(0); } catch {}

  const frameReady = waitForAssistantFrameReady(requestId, 900);
  mainWindow.webContents.send("assistant-opened", {
    source,
    text: "",
    captured: false,
    reason: source === "selected" ? "capturing" : "loading",
    phase: "capture",
    action,
    requestId,
    settings,
  });
  mainWindow.showInactive();

  const didPaintExpectedFrame = await frameReady;
  if (requestId !== assistantOpenRequestId || !mainWindow || mainWindow.isDestroyed()) {
    try { mainWindow?.webContents?.setBackgroundThrottling(true); } catch {}
    return;
  }

  if (!didPaintExpectedFrame) await delay(60);
  if (requestId !== assistantOpenRequestId || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  try { mainWindow.setOpacity(1); } catch {}
  try { mainWindow.webContents.setBackgroundThrottling(true); } catch {}

  let input = {
    source,
    text: "",
    captured: false,
    reason: source === "clipboard" ? "clipboard" : "no-selection",
  };
  try {
    input = await resolveInitialInput(action);
  } catch {
    console.error("Could not resolve initial input.");
  }

  if (requestId !== assistantOpenRequestId || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  showMainWindow();

  mainWindow.webContents.send("assistant-opened", {
    ...input,
    action,
    phase: "ready",
    requestId,
    settings,
  });
}

function registerCurrentShortcuts(candidateSettings) {
  floatingGrammar.releaseTab();
  globalShortcut.unregisterAll();

  const shortcuts = candidateSettings.shortcuts;
  const entries = [
    ["Open Assistant", shortcuts.openAssistant, () => showAssistant(null)],
    ["Quick Express", shortcuts.quickExpress, () => showAssistant("express")],
    ["Quick Understand", shortcuts.quickUnderstand, () => showAssistant("understand")],
    ["Client Reply", shortcuts.quickClientReply, () => showAssistant("client_reply")],
    ["Quick Grammar", shortcuts.quickGrammar, () => showAssistant("grammar")],
  ];
  if (candidateSettings.floatingEnabled === true && process.platform === "win32") {
    entries.push(["Floating Grammar", shortcuts.floatingGrammar, floatingGrammar.toggle]);
  }

  const values = entries.map(([, value]) => value);
  if (values.some((value) => !value)) {
    return { ok: false, error: "Each enabled shortcut needs a key combination." };
  }
  if (new Set(values).size !== values.length) {
    return { ok: false, error: "Global shortcuts must use different key combinations." };
  }

  for (const [label, accelerator, callback] of entries) {
    const registered = globalShortcut.register(accelerator, callback);
    if (!registered) {
      globalShortcut.unregisterAll();
      return {
        ok: false,
        error: `Could not register ${label}: ${accelerator}. Another application may already be using it.`,
      };
    }
  }

  return { ok: true };
}

const dictionary = createLocalChecker();
const languageTool = createLanguageTool({
  root: app.isPackaged ? path.join(app.getPath("userData"), "local-grammar") : undefined,
  onStatus() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("activity-changed");
    }
  },
});

function checkGrammarLocal(text, { live = false } = {}) {
  const runner = localFirst({
    analyze: dictionary.analyze,
    learnedEdit: (t) => settings.learnPatterns !== false && usage.suggest(t),
    secondPass: languageTool.check,
    localOnly: () => false,
    customWords: () => personalDictionary?.words() || [],
    remote: (t, reasons) => callWritingApi({ mode: "grammar", text: t, live }, reasons),
    countLocal: () => usage.local(),
  });
  return runner(text);
}

const floatingGrammar = createFloatingGrammar({
  BrowserWindow,
  screen,
  ipcMain,
  globalShortcut,
  initialBounds: () => settings?.floatingPosition,
  onMove: (pos) => {
    if (!settings) return;
    settings = sanitizeSettingsPatch(settings, { floatingPosition: pos });
    saveSettingsFile(app.getPath("userData"), settings);
  },
  addWord: (word) => personalDictionary?.add(word),
  hasWord: (word) => personalDictionary?.has(word),
  onAccept: (before, after, ai) =>
    usage.accept(before, after, settings.saveCorrections, ai && settings.learnPatterns !== false),
  preferences: () => ({
    localOnly: settings?.grammarMode === "local-only",
    grammarMode: settings?.grammarMode || "local-first",
    slow: settings?.slow,
    finished: settings?.finished,
    tab: settings?.tabByDefault,
    follow: settings?.followByDefault,
  }),
  onStatus: (state) => {
    if (state.status === "closed") languageTool.stop();
    else if (languageTool.status() === "idle") languageTool.start();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("floating-status", state);
    }
  },
  copy: clipboardHelpers.writeClipboardText,
  check: (() => {
    const checkGrammar = localFirst({
      analyze: dictionary.analyze,
      learnedEdit: (text) => settings.learnPatterns !== false && usage.suggest(text),
      secondPass: languageTool.check,
      localOnly: () => settings.grammarMode === "local-only",
      aiOnly: () => settings.grammarMode === "ai-only",
      customWords: () => personalDictionary?.words() || [],
      remote: (text, reasons) => callWritingApi({ mode: "grammar", text, live: true }, reasons),
      countLocal: () => usage.local(),
    });
    return (text, isCurrent, mode = "grammar", tone) => {
      if (mode === "client_reply") {
        if (settings.grammarMode === "local-only" || !isCurrent()) return Promise.resolve({ ok: false });
        return callWritingApi({ mode, text, tone }, ["floatingReply"]);
      }
      if (mode === "express") {
        if (settings.grammarMode === "local-only") return Promise.resolve({ ok: false });
        return callWritingApi({ mode: "express", text, live: true }, ["floatingExpress"]);
      }
      if (mode === "understand") {
        if (settings.grammarMode === "local-only") return Promise.resolve({ ok: false });
        return callWritingApi({ mode: "understand", text, live: false }, ["floatingUnderstand"]);
      }
      return checkGrammar(text, isCurrent);
    };
  })(),
});

const pasteSelectionAndKeepOpen = createPasteSession({
  getWindow: () => mainWindow,
  getOpenRequestId: () => assistantOpenRequestId,
  paste: winHelpers.replaceSelection,
  delay,
});

if (gotSingleInstanceLock) {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    placeWindow();
    showMainWindow();
  });

  app.whenReady().then(async () => {
    hardenSession(session);
    if (process.platform === "win32") {
      app.setAppUserModelId("com.clarityaiassistant.desktop");
    }
    const userDataDir = app.getPath("userData");
    settings = loadSettings(userDataDir);
    modelConnection = createModelConnectionStore(userDataDir, safeStorage);

    const notifyActivity = () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("activity-changed");
      }
    };
    usage = createUsage(userDataDir, safeStorage, notifyActivity);
    personalDictionary = createDictionary(userDataDir, notifyActivity);

    ipcMain.handle("activity", (event) => {
      if (!isFromMainWindow(event)) return null;
      return { ...usage.snapshot(), languageTool: languageTool.status() };
    });
    ipcMain.handle("dictionary", (event, payload) => {
      if (!isFromMainWindow(event)) return [];
      const action = payload?.action;
      if (action === "add") personalDictionary.add(payload.word);
      else if (action === "remove") personalDictionary.remove(payload.word);
      else if (action === "clear") personalDictionary.clear();
      return personalDictionary.list();
    });
    ipcMain.handle("restart-grammar-engine", (event) => {
      if (!isFromMainWindow(event)) return languageTool.status();
      return languageTool.restart();
    });
    ipcMain.handle("install-grammar-engine", async (event) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      if (process.platform !== "win32") {
        return { ok: false, error: "Local grammar install is only supported on Windows." };
      }
      if (installingGrammar) {
        return { ok: false, error: "Installation is already in progress." };
      }
      const root = app.isPackaged
        ? path.join(userDataDir, "local-grammar")
        : path.join(__dirname, "..", ".artifacts", "local-grammar");
      const script = path.join(__dirname, "..", "scripts", "setup-grammar.ps1")
        .replace(/\.asar([\\/])/, ".asar.unpacked$1");
      installingGrammar = true;
      languageTool.setInstalling(true);
      const sendProgress = (text) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("grammar-install-progress", text);
        }
      };
      let errorMessage = "";
      try {
        await new Promise((resolve, reject) => {
          const child = spawn(
            "powershell.exe",
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Destination", root],
            { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
          );
          createInterface({ input: child.stdout }).on("line", (line) => {
            if (line.startsWith("PROGRESS: ")) sendProgress(line.slice(10).trim());
          });
          createInterface({ input: child.stderr }).on("line", (line) => {
            if (errorMessage) return;
            const trimmed = line.trim();
            if (!trimmed || /^(?:At |[+~]|CategoryInfo|FullyQualifiedErrorId)/.test(trimmed)) return;
            errorMessage = trimmed.slice(0, 160);
          });
          child.once("error", reject);
          child.once("close", (code) => (code === 0 ? resolve() : reject(new Error("exit " + code))));
        });
        languageTool.restart();
        return { ok: true, status: languageTool.status() };
      } catch {
        languageTool.setInstalling(false);
        return { ok: false, error: errorMessage || "Could not install local grammar files." };
      } finally {
        sendProgress("");
        installingGrammar = false;
      }
    });
    ipcMain.handle("request-log", (event, clear) => {
      if (!isFromMainWindow(event)) return [];
      return usage.requestLog(clear === true);
    });
    ipcMain.handle("review", (event, clear) => {
      if (!isFromMainWindow(event)) return [];
      return usage.review(clear === true);
    });
    ipcMain.handle("forget-patterns", (event) => {
      if (!isFromMainWindow(event)) return;
      usage.forgetPatterns();
    });
    ipcMain.on("accepted", (event, before, after, isAI = false) => {
      if (!isFromMainWindow(event)) return;
      usage.accept(
        before,
        after,
        settings.saveCorrections,
        isAI === true && settings.learnPatterns !== false,
      );
    });

    winHelpers.startCaptureHelper().then((ready) => {
      if (ready) console.log("Persistent selected-text capture helper is ready.");
    }).catch((error) => {
      console.warn("Could not warm persistent capture helper:", error);
    });

    winHelpers.startPasteHelper().then((ready) => {
      if (ready) console.log("Persistent Replace Selection helper is ready.");
    }).catch((error) => {
      console.warn("Could not warm persistent Replace Selection helper:", error);
    });

    createWindow();
    if (process.platform === "win32") createTray();

    let registration = registerCurrentShortcuts(settings);
    if (!registration.ok && settings.floatingEnabled) {
      console.warn(registration.error);
      settings.floatingEnabled = false;
      registration = registerCurrentShortcuts(settings);
    }
    if (!registration.ok) {
      console.warn(registration.error);
      settings = structuredClone(DEFAULT_SETTINGS);
      registration = registerCurrentShortcuts(settings);
    }

    ipcMain.on("assistant-frame-ready", (event, requestId) => {
      if (!isFromMainWindow(event)) return;
      signalAssistantFrameReady(requestId);
    });

    ipcMain.handle("refresh-input", async (event, source) => {
      if (!isFromMainWindow(event)) return { ok: false, text: "", reason: "unauthorized" };
      if (source === "clipboard") {
        const text = (await clipboardHelpers.readClipboardText()).trim();
        return { ok: Boolean(text), text, reason: "clipboard" };
      }
      return winHelpers.refreshSelectedText();
    });

    ipcMain.handle("copy-result", async (event, value) => {
      if (!isFromMainWindow(event)) return false;
      if (typeof value !== "string") return false;
      return clipboardHelpers.writeClipboardText(value);
    });

    ipcMain.handle("replace-selection", async (event, value) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      return pasteSelectionAndKeepOpen(value);
    });

    ipcMain.handle("hide-window", (event) => {
      if (!isFromMainWindow(event)) return false;
      hideMainWindow();
      return true;
    });

    ipcMain.handle("minimize-window", (event) => {
      if (!isFromMainWindow(event)) return false;
      if (tray) hideMainWindow();
      else mainWindow.minimize();
      return true;
    });

    ipcMain.handle("improve-text", async (event, payload) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      if (payload?.mode === "grammar" && !payload?.context && payload?.forceAI !== true) {
        const raw = typeof payload.text === "string" ? payload.text : "";
        const text = raw.trim();
        if (!text) return callWritingApi(payload);
        if (languageTool.status() === "idle") languageTool.start();
        if (payload.live === true || !text.includes("\n")) {
          return checkGrammarLocal(text, { live: payload.live === true });
        }
        const lines = raw.split(/\r?\n/);
        let allLocal = true;
        let anyPartial = false;
        const output = [];
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            output.push(line);
            continue;
          }
          const res = await checkGrammarLocal(trimmed, { live: false });
          if (!res?.ok || typeof res?.result?.text !== "string") return res;
          if (!res.local) allLocal = false;
          if (res.partial) anyPartial = true;
          const lead = line.slice(0, line.length - line.trimStart().length);
          const trail = line.slice(line.trimEnd().length);
          output.push(lead + res.result.text.trim() + trail);
        }
        return { ok: true, local: allLocal, partial: anyPartial, result: { text: output.join("\n") } };
      }
      return callWritingApi(payload);
    });

    ipcMain.handle("get-settings", (event) => {
      if (!isFromMainWindow(event)) return null;
      return settings;
    });

    ipcMain.handle("get-model-connection", (event) => {
      if (!isFromMainWindow(event)) return null;
      return modelConnection.status();
    });

    ipcMain.handle("save-model-connection", (event, candidate) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      return modelConnection.save(candidate);
    });

    ipcMain.handle("clear-model-connection", (event) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      return modelConnection.clear();
    });

    ipcMain.handle("floating-status", (event) => {
      if (!isFromMainWindow(event)) return { status: "closed" };
      return floatingGrammar.snapshot();
    });

    ipcMain.handle("floating-control", (event, action) => {
      if (!isFromMainWindow(event) || process.platform !== "win32" || !settings.floatingEnabled) {
        return floatingGrammar.snapshot();
      }
      return floatingGrammar.control(action);
    });

    ipcMain.handle("get-app-info", (event) => {
      if (!isFromMainWindow(event)) return null;
      return {
        name: app.getName(),
        version: app.getVersion(),
        developer: "Mickofy",
      };
    });

    ipcMain.handle("save-settings", (event, candidate) => {
      if (!isFromMainWindow(event)) return { ok: false, error: "Unauthorized." };
      const nextSettings = sanitizeSettingsPatch(settings, candidate);

      if (!["selected", "clipboard"].includes(nextSettings.defaultInputSource)) {
        return { ok: false, error: "Invalid default input source." };
      }
      if (!["simple_english", "taglish"].includes(nextSettings.understandExplanation)) {
        return { ok: false, error: "Invalid explanation language." };
      }

      const previous = settings;
      const registrationResult = registerCurrentShortcuts(nextSettings);
      if (!registrationResult.ok) {
        registerCurrentShortcuts(previous);
        return registrationResult;
      }

      settings = nextSettings;
      if (!settings.floatingEnabled) floatingGrammar.stop();
      else if (!previous.floatingEnabled && process.platform === "win32") floatingGrammar.show();
      else floatingGrammar.refreshPreferences(previous.grammarMode !== nextSettings.grammarMode);
      saveSettingsFile(userDataDir, settings);

      return { ok: true, settings };
    });

    await showStartupWindow();
    if (settings.floatingEnabled && process.platform === "win32") floatingGrammar.show();
  });

  app.on("activate", () => {
    showStartupWindow().catch((error) => {
      console.error("Could not show Clarity:", error);
    });
  });
} else {
  app.quit();
}

app.on("will-quit", () => {
  tray?.destroy();
  tray = null;
  floatingGrammar.stop();
  dictionary.stop();
  languageTool.stop();
  winHelpers.stopPasteHelper();
  winHelpers.stopCaptureHelper();
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  // Keep the process alive so global shortcuts continue to work.
});
