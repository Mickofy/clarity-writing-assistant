const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { createLiveGrammar } = require("./live-grammar");
const { hardenWindow, isMainFrame } = require("./main/window-security");
const { formatUnderstandPlainText } = require("./renderer/understand-format");

function openField() {
  const script = path.join(__dirname, "field-session.ps1")
    .replace(/\.asar([\\/])/, ".asar.unpacked$1");
  return spawn("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-WindowStyle", "Hidden", "-File", script, "-OwnerPid", String(process.pid),
  ], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
}

const WIDTH = 360;
const EXPANDED_WIDTH = 396;
const BAR = 42;
const TAB_EXPIRY = 1000;
const REVIEW_POLL = 200;

function correctedValue({ value, offset, text, replacement }) {
  return value.slice(0, offset) + replacement + value.slice(offset + text.length);
}

function isPartialApply(original, next, value) {
  if (value === next) return false;
  const prefix = original.value.slice(0, original.offset);
  const suffix = original.value.slice(original.offset + original.text.length);
  return value.length >= prefix.length + suffix.length &&
    value.startsWith(prefix) && value.endsWith(suffix) &&
    original.replacement.startsWith(value.slice(prefix.length, value.length - suffix.length));
}

function countWord(text, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![A-Za-z0-9'’-])${escaped}(?![A-Za-z0-9'’-])`, "g");
  return (text.match(re) || []).length;
}

function createFloatingGrammar({ BrowserWindow, screen, ipcMain, globalShortcut, check, copy, connect = openField,
  onAccept = () => {}, preferences = () => ({}), onStatus = () => {},
  initialBounds = () => null, onMove = () => {}, addWord = () => false, hasWord = () => false }) {
  let session;
  const snapshot = () => session?.summary() ?? { status: "closed" };
  let lastStatus;
  function publish() {
    const summary = snapshot();
    const key = JSON.stringify(summary);
    if (lastStatus === key) return;
    lastStatus = key;
    onStatus(summary);
  }
  ipcMain.on("field-action", (event, action, revision, tabEnabled, follow) => {
    if (session && isMainFrame(event, session.panel)) session.act(action, revision, tabEnabled, follow);
  });
  ipcMain.on("field-edit", (event, text, caret) => {
    if (session && isMainFrame(event, session.panel)) session.edit(text, caret);
  });

  ipcMain.on("field-reply", (event, action, value) => {
    if (session && isMainFrame(event, session.panel)) session.handleReply(action, value);
  });

  function show() {
    if (session) return session;
    const saved = initialBounds?.();
    let x, y;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const work = screen.getDisplayNearestPoint({ x: saved.x, y: saved.y }).workArea;
      x = Math.max(work.x, Math.min(saved.x, work.x + work.width - WIDTH));
      y = Math.max(work.y, Math.min(saved.y, work.y + work.height - BAR));
    } else {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      x = area.x + area.width - WIDTH - 20;
      y = area.y + 24;
    }
    const panel = hardenWindow(new BrowserWindow({
      x, y,
      width: WIDTH, height: BAR, show: false, frame: false, focusable: false,
      transparent: true, hasShadow: false, thickFrame: false, roundedCorners: false,
      resizable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: "#00000000",
      webPreferences: {
        preload: path.join(__dirname, "field-preload.js"),
        sandbox: true, contextIsolation: true, nodeIntegration: false,
      },
    }));
    let loaded = false;
    let field = null;
    let draft = null;
    let draftEnabled = false;
    let draftStarted = false;
    let optionsOpen = false;
    let rewriteMode = "grammar";
    let lastFieldMode = "grammar";
    let requestToken = 0;
    let moveTimer;
    let anchorX = null;
    let resizing = false;
    let state = { status: "ready" };
    let revision = 0;
    let copying = false;
    let resetting = false;
    let tab = null;
    let tabConflict = -1;
    let tabRetry;
    function manualMode() {
      return rewriteMode === "understand" || rewriteMode === "client_reply";
    }

    function summary() {
      // Only connection metadata is shared with the dashboard.
      const manual = !!draft && manualMode();
      return {
        status: state.status, draft: !!draft, linked: !!field?.approved,
        app: draft ? "" : field?.app || "",
        paused: manual ? false : !!(draft || field)?.paused,
        canPause: manual ? false : draft ? draftStarted : !!field?.approved && !field.switching,
      };
    }
    const current = { panel, act, edit, handleReply, stop, shortcut, releaseTab, summary, display, refreshGrammarMode };
    session = current;

    function canAccept() {
      // Keep the surrounding line breaks in the editor. Only the reviewed
      // span and its replacement must be plain, single-line text.
      const unsafe = /[\x00-\x1f\x7f-\x9f\u2028\u2029\uFFFC]/;
      return !draft && field?.approved && !field.paused && !field.pending &&
        field.writable === true && state.status === "suggestion" &&
        !state.unverified && !state.copyOnly && state.value === field.last &&
        !unsafe.test(state.text) && !unsafe.test(state.replacement) && !state.value.includes("\uFFFC");
    }

    function canUndo() {
      return !draft && field?.approved && !field.paused && !field.pending &&
        field.writable === true && state.status === "applied" &&
        !!field.undo && field.last === field.undo.next;
    }

    function dictionaryWord(currentState) {
      if (currentState.status !== "suggestion" || !Array.isArray(currentState.spellingWords)) return null;
      if (typeof currentState.text !== "string" || typeof currentState.replacement !== "string") return null;
      for (const word of currentState.spellingWords) {
        if (typeof word !== "string" || !/^[A-Za-z][A-Za-z0-9'’-]{1,48}$/.test(word)) continue;
        if (hasWord(word)) continue;
        const beforeCount = countWord(currentState.text, word);
        if (beforeCount > 0 && countWord(currentState.replacement, word) < beforeCount) return word;
      }
      return null;
    }

    function releaseTab(refresh = true) {
      clearTimeout(tabRetry);
      tabRetry = undefined;
      if (!tab) return;
      clearTimeout(tab.expiry);
      tab = null;
      globalShortcut.unregister("Tab");
      if (refresh) display();
    }

    // Windows shortcuts are global. Arm plain Tab only after a fresh read
    // confirms the connected field and displayed suggestion. A stalled
    // helper must release it without waiting for the longer read timeout.
    function refreshTab() {
      if (!globalShortcut || !field?.tabEnabled || !canAccept() || copying || !panel.isVisible()) {
        releaseTab();
        return;
      }
      if (tabRetry) return;
      if (!tab) {
        const binding = { revision };
        try {
          if (!globalShortcut.isRegistered("Tab") && globalShortcut.register("Tab", () => {
            if (tab !== binding || binding.revision !== revision) return;
            releaseTab(false);
            void act("accept", binding.revision);
          })) tab = binding;
        } catch {
          // Leave the button usable if this system rejects the accelerator.
        }
        tabConflict = tab ? -1 : revision;
        if (!tab) {
          // A different window can reserve Tab briefly. Retry only on a
          // subsequent verified field read, never from the timer itself.
          tabRetry = setTimeout(() => { tabRetry = undefined; }, 1000);
        }
        display();
      }
      if (tab) {
        clearTimeout(tab.expiry);
        tab.expiry = setTimeout(releaseTab, TAB_EXPIRY);
      }
    }

    function display() {
      if (!loaded || session !== current) return;
      if (preferences().localOnly === true && rewriteMode !== "grammar") {
        const wasReply = rewriteMode === "client_reply";
        rewriteMode = "grammar";
        lastFieldMode = "grammar";
        requestToken++;
        if (draft) draft.explanation = null;
        if (wasReply || state.status === "explained" || state.explanation) {
          state = { status: draft?.paused ? "paused" : "idle" };
        }
      }
      publish();
      const { status, text, replacement } = state;
      const showOptions = Boolean(optionsOpen && field?.approved && !draft);
      const hasExplanation = Boolean(
        draft && rewriteMode === "understand" && state.explanation &&
        (status === "explained" || status === "copied")
      );
      const baseHeight = draft ? (hasExplanation || rewriteMode === "client_reply" ? 472 : 336) :
        ["suggestion", "applying"].includes(status) ? 174 :
        ["error", "copyError"].includes(status) ? 144 :
        ["unsupported", "limit"].includes(status) ? 104 :
        canUndo() ? 98 : BAR;
      const height = baseHeight + (showOptions ? 124 : 0);
      const width = height > BAR ? EXPANDED_WIDTH : WIDTH;
      const bounds = panel.getBounds();
      if (bounds.height !== height || bounds.width !== width) {
        const work = screen.getDisplayMatching(bounds).workArea;
        let nextX = bounds.x;
        if (width > bounds.width && bounds.x + width > work.x + work.width) {
          if (anchorX == null) anchorX = bounds.x;
        } else if (width < bounds.width && anchorX != null) {
          nextX = anchorX;
          anchorX = null;
        }
        resizing = true;
        try {
          panel.setBounds({
            x: Math.max(work.x, Math.min(nextX, work.x + work.width - width)),
            y: Math.max(work.y, Math.min(bounds.y, work.y + work.height - height)),
            width, height,
          });
        } finally {
          resizing = false;
        }
      }
      panel.webContents.send("field-state", {
        defaults: preferences(),
        rewriteMode,
        status, text, replacement, revision, local: state.local, partial:state.partial, app: field?.app,
        standby: !!state.standby,
        following: !!field?.follow,
        tabEnabled: !!field?.tabEnabled,
        optionsOpen: showOptions,
        dictWord: dictionaryWord(state),
        canUndo: !!canUndo(),
        undoing: !!state.undoing,
        canAccept: !!canAccept(),
        tabActive: !!tab, tabConflict: tabConflict === revision,
        unverified: !!state.unverified, interrupted: !!state.interrupted,
        draft: !!draft, draftStarted, paused: draft ? draft.paused : !!field?.paused,
        linked: !!field?.approved, hasText: !!draft?.value.trim(), corrected: draft?.corrected,
        replyText: state.replyText,
        explanation: state.explanation || null, error: state.error || "",
      });
      if (!panel.isVisible()) panel.showInactive();
    }

    function render(next) {
      if (session !== current || resetting) return;
      releaseTab(false);
      if (field && !draft && ["clean", "suggestion"].includes(next.status)) {
        field.result = next;
      }
      state = next;
      revision++;
      display();
    }

    const grammar = createLiveGrammar((text, isCurrent) => check(text, isCurrent, rewriteMode), (next) => {
      render(next);
      if (next.status === "suggestion" && field?.tabEnabled && canAccept() && !field.busy) {
        field.send();
      }
    }, preferences);
    function reset(status) {
      resetting = true;
      grammar.reset();
      resetting = false;
      render({ status });
    }

    function refreshGrammarMode() {
      requestToken++;
      if (field) {
        field.last = undefined;
        field.result = null;
      }
      reset((draft || field)?.paused ? "paused" : "idle");
      if (draft && !draft.paused && !manualMode()) edit(draft.value, draft.caret);
      else if (!draft && field?.approved && !field.paused) field.send();
    }

    // The panel lives independently of its optional Windows connection.
    function disconnect() {
      releaseTab(false);
      optionsOpen = false;
      if (!field) return;
      const old = field;
      field = null;
      clearTimeout(old.poll);
      clearTimeout(old.timeout);
      old.child.kill();
    }

    function stop() {
      if (session !== current) return;
      session = null;
      clearTimeout(moveTimer);
      moveTimer = undefined;
      publish();
      disconnect();
      grammar.reset();
      if (!panel.isDestroyed()) panel.destroy();
    }

    function attach() {
      disconnect();
      reset("connecting");
      let child;
      try { child = connect(); } catch { return render({ status: "unsupported" }); }
      const link = { child, approved: false, paused: false, busy: true, reviewing: false };
      field = link;

      function unavailable() {
        if (field !== link) return;
        disconnect();
        if (!draft) reset("unsupported");
      }

      function writeCommand(obj) {
        if (link.child.killed || !link.child.stdin?.writable) return false;
        try {
          link.child.stdin.write(JSON.stringify(obj) + "\n");
          return true;
        } catch {
          unavailable();
          return false;
        }
      }

      function send(command) {
        clearTimeout(link.poll);
        if (field !== link || draft || link.paused || link.busy) return;
        link.busy = true;
        link.timeout = setTimeout(unavailable, 3000);
        const request = command || { action: link.approved ? "read" : "probe" };
        if (link.approved && link.follow && request.action !== "switch") request.follow = true;
        link.reviewing = !command && link.pending?.phase === "checking";
        if (link.reviewing) request.review = true;
        writeCommand(request);
      }
      link.send = send;
      link.suspend = () => {
        clearTimeout(link.poll);
        // The helper consumes this without replying, including while idle.
        if (link.follow) writeCommand({ action: "suspend" });
      };

      // Accessibility providers can lag behind typing. Continue polling
      // through a quiet period before one write, then verify by reading.
      function review(value, message, wasReviewing) {
        const pending = link.pending;
        const { original, next, phase, isUndo } = pending;
        if (phase === "verify" && value === next) {
          link.pending = null;
          link.last = value;
          if (isUndo) {
            link.undo = null;
            link.result = { status: "idle" };
            reset("undone");
          } else {
            link.undo = { original, next };
            link.result = { status: "applied" };
            onAccept(original.text, original.replacement, original.local === false && rewriteMode === "grammar");
            reset("applied");
          }
        } else if (phase === "checking" && !wasReviewing) {
          if (value !== original.value) {
            link.pending = null;
            return false; // A new edit wins. Check the latest text normally.
          }
          if (!message.writable) {
            link.pending = null;
            if (isUndo) reset("idle");
            else render({ ...original, interrupted: true });
            link.poll = setTimeout(send, 300);
            return true;
          }
          // Wait for the first genuine review read without burning a poll.
          link.poll = setTimeout(send, REVIEW_POLL);
          return true;
        } else if (value !== original.value) {
          if (!(phase === "verify" && isPartialApply(original, next, value))) {
            link.pending = null;
            return false; // A new edit wins. Check the latest text normally.
          }
          if (!message.writable || ++pending.polls >= 8) {
            link.pending = null;
            if (isUndo) reset("idle");
            else render({ ...original, unverified: true, interrupted: true });
          }
        } else if (!message.writable || ++pending.polls >= 8) {
          link.pending = null;
          if (isUndo) reset("idle");
          else render({ ...original, unverified: phase === "verify", interrupted: true });
        } else if (phase === "checking" && pending.polls >= 3 && message.quiet) {
          pending.phase = "sent";
          send({
            action: "accept",
            expected: Buffer.from(original.value).toString("base64"),
            offset: original.offset, length: original.text.length,
            replacement: Buffer.from(original.replacement).toString("base64"),
          });
          return true;
        }
        link.poll = setTimeout(send, REVIEW_POLL);
        return true;
      }

      function receive(message) {
        clearTimeout(link.timeout);
        link.busy = false;
        const wasReviewing = link.reviewing;
        link.reviewing = false;
        if (draft || link.paused) {
          if (message.status === "followed") {
            link.app = Buffer.from(message.app, "base64").toString();
          }
          return;
        }
        if (link.switchRequest) {
          const request = link.switchRequest;
          link.switchRequest = null;
          return send(request);
        }
        if (message.status === "followed") {
          if (!link.approved || !link.follow || link.switching) return unavailable();
          // Even identical drafts belong to different chats. Drop the old
          // suggestion, Tab binding, pending acceptance and outstanding AI result.
          link.standby = false;
          link.undo = null;
          link.pending = null;
          link.result = null;
          link.last = undefined;
          link.writable = false;
          link.app = Buffer.from(message.app, "base64").toString();
          reset("idle");
          return send();
        }
        if (link.pending?.phase === "sent" && ["verify", "blocked"].includes(message.status)) {
          if (message.status === "verify") {
            link.pending.phase = "verify";
            link.pending.polls = 0;
          } else {
            const { original, isUndo } = link.pending;
            link.pending = null;
            if (isUndo) reset("idle");
            else render({ ...original, interrupted: true, copyOnly: message.copyOnly === true });
          }
        } else if (["verify", "blocked"].includes(message.status)) {
          // A pause can cancel the pending review before its response arrives.
          link.last = undefined;
        } else if (message.status === "standby") {
          link.standby = true;
          link.app = "";
          if (!link.approved) {
            const prefs = preferences();
            link.tabEnabled = prefs.tab !== false;
            link.follow = prefs.follow !== false;
            link.approved = true;
            optionsOpen = false;
            reset("waiting");
            return send();
          }
        } else if (message.status === "ready") {
          link.standby = false;
          if (link.switching) {
            link.switching = false;
            link.undo = null;
            link.app = Buffer.from(message.app, "base64").toString();
            reset("idle");
            return send();
          }
          if (!link.app) link.app = Buffer.from(message.app, "base64").toString();
          if (!link.approved) {
            const prefs = preferences();
            link.tabEnabled = prefs.tab !== false;
            link.follow = prefs.follow !== false;
            link.approved = true;
            optionsOpen = false;
            reset("idle");
            return send();
          }
        } else if (message.status === "waiting" || message.status === "limit") {
          link.switching = false;
          link.pending = null;
          if (state.status !== message.status) reset(message.status);
        } else if (message.status === "value" && link.approved) {
          const value = Buffer.from(message.data, "base64").toString();
          link.writable = message.writable === true;
          if (link.pending && review(value, message, wasReviewing)) return;
          const returning = ["waiting", "limit"].includes(state.status);
          if (value !== link.last || returning) {
            if (value !== link.last) link.undo = null;
            let caret = value.length;
            let previous = returning ? 0 : link.last?.length || 0;
            while (caret && previous && value[caret - 1] === link.last[previous - 1]) {
              caret--;
              previous--;
            }
            const unchanged = value === link.last;
            link.last = value;
            if (unchanged && link.result) render(link.result);
            else {
              link.result = null;
              grammar.edit(value, caret, 2000);
            }
          }
        } else {
          return unavailable();
        }
        if (link.busy) return;
        refreshTab();
        link.poll = setTimeout(send, message.status === "waiting" && !link.follow ? 650 : link.pending ? REVIEW_POLL : tab ? 100 : 300);
      }

      link.timeout = setTimeout(unavailable, 12000);
      child.once("error", unavailable);
      child.once("close", unavailable);
      child.stdin.on("error", unavailable);
      if (child.stderr) {
        child.stderr.on("error", () => {});
        child.stderr.resume();
      }
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (field !== link) return;
        try { receive(JSON.parse(line)); } catch { unavailable(); }
      });
    }

    function edit(text, caret) {
      if (!draft || typeof text !== "string" || text.length > 2000) return;
      draft.corrected = null;
      draft.explanation = null;
      draft.value = text;
      draft.caret = Number.isInteger(caret) ? Math.max(0, Math.min(text.length, caret)) : text.length;
      if (manualMode()) {
        requestToken++;
        reset("idle");
      } else if (draft.paused) {
        reset("paused");
      } else {
        grammar.edit(text, draft.caret, 2000);
      }
    }

    async function handleReply(action, value) {
      if (!draft || rewriteMode !== "client_reply" || preferences().localOnly ||
          copying || state.status === "checking") return;
      if (action === "copy") {
        if (typeof value !== "string" || !value.trim() || value.length > 12000) return;
        const id = revision;
        copying = true;
        let ok = false;
        try { ok = await copy(value.trim()); } catch { /* Keep the reply for retry. */ }
        copying = false;
        if (id === revision && rewriteMode === "client_reply") render({ status: ok ? "copied" : "copyError" });
        return;
      }
      const text = draft.value.trim();
      if (action !== "create" || !text || !["auto", "casual", "professional", "friendly"].includes(value)) return;
      const token = ++requestToken;
      const isCurrent = () => session === current && !!draft && rewriteMode === "client_reply" &&
        token === requestToken && !preferences().localOnly;
      render({ status: "checking" });
      let response;
      try { response = await check(text, isCurrent, "client_reply", value); }
      catch { response = { ok: false }; }
      if (!isCurrent()) return;
      const replyText = response?.ok && typeof response.result?.text === "string" ? response.result.text.trim() : "";
      render(replyText ? { status: "replied", replyText } : { status: "error" });
    }

    async function runExplain() {
      if (!draft || rewriteMode !== "understand" || preferences().localOnly === true || copying) return;
      const text = draft.value.trim();
      if (!text) return;
      resetting = true;
      grammar.reset();
      resetting = false;
      const token = ++requestToken;
      draft.explanation = null;
      render({ status: "checking" });
      let response;
      try {
        response = await check(
          text,
          () => session === current && !!draft && rewriteMode === "understand" && token === requestToken,
          "understand",
        );
      } catch {
        response = { ok: false };
      }
      if (session !== current || !draft || rewriteMode !== "understand" || token !== requestToken) return;
      const result = response?.result;
      if (!response?.ok || !result || typeof result.simpleMeaning !== "string" || !result.simpleMeaning.trim()) {
        render({
          status: "error",
          error: typeof response?.error === "string" ? response.error : "",
        });
        return;
      }
      draft.explanation = result;
      render({ status: "explained", explanation: result });
    }

    function pauseOrResume() {
      if (draft && manualMode()) return;
      if (field?.switching) {
        disconnect();
        reset("ready");
        return;
      }
      if (draft) {
        draft.paused = !draft.paused;
        draftEnabled = !draft.paused;
        draftStarted = true;
        edit(draft.value, draft.caret);
      } else if (field?.approved) {
        field.paused = !field.paused;
        field.pending = null;
        field.undo = null;
        if (field.paused) field.suspend();
        field.last = undefined;
        field.result = null;
        reset(field.paused ? "paused" : "idle");
        if (!field.paused) field.send();
      }
    }

    function shortcut() {
      if (draft || field?.approved) {
        pauseOrResume();
      } else if (state.status !== "connecting") {
        attach();
      }
    }

    async function act(action, id, tabEnabled, follow) {
      if (action === "close") return stop();
      if (action === "write" && !draft) {
        optionsOpen = false;
        if (field && (!field.approved || field.switching)) disconnect();
        if (field) {
          field.suspend();
          field.pending = null;
          field.undo = null;
          field.result = null;
          field.last = undefined;
        }
        draft = { value: "", caret: 0, paused: !draftEnabled };
        panel.setFocusable(true);
        panel.focus();
        reset(draft.paused ? "paused" : "idle");
        return;
      }
      if (action === "back" && draft) {
        requestToken++;
        draft.explanation = null;
        draft = null;
        if (manualMode()) {
          rewriteMode = preferences().localOnly === true ? "grammar" : lastFieldMode;
        }
        panel.setFocusable(false);
        reset(!field ? "ready" : field.paused ? "paused" : "idle");
        field?.send();
        return;
      }
      if (action === "toggle-options" && field?.approved && !draft) {
        optionsOpen = !optionsOpen;
        display();
        return;
      }
      if (action === "toggle-mode" || action === "mode-grammar" || action === "mode-express" || action === "mode-understand" || action === "mode-reply") {
        if (preferences().localOnly === true) return;
        if ((action === "mode-understand" || action === "mode-reply") && !draft) return;
        const nextMode = action === "mode-grammar" ? "grammar"
          : action === "mode-express" ? "express"
          : action === "mode-understand" ? "understand"
          : action === "mode-reply" ? "client_reply"
          : rewriteMode === "express" ? "grammar" : "express";
        if (nextMode === rewriteMode) return;
        requestToken++;
        rewriteMode = nextMode;
        if (nextMode === "grammar" || nextMode === "express") lastFieldMode = nextMode;
        if (draft) {
          draft.explanation = null;
          if (manualMode()) {
            reset("idle");
          } else {
            edit(draft.value, draft.caret);
          }
        } else if (field?.approved) {
          field.pending = null;
          field.last = undefined;
          field.result = null;
          reset(field.paused ? "paused" : "idle");
          if (!field.paused) field.send();
        } else {
          display();
        }
        return;
      }
      if (action === "set-options" && field?.approved && !draft) {
        const nextTab = tabEnabled === true;
        const nextFollow = follow === true;
        field.tabEnabled = nextTab;
        if (field.follow && !nextFollow) field.suspend();
        field.follow = nextFollow;
        if (!nextTab) releaseTab(false);
        else if (canAccept() && !field.busy && !tab) field.send();
        display();
        return;
      }
      if (action === "pause" && !(draft || field)?.paused) return pauseOrResume();
      if (action === "resume" && (draft || field)?.paused) return pauseOrResume();
      if (id !== revision || copying || (draft && rewriteMode === "client_reply")) return;
      if (action === "link" && !draft) {
        if (!field?.approved || !["waiting", "limit"].includes(state.status)) return attach();
        // Manual fallback for unlabeled fields and when automatic switching is off.
        const request = { action: "switch", expires: Date.now() + 450 };
        field.undo = null;
        field.last = undefined;
        field.result = null;
        field.switching = true;
        reset("connecting");
        if (field.busy) field.switchRequest = request;
        else field.send(request);
        return;
      }
      if (action === "add-word" && state.status === "suggestion") {
        const word = dictionaryWord(state);
        if (!word) return;
        addWord(word);
        if (draft) return edit(draft.value, draft.caret);
        if (field?.approved) {
          field.last = undefined;
          field.result = null;
          reset("idle");
          field.send();
        }
        return;
      }
      if (action === "ignore" && state.status === "suggestion") {
        if (!draft) field.result = { status: "idle" };
        return reset("idle");
      }
      if (action === "undo" && canUndo()) {
        const { original, next } = field.undo;
        const reverse = {
          value: next, offset: original.offset,
          text: original.replacement, replacement: original.text, local: original.local,
        };
        field.undo = null;
        field.pending = { original: reverse, next: original.value, phase: "checking", polls: 0, isUndo: true };
        render({ ...reverse, status: "applying", undoing: true });
        if (!field.busy) {
          clearTimeout(field.poll);
          field.poll = setTimeout(field.send, REVIEW_POLL);
        }
        return;
      }
      if (action === "accept" && canAccept()) {
        field.pending = { original: state, next: correctedValue(state), phase: "checking", polls: 0 };
        render({ ...state, status: "applying" });
        if (!field.busy) {
          clearTimeout(field.poll);
          field.poll = setTimeout(field.send, REVIEW_POLL);
        }
        return;
      }
      if (action === "explain" && draft && rewriteMode === "understand") {
        return runExplain();
      }
      if (action === "retry" && state.status === "copyError") {
        render(state.previous);
        return act("copy", revision);
      }
      if (action === "retry" && draft && rewriteMode === "understand") {
        return runExplain();
      }
      if (action === "retry" && draft) return edit(draft.value, draft.caret);
      if (action === "retry" && field?.approved) {
        field.last = undefined;
        reset("idle");
        field.send();
        return;
      }
      if (action !== "copy") return;
      if (draft && rewriteMode === "understand") {
        if (!draft.explanation) return;
        const output = formatUnderstandPlainText(draft.explanation);
        if (!output.trim()) return;
        copying = true;
        releaseTab();
        let ok = false;
        try { ok = await copy(output); } catch { /* keep explanation for retry */ }
        copying = false;
        if (session !== current || id !== revision) return;
        if (!ok) return render({ previous: state, status: "copyError" });
        render({ status: "copied", explanation: draft.explanation });
        return;
      }
      let output = draft?.corrected || draft?.value;
      if (state.status === "suggestion") {
        output = draft ? correctedValue(state) : state.replacement;
      }
      if (!output?.trim()) return;
      copying = true;
      releaseTab();
      let ok = false;
      try { ok = await copy(output); } catch { /* keep the suggestion for retry */ }
      copying = false;
      if (session !== current || id !== revision) return;
      if (!ok) return render({ previous: state, status: "copyError" });
      if (state.status === "suggestion" && !state.unverified) {
        onAccept(state.text, state.replacement, state.local === false && rewriteMode === "grammar");
      }
      if (draft && state.status === "suggestion") draft.corrected = output;
      if (!draft) field.result = { status: "idle" };
      reset("copied");
    }

    panel.on("moved", () => {
      if (resizing) return;
      anchorX = null;
      clearTimeout(moveTimer);
      moveTimer = setTimeout(() => {
        if (session !== current || panel.isDestroyed()) return;
        const b = panel.getBounds();
        onMove({ x: b.x, y: b.y });
      }, 250);
    });
    panel.on("hide", () => releaseTab(false));
    panel.once("closed", stop);
    panel.loadFile(path.join(__dirname, "renderer", "field.html")).then(() => {
      loaded = true;
      display();
    }).catch(stop);
    return current;
  }

  return {
    show,
    snapshot,
    refreshPreferences(modeChanged = false) {
      if (modeChanged) session?.refreshGrammarMode();
      else session?.display();
    },
    control(action) {
      const info = snapshot();
      if (action === "show") show();
      if (!info.draft && !info.linked && ["ready", "unsupported"].includes(info.status)) {
        if (action === "close") session.stop();
        if (action === "write") session.act("write");
      }
      if (info.canPause && action === (info.paused ? "resume" : "pause")) session.shortcut();
      return snapshot();
    },
    toggle() { show().shortcut(); },
    releaseTab() { session?.releaseTab(); },
    stop() { session?.stop(); },
  };
}

module.exports = { createFloatingGrammar, openField };
