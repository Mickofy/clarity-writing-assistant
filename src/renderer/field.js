const preview = document.getElementById("preview");
const reply = document.getElementById("reply");
const replyOutput = document.getElementById("replyOutput");
const replyDraft = document.getElementById("replyDraft");
const toneOption = document.getElementById("toneOption");
const toneButtons = [...toneOption.querySelectorAll("[data-tone]")];
let tone = "auto";
let generatedFrom = "";
let retainedMessage = "";
let appliedTone = "auto";
let replyMode = false;
const label = document.getElementById("status");
const header = document.querySelector("header");
const hint = document.getElementById("hint");
const footer = document.querySelector("footer");
const optionsCard = document.getElementById("optionsCard");
const modeSeg = document.getElementById("modeSeg");
const modePickButtons = [...document.querySelectorAll("[data-mode-pick]")];
const tabOption = document.getElementById("tabOption");
const tabEnabled = document.getElementById("tabEnabled");
const modeOption = document.getElementById("modeOption");
const followOption = document.getElementById("followOption");
const followEnabled = document.getElementById("followEnabled");
const tabBadge = document.getElementById("tabBadge");
const resumeText = document.querySelector(".resume-text");
const playIcon = document.querySelector(".play-icon");
const buttons = Object.fromEntries([...document.querySelectorAll("[data-action]")]
  .map((button) => [button.dataset.action, button]));
let revision;
let composing = false;
let lastRenderedExplanation = null;
let connectedApp = "";
const labels = {
  ready: "Ready", connecting: "Connecting…",
  unsupported: "Field unavailable", waiting: "Waiting",
  paused: "Paused", idle: "Live", checking: "Checking…", clean: "Looks good",
  suggestion: "Suggested edit", error: "Check failed", copied: "Copied",
  explained: "Explained",
  applying: "Applying…", applied: "Applied", undone: "Undone",
  copyError: "Copy failed", tooLong: "Too long", limit: "Text limit",
};
const messages = {
  ready: "", idle: "Pause typing to check this paragraph.",
  checking: "Checking your wording…", clean: "No changes suggested.",
  copied: "Paste in your chat, then choose Next reply.",
  error: "Couldn’t check the text. Try again or keep typing.",
  copyError: "Couldn’t copy. Try again.",
  unsupported: "Click in a supported text box and reconnect, or use Write to draft a reply here.",
  tooLong: "Shorten this paragraph to check it.",
  limit: "This field exceeds 2,000 characters. Shorten the text or use Write.",
};

function syncDraft() {
  window.fieldAssistant.edit(reply.value, reply.selectionStart);
}

function fitConnectedApp() {
  if (!connectedApp) return;
  if (label.textContent !== connectedApp) label.textContent = connectedApp;
  if (label.scrollWidth > label.clientWidth || label.offsetHeight > header.clientHeight) {
    label.textContent = labels.idle;
  }
}

window.addEventListener("resize", fitConnectedApp);

window.fieldAssistant.onState((state) => {
  const newRevision = revision !== state.revision;
  revision = state.revision;
  const { draft, status, linked, paused, app } = state;
  const opening = draft && reply.hidden;
  if (state.optionsOpen) {
    followEnabled.checked = !!state.following;
    tabEnabled.checked = !!state.tabEnabled;
  }
  const suggestion = status === "suggestion";
  const waiting = status === "waiting" || status === "limit";
  const applying = status === "applying";
  const showOptions = !!state.optionsOpen;
  const details = draft || suggestion || applying ||
    ["unsupported", "limit", "error", "copyError"].includes(status);
  document.body.dataset.mode = draft ? "write" : "field";
  document.body.dataset.status = status;
  document.body.dataset.linked = String(!!linked && !draft);
  const localOnly = state.defaults?.localOnly;
  const showAppName = !localOnly && linked && !draft && status === "idle";
  connectedApp = showAppName ? app?.trim() || "" : "";
  const wasReply = replyMode;
  replyMode = !localOnly && draft && state.rewriteMode === "client_reply";
  const understand = !localOnly && draft && state.rewriteMode === "understand";
  const express = !localOnly && !understand && state.rewriteMode === "express";
  const hasExplanation = Boolean(
    understand && state.explanation && (status === "explained" || status === "copied")
  );
  const typeLabel = hasExplanation
    ? (CONTENT_TYPE_LABELS[state.explanation?.contentType] || "")
    : "";
  document.body.dataset.rewriteMode = replyMode ? "client_reply" : understand ? "understand" : express ? "express" : "grammar";
  reply.placeholder = understand ? "Paste or type text to understand…" : "Write your next reply…";
  reply.setAttribute("aria-label", understand ? "Text to understand" : "Reply draft");
  label.textContent = labels[status] || "Ready";
  if (replyMode) {
    reply.placeholder = "Type or paste the client’s message…";
    reply.setAttribute("aria-label", "Client message");
    label.textContent = ({
      checking: "Drafting reply…", copied: "Reply copied", copyError: "Copy failed",
      error: "Couldn’t create reply. Try again."
    })[status] || "Client Reply";
  } else if (understand) {
    if (status === "idle") label.textContent = "Understand";
    else if (status === "checking") label.textContent = "Explaining…";
    else if (status === "explained") label.textContent = typeLabel ? `Explained · ${typeLabel}` : "Explained";
    else if (status === "copied") label.textContent = "Copied";
    else if (status === "error") label.textContent = "Explain failed";
  } else {
    if (express && status === "checking") label.textContent = "Rewriting…";
    if (state.local && suggestion) label.textContent = "Local edit";
    if (state.local && status === "clean") label.textContent = "Local check";
    if (express && suggestion) label.textContent = "Express edit";
    if (state.partial && suggestion) label.textContent = "Partial edit";
    if (state.partial && status === "clean") label.textContent = "Check wording";
    if (localOnly && status === "idle") label.textContent = "Local only";
    if (suggestion && state.interrupted) label.textContent = state.unverified ? "Check draft" : "Edit skipped";
    if (linked && !draft && status === "copied") label.textContent = express ? "Copied · Express" : "Copied";
    if (showAppName) label.textContent = connectedApp || labels.idle;
    if (express && !linked && !draft && status === "idle") label.textContent = "Express";
    if (state.following && status === "waiting") label.textContent = "Waiting";
  }
  label.title = waiting && !state.following
    ? "Return to the original field or use Switch to attach to the focused field."
    : state.following && status === "waiting"
      ? "Click any editable text box to begin checking."
      : label.textContent;

  // Initial Connect pill shows only when not connected (ready / unsupported).
  // Switch icon shows only when Follow clicks is OFF and connected & waiting.
  const needsInitialConnect = !draft && !linked && ["ready", "unsupported"].includes(status);
  const showManualSwitch = !draft && linked && waiting && !state.following;
  buttons.link.hidden = !needsInitialConnect;
  buttons["switch-field"].hidden = !showManualSwitch;

  buttons.pause.hidden = replyMode || understand || paused || (!draft && !linked);
  buttons.resume.hidden = replyMode || understand || !paused;
  const textResume = draft;
  playIcon.style.display = textResume ? "none" : "";
  resumeText.style.display = textResume ? "" : "none";
  resumeText.textContent = draft && !state.draftStarted ? "Start" : "Resume";
  buttons.resume.classList.toggle("icon-cta", !textResume);
  buttons.resume.title = textResume ? resumeText.textContent : "Resume checks";
  buttons.resume.setAttribute("aria-label", textResume ? resumeText.textContent : "Resume checks");

  buttons.write.hidden = draft;
  buttons.back.hidden = !draft;
  optionsCard.hidden = !(showOptions || draft);
  modeOption.hidden = !(showOptions || draft);
  modeSeg.hidden = draft;
  for (const btn of modePickButtons) {
    const isExpress = btn.dataset.modePick === "express";
    btn.setAttribute("aria-pressed", String(isExpress ? express : !express));
    btn.disabled = isExpress && !!localOnly;
    btn.title = isExpress && localOnly
      ? "Turn off Local only to use Express Clearly"
      : isExpress
        ? "Express Clearly"
        : "Grammar Only";
  }
  buttons["mode-grammar"].setAttribute("aria-pressed", String(!express && !understand && !replyMode));
  buttons["mode-express"].setAttribute("aria-pressed", String(express));
  buttons["mode-express"].disabled = !!localOnly;
  buttons["mode-express"].title = localOnly
    ? "Turn off Local only to use Express Clearly"
    : "Rewrite for natural, clear phrasing";
  buttons["mode-reply"].hidden = !draft;
  buttons["mode-reply"].disabled = !!localOnly;
  buttons["mode-reply"].title = localOnly ? "Turn off Local only to use Reply" : "Draft a client reply";
  buttons["mode-reply"].setAttribute("aria-pressed", String(replyMode));
  buttons["mode-understand"].hidden = !draft;
  buttons["mode-understand"].setAttribute("aria-pressed", String(understand));
  buttons["mode-understand"].disabled = !!localOnly;
  buttons["mode-understand"].title = localOnly
    ? "Turn off Local only to use Understand This"
    : "Understand This — explain text simply";
  buttons["toggle-options"].hidden = !linked || draft;
  buttons["toggle-options"].setAttribute("aria-pressed", String(showOptions));
  fitConnectedApp();
  reply.hidden = !draft;
  preview.hidden = replyMode || !details;
  replyOutput.hidden = toneOption.hidden = buttons.create.hidden = !replyMode;
  if (wasReply && !replyMode) {
    retainedMessage = reply.value;
    if (replyDraft.readOnly) tone = appliedTone;
  }
  if (replyMode && !wasReply && retainedMessage !== reply.value) {
    replyDraft.value = generatedFrom = "";
    tone = appliedTone = "auto";
  }
  footer.hidden = !draft && !suggestion && !applying && !state.canUndo && !["error", "copyError"].includes(status);
  tabOption.hidden = !showOptions;
  followOption.hidden = !showOptions;
  tabBadge.hidden = !state.tabActive;
  if (state.tabActive) buttons.accept.setAttribute("aria-keyshortcuts", "Tab");
  else buttons.accept.removeAttribute("aria-keyshortcuts");
  buttons["add-word"].hidden = !suggestion || !state.dictWord;
  if (state.dictWord) {
    buttons["add-word"].textContent = "+ Dict";
    buttons["add-word"].title = `Add "${state.dictWord}" to personal dictionary`;
    buttons["add-word"].setAttribute("aria-label", `Add "${state.dictWord}" to personal dictionary`);
  }
  buttons.ignore.hidden = !suggestion;
  buttons.retry.hidden = !["error", "copyError"].includes(status);
  buttons.undo.hidden = !state.canUndo;
  if (replyMode) {
    const busy = status === "checking";
    if (newRevision && status === "replied") {
      replyDraft.value = state.replyText;
      generatedFrom = reply.value.trim();
      appliedTone = tone;
    } else if (status === "error" && generatedFrom === reply.value.trim()) {
      tone = appliedTone;
    }
    for (const button of toneButtons) {
      button.disabled = busy;
      button.setAttribute("aria-pressed", String(button.dataset.tone === tone));
    }
    replyDraft.readOnly = busy;
    buttons.retry.hidden = buttons.explain.hidden = buttons.accept.hidden = true;
    buttons.next.hidden = false;
    buttons.next.textContent = "Clear";
    buttons.next.classList.remove("primary");
    buttons.create.disabled = busy || !state.hasText;
    buttons.create.textContent = busy ? "Drafting…" : status === "error" ? "Retry" : "Create reply";
    buttons.copy.hidden = false;
    buttons.copy.textContent = "Copy reply";
    updateReplyControls();
    if (!wasReply) reply.focus();
    return;
  }
  if (wasReply) lastRenderedExplanation = null;
  if (understand) {
    buttons.explain.hidden = hasExplanation;
    buttons.explain.disabled = !state.hasText || status === "checking";
    buttons.explain.textContent = status === "checking" ? "Explaining…" : "Explain";
    buttons.explain.classList.toggle("primary", !hasExplanation);
    buttons.next.hidden = !(state.hasText || hasExplanation);
    buttons.next.textContent = "Clear";
    buttons.next.classList.remove("primary");
    buttons.accept.hidden = true;
    buttons.copy.hidden = !hasExplanation;
    buttons.copy.disabled = false;
    buttons.copy.classList.toggle("primary", hasExplanation && status !== "copied");
    buttons.copy.textContent = status === "copied" ? "Copied" : "Copy";
    hint.textContent = status === "copied" ? "Explanation copied" :
      hasExplanation ? "Ctrl + Enter to copy" :
      "Ctrl + Enter";
  } else {
    buttons.explain.hidden = true;
    buttons.next.hidden = !draft || status !== "copied";
    buttons.next.textContent = "Next reply";
    buttons.next.classList.toggle("primary", !buttons.next.hidden);
    buttons.accept.hidden = !state.canAccept;
    buttons.copy.classList.toggle("primary", buttons.next.hidden && buttons.accept.hidden);
    buttons.copy.hidden = !draft && !suggestion;
    buttons.copy.disabled = draft && !state.hasText;
    buttons.copy.textContent = state.canAccept ? "Copy" : status === "copied" ? "Copy again" : suggestion ? "Copy correction" : "Copy draft";
    hint.textContent = applying ? (state.undoing ? "Restoring previous wording…" : "Checking that the draft hasn't changed…") :
      state.canUndo ? "Correction applied" :
      state.tabConflict ? "Tab unavailable" :
      suggestion && state.dictWord && state.canAccept ? "" :
      state.canAccept ? "Plain text" :
      draft && !suggestion && status !== "copied" ? "Ctrl + Enter" : "";
  }
  if (hasExplanation) {
    const key = JSON.stringify(state.explanation);
    if (lastRenderedExplanation !== key) {
      lastRenderedExplanation = key;
      renderCompactUnderstand(preview, state.explanation);
      preview.scrollTop = 0;
    }
  } else {
    lastRenderedExplanation = null;
    if (suggestion || applying) {
      showCorrection(preview, state.text, state.replacement);
      preview.scrollTop = 0;
    } else {
      const message = understand
        ? status === "checking" ? "Breaking down the meaning…"
          : status === "error" ? (state.error || "Couldn’t explain this text. Try again.")
          : status === "copyError" ? messages.copyError
          : "Paste a sentence, paragraph, or instructions, then choose Explain."
        : status === "copied" && state.corrected ? state.corrected
        : status === "paused" && state.draftStarted ? "Paused. Resume to check this draft."
        : status === "paused" ? localOnly ? "Your draft will stay on this PC."
          : state.defaults?.grammarMode === "ai-only" ? "AI checks may send this paragraph to your provider."
          : "Checks start on this PC. AI may receive this paragraph."
        : status === "clean" && state.partial ? "The local check could not resolve every issue."
        : status === "clean" && express ? "Already clear and natural."
        : status === "clean" && state.local ? "No local changes suggested."
        : status === "checking" && express ? "Rewriting for clarity…"
        : messages[status] || "";
      if (preview.textContent !== message) preview.textContent = message;
    }
  }
  if (opening) {
    reply.focus();
    if (reply.value) syncDraft();
  }
});

function syncOptions() {
  window.fieldAssistant.action("set-options", revision, tabEnabled.checked, followEnabled.checked);
}
tabEnabled.addEventListener("change", syncOptions);
followEnabled.addEventListener("change", syncOptions);

function updateReplyControls() {
  const hasOutput = !!replyDraft.value.trim();
  const outdated = hasOutput && generatedFrom && generatedFrom !== reply.value.trim();
  const canCopy = hasOutput && !outdated;
  buttons.copy.disabled = replyDraft.readOnly || !canCopy;
  buttons.copy.classList.toggle("primary", canCopy);
  buttons.create.classList.toggle("primary", !canCopy);
  hint.textContent = outdated ? "Message changed" : canCopy ? "Ctrl + Enter to copy" : "Enter to create";
}

for (const button of toneButtons) {
  button.addEventListener("click", () => {
    if (tone === button.dataset.tone) return;
    tone = button.dataset.tone;
    for (const item of toneButtons) item.setAttribute("aria-pressed", String(item === button));
    if (replyDraft.value.trim() && generatedFrom && generatedFrom === reply.value.trim()) act("create");
  });
}

replyDraft.addEventListener("input", () => {
  generatedFrom = reply.value.trim();
  label.textContent = "Client Reply";
  updateReplyControls();
});
replyDraft.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if (event.key === "Escape") act("back");
  if (event.ctrlKey && event.key === "Enter") {
    event.preventDefault();
    act("copy");
  }
});

function act(action) {
  if (replyMode) {
    if (action === "create") {
      if (!replyDraft.readOnly && reply.value.trim()) window.fieldAssistant.createReply(tone);
      return;
    }
    if (action === "copy") {
      if (!buttons.copy.disabled) window.fieldAssistant.copyReply(replyDraft.value);
      return;
    }
    if (action === "next") {
      replyDraft.value = generatedFrom = "";
      tone = appliedTone = "auto";
    }
  }
  if (action === "next") {
    reply.value = "";
    syncDraft();
    reply.focus();
    return;
  }
  const ipcAction = action === "switch-field" ? "link" : action;
  window.fieldAssistant.action(ipcAction, revision);
  if (!reply.hidden && ["pause", "resume", "ignore"].includes(action)) reply.focus();
}

for (const [action, button] of Object.entries(buttons)) {
  button.addEventListener("click", () => act(action));
}
for (const btn of modePickButtons) {
  btn.addEventListener("click", () => act(btn.dataset.modePick === "express" ? "mode-express" : "mode-grammar"));
}
reply.addEventListener("compositionstart", () => {
  composing = true;
  window.fieldAssistant.edit("", 0);
});
reply.addEventListener("compositionend", () => {
  composing = false;
  syncDraft();
});
reply.addEventListener("input", () => {
  if (replyMode) updateReplyControls();
  if (!composing) syncDraft();
});
reply.addEventListener("keydown", (event) => {
  if (event.isComposing || composing) return;
  if (replyMode && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (!event.repeat) act(event.ctrlKey && !buttons.copy.disabled ? "copy" : "create");
    return;
  }
  if (event.ctrlKey && event.key === "Enter") {
    event.preventDefault();
    if (!buttons.explain.hidden && !buttons.explain.disabled) act("explain");
    else if (!buttons.copy.hidden && !buttons.copy.disabled) act("copy");
  } else if (event.key === "Escape") {
    event.preventDefault();
    act(buttons.ignore.hidden ? "back" : "ignore");
  }
});
