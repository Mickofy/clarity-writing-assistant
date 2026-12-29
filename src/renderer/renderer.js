const views = {
  log: document.getElementById("logView"),
  review: document.getElementById("reviewView"),
  dashboard: document.getElementById("dashboardView"),
  main: document.getElementById("mainView"),
  loading: document.getElementById("loadingView"),
  writingResult: document.getElementById("writingResultView"),
  understandResult: document.getElementById("understandResultView"),
};

const sourceText = document.getElementById("sourceText");
const charCount = document.getElementById("charCount");

const selectedSourceBtn = document.getElementById("selectedSourceBtn");
const clipboardSourceBtn = document.getElementById("clipboardSourceBtn");
const refreshBtn = document.getElementById("refreshBtn");
const writeSourceBtn = document.getElementById("writeSourceBtn");
const originalPlaceholder = sourceText.placeholder;
const draftTools = document.getElementById("draftTools");
const copyDraft = document.getElementById("copyDraft");
const liveGrammar = document.getElementById("liveGrammar");
const liveStatus = document.getElementById("liveStatus");
const liveSuggestion = document.getElementById("liveSuggestion");
const livePreview = document.getElementById("livePreview");
const acceptGrammar = document.getElementById("acceptGrammar");
const ignoreGrammar = document.getElementById("ignoreGrammar");

const inputStatus = document.getElementById("inputStatus");
const inputStatusText = document.getElementById("inputStatusText");

const notice = document.getElementById("notice");
const noticeTitle = document.getElementById("noticeTitle");
const noticeMessage = document.getElementById("noticeMessage");

const loadingTitle = document.getElementById("loadingTitle");
const loadingNote = document.querySelector(".loading-note");

const writingResultEyebrow = document.getElementById("writingResultEyebrow");
const writingResultTitle = document.getElementById("writingResultTitle");
const clientMessageCard = document.getElementById("clientMessageCard");
const clientMessage = document.getElementById("clientMessage");
const generateReplyBtn = document.getElementById("generateReplyBtn");
const replyToneControls = document.getElementById("replyToneControls");
const replyToneButtons = [...document.querySelectorAll("[data-reply-tone]")];
const replyToneStatus = document.getElementById("replyToneStatus");
let appliedReplyTone = "auto";
const intentCard = document.getElementById("intentCard");
const intentSummary = document.getElementById("intentSummary");
const clarificationCard = document.getElementById("clarificationCard");
const clarificationQuestion = document.getElementById("clarificationQuestion");
const suggestionCard = document.getElementById("suggestionCard");
const suggestionText = document.getElementById("suggestionText");
const copySuggestionBtn = document.getElementById("copySuggestionBtn");
const replaceSuggestionBtn = document.getElementById("replaceSuggestionBtn");
const recheckAiBtn = document.getElementById("recheckAiBtn");
const asPromptBtn = document.getElementById("asPromptBtn");
const developIdeaBtn = document.getElementById("developIdeaBtn");

const understandTypeBadge = document.getElementById("understandTypeBadge");
const simpleMeaning = document.getElementById("simpleMeaning");
const breakdownCard = document.getElementById("breakdownCard");
const breakdownLabel = document.getElementById("breakdownLabel");
const breakdownList = document.getElementById("breakdownList");
const whatTheyWantCard = document.getElementById("whatTheyWantCard");
const whatTheyWantLabel = document.getElementById("whatTheyWantLabel");
const whatTheyWant = document.getElementById("whatTheyWant");
const termsCard = document.getElementById("termsCard");
const termsList = document.getElementById("termsList");
const ambiguityCard = document.getElementById("ambiguityCard");
const ambiguityNote = document.getElementById("ambiguityNote");
const copyUnderstandBtn = document.getElementById("copyUnderstandBtn");
const helpReplyBtn = document.getElementById("helpReplyBtn");

const dashboardBtn = document.getElementById("dashboardBtn");
const toolsBtn = document.getElementById("toolsBtn");
const appVersion = document.getElementById("appVersion");
const appDeveloper = document.getElementById("appDeveloper");
const minimizeBtn = document.getElementById("minimizeBtn");
const closeBtn = document.getElementById("closeBtn");

const DEFAULT_SETTINGS = {
  shortcuts: {
    openAssistant: "CommandOrControl+Alt+Q",
    quickExpress: "CommandOrControl+Alt+W",
    quickUnderstand: "CommandOrControl+Alt+E",
    quickClientReply: "CommandOrControl+Alt+R",
    quickGrammar: "CommandOrControl+Alt+T",
    floatingGrammar: "CommandOrControl+Alt+G",
  },
  defaultInputSource: "selected",
  understandExplanation: "simple_english",
};

let currentView = "dashboard";
let lastToolView = "main";
let toolsInitialized = false;
let currentSource = "selected";
let currentSettings = structuredClone(DEFAULT_SETTINGS);
let sourceBuffers = { write: "", selected: "", clipboard: "" };
let sourceInitialized = { write: true, selected: false, clipboard: false };
let currentWritingMode = null;
let writingRequestId = 0;
let grammarResult = null;
let lastGrammarSourceText = "";
let lastExpressSourceText = "";
let lastUnderstandResult = null;
let draftSuggestion = null;

const draftGrammar = createLiveGrammar(
  (text) => window.writingAssistant.improveText({ mode: "grammar", text, live: true }),
  (state) => {
    draftSuggestion = state.status === "suggestion" ? state : null;
    document.getElementById("escapeHint").textContent = draftSuggestion ? "ESC TO IGNORE" : "ESC FOR DASHBOARD";
    liveSuggestion.classList.toggle("hidden", !draftSuggestion);
    livePreview.replaceChildren();
    if (draftSuggestion) {
      showCorrection(livePreview, state.text, state.replacement);
      livePreview.scrollTop = 0;
    }
    liveStatus.textContent = liveGrammar.checked ? {
      idle: currentSettings.finished ? "Waiting for sentence punctuation or a new line." : "Checks the current paragraph after a pause.",
      checking: "Checking grammar…",
      clean: state.local ? (state.partial ? "Local check complete · Some wording needs review." : "Looks good · Local check") : "No changes suggested.",
      suggestion: state.local
        ? (state.partial ? "Partial local edit · Ctrl + Enter to accept" : "Local edit ready · Ctrl + Enter to accept")
        : "Suggestion ready · Ctrl + Enter to accept",
      tooLong: "Text too long for live checking. Try Grammar Only.",
      error: "Check failed. Edit to retry or use Grammar Only.",
    }[state.status] : "When on, checks the current paragraph locally first.";
  },
  () => currentSettings,
);

function checkDraft() {
  if (currentSource === "write" && currentView === "main" && liveGrammar.checked) {
    draftGrammar.edit(sourceText.value, sourceText.selectionStart);
  }
}

function finishSuggestion(accept) {
  const suggestion = draftSuggestion;
  draftGrammar.reset();
  if (!suggestion || currentSource !== "write" || currentView !== "main") return;
  sourceText.focus();
  if (!accept || sourceText.value !== suggestion.value) return;
  const { offset, text, replacement } = suggestion;
  const caret = sourceText.selectionEnd;
  sourceText.setRangeText(replacement, offset, offset + text.length, "preserve");
  if (caret >= offset && caret <= offset + text.length) {
    const end = offset + replacement.length;
    sourceText.setSelectionRange(end, end);
  }
  sourceBuffers.write = sourceText.value;
  updateCharCount();
  window.writingAssistant.accepted(text, replacement, suggestion.local === false);
  liveStatus.textContent = "Correction applied.";
}

liveGrammar.addEventListener("change", () => {
  draftGrammar.reset();
  checkDraft();
  sourceText.focus();
});
acceptGrammar.addEventListener("click", () => finishSuggestion(true));
ignoreGrammar.addEventListener("click", () => finishSuggestion(false));
copyDraft.addEventListener("click", () => copyText(sourceText.value, copyDraft));
sourceText.addEventListener("compositionstart", () => draftGrammar.reset());
sourceText.addEventListener("compositionend", checkDraft);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) draftGrammar.reset();
});

async function loadAppInfo() {
  try {
    const info = await window.writingAssistant.getAppInfo();
    if (appVersion) appVersion.textContent = info?.version || "—";
    if (appDeveloper) appDeveloper.textContent = info?.developer || "Mickofy";
  } catch {
    if (appVersion) appVersion.textContent = "—";
    if (appDeveloper) appDeveloper.textContent = "Mickofy";
  }
}

function showView(name) {
  if (currentView === "writingResult" && name !== currentView &&
      (clientMessage.readOnly || suggestionText.readOnly)) {
    writingRequestId += 1;
    clientMessage.readOnly = false;
    generateReplyBtn.disabled = !clientMessage.value.trim();
    finishToneChange();
  }
  if (name !== "main") draftGrammar.reset();
  Object.entries(views).forEach(([key, view]) => {
    view.classList.toggle("hidden", key !== name);
    if (key === name) view.scrollTop = 0;
  });
  if (currentView === "review" && name !== "review") {
    document.getElementById("reviewList").replaceChildren();
    document.getElementById("insightList").replaceChildren();
  }
  if (currentView === "log" && name !== "log") {
    document.getElementById("logList").replaceChildren();
  }
  currentView = name;
  const dashboardPage = ["dashboard", "review", "log"].includes(name);
  if (!dashboardPage) lastToolView = name === "loading" ? "main" : name;
  for (const button of [dashboardBtn, toolsBtn]) {
    if (dashboardPage === (button === dashboardBtn)) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (name !== "main") hideNotice();
}

async function requestWriting(payload) {
  const requestId = ++writingRequestId;
  try {
    const response = await window.writingAssistant.improveText(payload);
    return requestId === writingRequestId
      ? response || { ok: false, error: "The writing service returned an invalid response." }
      : null;
  } catch {
    return requestId === writingRequestId
      ? { ok: false, error: "Could not connect to the writing service. Please try again." }
      : null;
  }
}

function showNotice(title, message) {
  if (currentView === "dashboard") return;
  noticeTitle.textContent = title;
  noticeMessage.textContent = message;
  notice.classList.remove("hidden");
}

function hideNotice() {
  notice.classList.add("hidden");
}

function updateCharCount() {
  charCount.textContent = `${sourceText.value.length.toLocaleString()} / 12,000`;
}

function setInputStatus(label, ready = false) {
  inputStatusText.textContent = label;
  inputStatus.classList.toggle("ready", ready);
}

function updateSourceTabs() {
  const writing = currentSource === "write";
  document.getElementById("inputHint").textContent = writing ? "DRAFT KEPT IN THIS WINDOW" : "CTRL + R REFRESH";
  writeSourceBtn.classList.toggle("active", writing);
  refreshBtn.classList.toggle("hidden", writing);
  draftTools.classList.toggle("hidden", !writing);
  copyDraft.classList.toggle("hidden", !writing);
  sourceText.placeholder = writing ? "Write or paste a draft here…" : originalPlaceholder;
  document.querySelectorAll("[data-source]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.source === currentSource));
  });
  selectedSourceBtn.classList.toggle("active", currentSource === "selected");
  clipboardSourceBtn.classList.toggle("active", currentSource === "clipboard");
}

function loadCurrentSourceBuffer() {
  draftGrammar.reset();
  sourceText.value = sourceBuffers[currentSource] || "";
  updateCharCount();
  if (currentSource === "write") {
    copyDraft.disabled = !sourceText.value.trim();
    setInputStatus("DRAFT", true);
  } else if (currentSource === "selected") {
    setInputStatus(sourceText.value ? "SELECTION CAPTURED" : "NO SELECTION", Boolean(sourceText.value));
  } else {
    setInputStatus(sourceText.value ? "CLIPBOARD LOADED" : "CLIPBOARD EMPTY", Boolean(sourceText.value));
  }
}

async function refreshInput(source = currentSource) {
  if (source === "write") return false;
  hideNotice();
  refreshBtn.disabled = true;
  setInputStatus(source === "selected" ? "REFRESHING SELECTION…" : "REFRESHING CLIPBOARD…", false);
  const result = await window.writingAssistant.refreshInput(source);
  refreshBtn.disabled = false;
  sourceInitialized[source] = true;
  if (currentSource !== source) {
    sourceBuffers[source] = result?.ok ? result.text || "" : "";
    return false;
  }
  if (!result?.ok || !result?.text) {
    sourceBuffers[source] = "";
    if (source === currentSource) loadCurrentSourceBuffer();
    if (source === "selected") {
      showNotice("No text selected", "Highlight text in the source app and press Ctrl+R, or enter text manually.");
    } else {
      showNotice("Clipboard is empty", "Copy text in another app and press Ctrl+R, or enter text manually.");
    }
    return false;
  }
  sourceBuffers[source] = result.text;
  if (source === currentSource) loadCurrentSourceBuffer();
  hideNotice();
  return true;
}

async function switchSource(source) {
  if (!["selected", "clipboard", "write"].includes(source) || source === currentSource) return;
  sourceBuffers[currentSource] = sourceText.value;
  sourceInitialized[currentSource] = true;
  currentSource = source;
  draftGrammar.reset();
  updateSourceTabs();
  if (source === "write") {
    loadCurrentSourceBuffer();
    hideNotice();
    sourceText.focus();
    return;
  }
  if (source === "selected") {
    loadCurrentSourceBuffer();
    if (!sourceText.value.trim()) {
      showNotice("No text selected", "Highlight text in the source app and press Ctrl+R, or enter text manually.");
    } else {
      hideNotice();
    }
    return;
  }
  if (!sourceInitialized.clipboard) {
    await refreshInput("clipboard");
    return;
  }
  loadCurrentSourceBuffer();
  if (!sourceText.value.trim()) {
    showNotice("Clipboard is empty", "Copy text in another app and press Ctrl+R, or enter text manually.");
  } else {
    hideNotice();
  }
}

async function copyText(text, button) {
  if (button.disabled) return false;
  button.disabled = true;
  try {
    const copied = await window.writingAssistant.copyResult(text);
    if (!copied) throw new Error("Copy failed");
    showNotice("Copied", "Your text is on the clipboard. You can keep working here.");
    return true;
  } catch {
    showNotice("Could not copy", "Your draft is still here. Please try again.");
    return false;
  } finally {
    button.disabled = false;
  }
}

function setLoading(mode) {
  const states = {
    express: { title: "Organizing your thoughts…", note: "Creating a clearer version." },
    understand: { title: "Making this easier to understand…", note: "Analyzing selected text." },
    client_reply: { title: "Drafting your reply…", note: "Using only the current client message." },
    grammar: { title: "Correcting the English…", note: "Processing selected text." },
  };
  const state = states[mode] || { title: "Working on your message…", note: "Processing your text." };
  loadingTitle.textContent = state.title;
  if (loadingNote) loadingNote.textContent = state.note;
  showView("loading");
}

function setShortcutCaptureLoading(action, reason) {
  let title = "Capturing selection…";
  let note = "Reading text from the active window.";
  if (action === "express") { title = "Reading selected text…"; note = "Preparing Express Clearly."; }
  else if (action === "understand") { title = "Reading selected text…"; note = "Preparing Understand This."; }
  else if (action === "client_reply") { title = "Reading client message…"; note = "Preparing Client Reply."; }
  else if (action === "grammar") { title = "Reading selected text…"; note = "Preparing Grammar Only."; }
  else if (reason === "loading") { title = "Loading clipboard…"; note = "Reading copied text."; }
  loadingTitle.textContent = title;
  if (loadingNote) loadingNote.textContent = note;
  showView("loading");
}

async function hideClarityWindow() {
  draftGrammar.reset();
  writingRequestId += 1;
  clientMessage.readOnly = false;
  generateReplyBtn.disabled = !clientMessage.value.trim();
  finishToneChange();
  return window.writingAssistant.hideWindow();
}

async function minimizeClarityWindow() {
  draftGrammar.reset();
  return window.writingAssistant.minimizeWindow();
}

function notifyAssistantFrameReady(requestId) {
  const id = Number(requestId);
  if (!Number.isFinite(id)) return;
  Promise.resolve(document.fonts?.ready)
    .catch(() => undefined)
    .then(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.writingAssistant.assistantFrameReady(id);
        });
      });
    });
}

function resetWritingResult() {
  intentCard.classList.add("hidden");
  clarificationCard.classList.add("hidden");
  suggestionCard.classList.remove("hidden");
  intentSummary.textContent = "";
  clarificationQuestion.textContent = "";
  suggestionText.value = "";
}

function acceptGrammarResult(result, text) {
  if (!result || result.recorded || result.after !== text) return;
  result.recorded = true;
  window.writingAssistant.accepted(result.before, text, result.isAI === true);
}

function renderWritingResult(mode, result, original, options = {}) {
  grammarResult = mode === "grammar"
    ? { before: original, after: result?.text?.trim(), isAI: options.local !== true }
    : null;
  lastGrammarSourceText = mode === "grammar" && typeof original === "string" ? original : "";
  if (mode === "express" && typeof original === "string") {
    lastExpressSourceText = original;
  }
  resetWritingResult();
  currentWritingMode = mode;

  if (recheckAiBtn) {
    recheckAiBtn.classList.toggle("hidden", !(mode === "grammar" && options.local === true && lastGrammarSourceText.trim()));
  }
  if (asPromptBtn) {
    asPromptBtn.classList.toggle("hidden", !(mode === "express" && lastExpressSourceText.trim()));
  }
  if (developIdeaBtn) {
    developIdeaBtn.classList.toggle("hidden", !(mode === "express" && lastExpressSourceText.trim()));
  }

  const labels = {
    express: ["EXPRESS CLEARLY", options.variantTitle || "Suggested message"],
    client_reply: ["CLIENT REPLY", "Review your draft"],
    grammar: ["GRAMMAR ONLY", "Corrected text"],
  };
  const [eyebrow, title] = labels[mode] || labels.express;
  writingResultEyebrow.textContent = eyebrow;
  writingResultTitle.textContent = title;

  const isReply = mode === "client_reply";
  appliedReplyTone = "auto";
  replyToneControls.classList.toggle("hidden", !isReply);
  finishToneChange();
  clientMessageCard.classList.toggle("hidden", !isReply);
  clientMessage.value = isReply ? original || "" : "";
  clientMessage.dataset.generatedFrom = isReply && result?.text?.trim() ? clientMessage.value.trim() : "";
  clientMessage.readOnly = false;
  clientMessage.scrollTop = 0;
  suggestionCard.querySelector("label").textContent = isReply ? "YOUR REPLY" : "RESULT";
  copySuggestionBtn.textContent = isReply ? "COPY REPLY" : "COPY";
  copySuggestionBtn.classList.toggle("primary-action", isReply);
  copySuggestionBtn.classList.toggle("secondary-action", !isReply);
  replaceSuggestionBtn.classList.toggle("hidden", isReply);
  generateReplyBtn.classList.toggle("hidden", !isReply);
  generateReplyBtn.disabled = !isReply || !clientMessage.value.trim();

  if (typeof result?.intentSummary === "string" && result.intentSummary.trim()) {
    intentSummary.textContent = result.intentSummary.trim();
    intentCard.classList.remove("hidden");
  }
  if (result?.needsClarification) {
    clarificationQuestion.textContent =
      result.clarificationQuestion?.trim() ||
      "Please add a little more context so the assistant does not guess your meaning.";
    clarificationCard.classList.remove("hidden");
  }

  suggestionText.value = typeof result?.text === "string" ? result.text.trim() : "";
  const hasResult = Boolean(suggestionText.value);
  suggestionCard.classList.toggle("hidden", !isReply && !hasResult);
  suggestionText.placeholder = isReply ? "Your reply will appear here." : "";
  copySuggestionBtn.disabled = !hasResult;
  replaceSuggestionBtn.disabled = isReply || !hasResult;
  showView("writingResult");
  if (isReply) (hasResult ? suggestionText : clientMessage).focus();
}

function renderUnderstandResult(result) {
  lastUnderstandResult = result;
  const data = normalizeUnderstandResult(result);

  if (understandTypeBadge) {
    understandTypeBadge.textContent = data.typeLabel.toUpperCase();
    understandTypeBadge.classList.toggle("hidden", !data.typeLabel);
  }

  simpleMeaning.textContent = data.simpleMeaning;

  breakdownList.replaceChildren();
  if (data.keyPoints.length > 0) {
    breakdownLabel.textContent = data.breakdownHeading.toUpperCase();
    const listEl = document.createElement(data.ordered ? "ol" : "ul");
    for (const point of data.keyPoints) {
      const li = document.createElement("li");
      li.textContent = point;
      listEl.appendChild(li);
    }
    breakdownList.appendChild(listEl);
    breakdownCard.classList.remove("hidden");
  } else {
    breakdownCard.classList.add("hidden");
  }

  if (whatTheyWantLabel) {
    whatTheyWantLabel.textContent = data.actionLabel.toUpperCase();
  }
  whatTheyWant.textContent = data.actionNeeded;
  whatTheyWantCard.classList.toggle("hidden", !data.actionNeeded);

  termsList.replaceChildren();
  data.unfamiliarTerms.forEach((item) => {
    const row = document.createElement("div");
    row.className = "term-row";
    const term = document.createElement("strong");
    term.textContent = item.term;
    const meaning = document.createElement("span");
    meaning.textContent = item.meaning;
    row.append(term, meaning);
    termsList.appendChild(row);
  });
  termsCard.classList.toggle("hidden", data.unfamiliarTerms.length === 0);

  ambiguityNote.textContent = data.ambiguityNote;
  ambiguityCard.classList.toggle("hidden", !data.ambiguityNote);

  if (copyUnderstandBtn) {
    copyUnderstandBtn.disabled = !data.simpleMeaning;
  }
  showView("understandResult");
}

async function runMode(mode) {
  sourceBuffers[currentSource] = sourceText.value;
  sourceInitialized[currentSource] = true;
  const text = sourceText.value.trim();
  if (!text) {
    if (mode === "client_reply") {
      renderWritingResult(mode, { text: "" }, "");
      return;
    }
    showNotice("No text to process", "Select, copy, paste, or type some text first.");
    sourceText.focus();
    return;
  }
  currentWritingMode = mode;
  setLoading(mode);
  const response = await requestWriting({
    text,
    mode,
    explanationLanguage: currentSettings.understandExplanation,
  });
  if (!response) return;
  if (!response?.ok) {
    showView("main");
    showNotice("Could not process the text", response?.error || "Try again in a moment.");
    return;
  }
  if (mode === "client_reply") {
    const reply = response.result?.text;
    if (typeof reply !== "string" || !reply.trim()) {
      showView("main");
      showNotice("Could not draft a reply", "Check the client message and try again.");
      return;
    }
    renderWritingResult(mode, { text: reply }, text);
    return;
  }
  if (mode === "understand") renderUnderstandResult(response.result);
  else renderWritingResult(mode, response.result, text, { local: response.local === true });
}

async function runExpressVariant(extra, variantTitle) {
  const text = lastExpressSourceText.trim();
  if (!text) return;
  currentWritingMode = "express";
  setLoading("express");
  const response = await requestWriting({
    text,
    mode: "express",
    ...extra,
    explanationLanguage: currentSettings.understandExplanation,
  });
  if (!response) return;
  if (!response?.ok) {
    showView("main");
    showNotice("Could not process the text", response?.error || "Try again in a moment.");
    return;
  }
  renderWritingResult("express", response.result, text, { variantTitle });
}

function openDashboard() {
  if (currentView === "loading") writingRequestId++;
  showView("dashboard");
}

async function openTools(view = lastToolView) {
  if (currentView === "loading") writingRequestId++;
  showView(view);
  if (!toolsInitialized) {
    toolsInitialized = true;
    currentSource = currentSettings.defaultInputSource || "selected";
    updateSourceTabs();
    loadCurrentSourceBuffer();
    if (currentSource === "clipboard") await refreshInput("clipboard");
  }
  if (currentView === "main") sourceText.focus();
}

dashboardBtn.addEventListener("click", openDashboard);
toolsBtn.addEventListener("click", () => openTools(currentView === "dashboard" ? lastToolView : "main"));

asPromptBtn?.addEventListener("click", () => runExpressVariant({ purpose: "prompt" }, "AI prompt"));
developIdeaBtn?.addEventListener("click", () => runExpressVariant({ operation: "develop" }, "Developed idea"));

recheckAiBtn?.addEventListener("click", async () => {
  const text = lastGrammarSourceText.trim();
  if (!text) return;
  currentWritingMode = "grammar";
  setLoading("grammar");
  const response = await requestWriting({
    text,
    mode: "grammar",
    forceAI: true,
    explanationLanguage: currentSettings.understandExplanation,
  });
  if (!response) return;
  if (!response?.ok) {
    showView("main");
    showNotice("Could not process the text", response?.error || "Try again in a moment.");
    return;
  }
  renderWritingResult("grammar", response.result, text, { local: false });
});

document.getElementById("actionList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (button) runMode(button.dataset.action);
});

writeSourceBtn.addEventListener("click", () => switchSource("write"));
selectedSourceBtn.addEventListener("click", () => switchSource("selected"));
clipboardSourceBtn.addEventListener("click", () => switchSource("clipboard"));
refreshBtn.addEventListener("click", () => refreshInput(currentSource));

sourceText.addEventListener("input", (event) => {
  sourceBuffers[currentSource] = sourceText.value;
  sourceInitialized[currentSource] = true;
  if (currentSource === "write") {
    copyDraft.disabled = !sourceText.value.trim();
    if (!event.isComposing) checkDraft();
  }
  updateCharCount();
  if (sourceText.value.trim()) hideNotice();
});

document.querySelectorAll("[data-back]").forEach((button) => {
  button.addEventListener("click", () => {
    writingRequestId += 1;
    showView("main");
  });
});

function finishToneChange(status = "") {
  for (const button of replyToneButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.replyTone === appliedReplyTone));
    button.disabled = false;
  }
  replyToneStatus.textContent = status;
  suggestionText.readOnly = false;
}

replyToneControls.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-reply-tone]");
  if (!button) return;
  const tone = button.dataset.replyTone;
  if (currentView !== "writingResult" || currentWritingMode !== "client_reply" ||
      button.disabled || tone === appliedReplyTone) return;

  if (!suggestionText.value.trim() || clientMessage.value.trim() !== clientMessage.dataset.generatedFrom) {
    appliedReplyTone = tone;
    finishToneChange();
    return;
  }

  hideNotice();
  for (const item of replyToneButtons) item.disabled = true;
  generateReplyBtn.disabled = true;
  clientMessage.readOnly = true;
  suggestionText.readOnly = true;
  replyToneStatus.textContent = "Updating reply…";
  const response = await requestWriting({ mode: "client_reply", text: clientMessage.value.trim(), tone });
  if (!response) return;
  clientMessage.readOnly = false;
  generateReplyBtn.disabled = !clientMessage.value.trim();
  const draft = response.ok && typeof response.result?.text === "string" ? response.result.text.trim() : "";
  if (draft) {
    suggestionText.value = draft;
    appliedReplyTone = tone;
    finishToneChange("Reply updated.");
  } else {
    finishToneChange("Couldn’t update the tone. Your draft is still here.");
  }
  button.focus();
});

clientMessage.addEventListener("input", () => {
  generateReplyBtn.disabled = !clientMessage.value.trim() || clientMessage.readOnly;
});

clientMessage.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  generateReplyBtn.click();
});

suggestionText.addEventListener("input", () => {
  if (currentWritingMode === "client_reply") copySuggestionBtn.disabled = !suggestionText.value.trim();
});

generateReplyBtn.addEventListener("click", async () => {
  const text = clientMessage.value.trim();
  if (!text || generateReplyBtn.disabled) return;
  generateReplyBtn.disabled = true;
  clientMessage.readOnly = true;
  for (const button of replyToneButtons) button.disabled = true;
  suggestionText.readOnly = true;
  replyToneStatus.textContent = "Creating reply…";
  const response = await requestWriting({ mode: "client_reply", text, tone: appliedReplyTone });
  if (!response) return;
  clientMessage.readOnly = false;
  generateReplyBtn.disabled = false;
  const draft = response.ok && typeof response.result?.text === "string" ? response.result.text.trim() : "";
  if (draft) {
    suggestionText.value = draft;
    suggestionCard.classList.remove("hidden");
    copySuggestionBtn.disabled = false;
    clientMessage.dataset.generatedFrom = text;
    finishToneChange("Reply created.");
  } else {
    finishToneChange("Couldn’t create a reply. Try again.");
  }
});

copySuggestionBtn.addEventListener("click", async () => {
  if (currentWritingMode === "client_reply" && (clientMessage.readOnly || suggestionText.readOnly)) return;
  const text = suggestionText.value.trim();
  if (!text) return;
  const correction = grammarResult;
  if (await copyText(text, copySuggestionBtn)) {
    acceptGrammarResult(correction, text);
  }
});

replaceSuggestionBtn.addEventListener("click", async () => {
  const text = suggestionText.value.trim();
  if (!text || replaceSuggestionBtn.disabled) return;
  const correction = grammarResult;
  replaceSuggestionBtn.disabled = true;
  let result;
  try {
    result = await window.writingAssistant.replaceSelection(text);
  } catch {
    result = { ok: false, error: "Could not paste the text. Use Copy instead." };
  } finally {
    replaceSuggestionBtn.disabled = false;
  }
  if (!result?.ok) {
    showView("writingResult");
    showNotice("Could not replace the selection", result?.error || "Use Copy instead.");
    return;
  }
  acceptGrammarResult(correction, text);
  showNotice("Pasted", "Your result is still here. Check the text in your source app.");
});

copyUnderstandBtn?.addEventListener("click", () => {
  if (!lastUnderstandResult) return;
  copyText(formatUnderstandPlainText(lastUnderstandResult), copyUnderstandBtn);
});
helpReplyBtn.addEventListener("click", () => runMode("client_reply"));
minimizeBtn.addEventListener("click", () => minimizeClarityWindow());
closeBtn.addEventListener("click", () => hideClarityWindow());

document.addEventListener("keydown", async (event) => {
  if (capturingShortcut) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      capturingShortcut = null;
      updateSettingsUi();
      document.querySelectorAll(".shortcut-capture").forEach((item) => item.classList.remove("capturing"));
      return;
    }
    const accelerator = acceleratorFromEvent(event);
    if (!accelerator) return;
    const key = capturingShortcut;
    capturingShortcut = null;
    const success = await saveSettings({ shortcuts: { [key]: accelerator } });
    document.querySelectorAll(".shortcut-capture").forEach((item) => item.classList.remove("capturing"));
    if (!success) updateSettingsUi();
    return;
  }

  if (!drawerOpen && draftSuggestion && !event.isComposing &&
      (event.key === "Escape" || (event.ctrlKey && event.key === "Enter"))) {
    event.preventDefault();
    finishSuggestion(event.key === "Enter");
    return;
  }

  if (event.key === "Escape") {
    if (drawerOpen) { event.preventDefault(); setDrawer(false); return; }
    if (currentView === "log") return leaveLog();
    if (currentView === "review") return leaveReview();
    if (currentView === "dashboard") {
      await hideClarityWindow();
    } else if (currentView === "main") {
      openDashboard();
      dashboardBtn.focus();
    } else {
      writingRequestId += 1;
      showView("main");
    }
    return;
  }

  if (currentView === "main" && event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "r") {
    event.preventDefault();
    await refreshInput(currentSource);
    return;
  }

  if ((currentView === "main" || currentView === "dashboard") && !drawerOpen && event.altKey && !event.ctrlKey && !event.metaKey) {
    const mode = { 1: "express", 2: "understand", 3: "client_reply", 4: "grammar" }[event.key];
    if (mode) {
      event.preventDefault();
      if (currentView === "dashboard") await openTools("main");
      if (currentView === "main") runMode(mode);
      return;
    }
  }
});

window.writingAssistant.onAssistantOpened(async (payload) => {
  writingRequestId += 1;
  clientMessage.readOnly = false;
  generateReplyBtn.disabled = !clientMessage.value.trim();
  finishToneChange();
  setDrawer(false);
  currentSettings = payload?.settings || (await window.writingAssistant.getSettings()) || structuredClone(DEFAULT_SETTINGS);
  updateSettingsUi();
  if (payload?.reason === "startup") {
    openDashboard();
    return;
  }
  toolsInitialized = true;
  currentSource = payload?.source || currentSettings.defaultInputSource || "selected";
  sourceBuffers[currentSource] = payload?.text || "";
  const isTemporaryCapture =
    payload?.phase === "capture" || payload?.reason === "capturing" || payload?.reason === "loading";
  sourceInitialized[currentSource] = !isTemporaryCapture;
  updateSourceTabs();
  loadCurrentSourceBuffer();

  if (payload?.phase === "capture") {
    hideNotice();
    setShortcutCaptureLoading(payload?.action || null, payload?.reason || null);
    notifyAssistantFrameReady(payload.requestId);
    return;
  }

  if (payload?.action && sourceText.value.trim()) {
    hideNotice();
    runMode(payload.action);
    return;
  }

  if (payload?.action && !sourceText.value.trim()) {
    if (payload.action === "client_reply") {
      runMode("client_reply");
      return;
    }
    hideNotice();
    setShortcutCaptureLoading(payload.action, "capturing");
    loadingTitle.textContent = "Couldn’t capture selected text.";
    if (loadingNote) {
      const retryMessages = {
        express: "Keep the text highlighted, then use Quick Express again.",
        understand: "Keep the text highlighted, then use Quick Understand again.",
        client_reply: "Keep the client message highlighted, then use Client Reply again.",
        grammar: "Keep the text highlighted, then use Quick Grammar again.",
      };
      loadingNote.textContent = retryMessages[payload.action] || "Keep the text highlighted, then try the quick action again.";
    }
    return;
  }

  showView("main");
  if (!payload?.captured && currentSource === "selected") {
    showNotice("No text selected", "Highlight text in the source app and press Ctrl+R, or enter text manually.");
    return;
  }
  if (!payload?.captured && currentSource === "clipboard") {
    showNotice("Clipboard is empty", "Copy text in another app and press Ctrl+R, or enter text manually.");
    return;
  }
  hideNotice();
});

initializeSettingsPanel();

(async () => {
  currentSettings = (await window.writingAssistant.getSettings()) || structuredClone(DEFAULT_SETTINGS);
  updateSettingsUi();
  bar = await window.writingAssistant.floatingStatus();
  renderDashboard();
  await loadAppInfo();
  updateCharCount();
})();
