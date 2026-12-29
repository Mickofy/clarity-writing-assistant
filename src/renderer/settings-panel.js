// Settings drawer, dashboard controls, shortcut capture, and settings persistence.
const defaultInputSource = document.getElementById("defaultInputSource");
const floatingEnabled = document.getElementById("floatingEnabled");
const grammarMode = document.getElementById("grammarMode");
const grammarModeHelp = document.getElementById("grammarModeHelp");
const explanationLanguage = document.getElementById("explanationLanguage");
const drawerToggleBtn = document.getElementById("drawerToggleBtn");
const drawerCloseBtn = document.getElementById("drawerCloseBtn");
const utilityDrawer = document.getElementById("utilityDrawer");
const drawerBackdrop = document.getElementById("drawerBackdrop");
const drawerNotice = document.getElementById("drawerNotice");
const assistantControl = document.getElementById("assistantControl");
const closeBar = document.getElementById("closeBar");
const assistantStatus = document.getElementById("assistantStatus");
const assistantDetail = document.getElementById("assistantDetail");
const dashboardError = document.getElementById("dashboardError");
const defaultSwitches = document.querySelectorAll('[role="switch"]');
const modelConnectionForm = document.getElementById("modelConnectionForm");
const modelConnectionFields = document.getElementById("modelConnectionFields");
const modelUrl = document.getElementById("modelUrl");
const modelProvider = document.getElementById("modelProvider");
const modelUrlLabel = document.getElementById("modelUrlLabel");
const modelName = document.getElementById("modelName");
const modelNameLabel = document.getElementById("modelNameLabel");
const modelApiKeyLabel = document.getElementById("modelApiKeyLabel");
const modelApiKey = document.getElementById("modelApiKey");
const modelApiKeyHelp = document.getElementById("modelApiKeyHelp");
const modelPricing = document.getElementById("modelPricing");
const modelInputRate = document.getElementById("modelInputRate");
const modelOutputRate = document.getElementById("modelOutputRate");
const clearModelConnection = document.getElementById("clearModelConnection");
const modelConnectionStatus = document.getElementById("modelConnectionStatus");

let bar = { status: "closed" };
let savingDashboard = false;
let drawerOpen = false;
let drawerTrigger;
let capturingShortcut = null;

function showDrawerNotice(message) {
  drawerNotice.textContent = message;
  drawerNotice.classList.remove("hidden");
}

function hideDrawerNotice() {
  drawerNotice.textContent = "";
  drawerNotice.classList.add("hidden");
}

function setDrawer(open) {
  if (open && !drawerOpen) drawerTrigger = document.activeElement;
  drawerOpen = Boolean(open);
  utilityDrawer.inert = !drawerOpen;
  document.querySelector(".titlebar").inert = drawerOpen;
  for (const view of Object.values(views)) view.inert = drawerOpen;

  utilityDrawer.classList.toggle("open", drawerOpen);
  drawerBackdrop.classList.toggle("open", drawerOpen);
  utilityDrawer.setAttribute("aria-hidden", String(!drawerOpen));
  drawerBackdrop.setAttribute("aria-hidden", String(!drawerOpen));
  drawerToggleBtn.setAttribute("aria-expanded", String(drawerOpen));
  if (drawerOpen) {
    // The drawer is still off-screen when focus moves. Avoid scrolling the app shell.
    drawerCloseBtn.focus({ preventScroll: true });
    loadModelConnection();
  }

  if (!drawerOpen) {
    modelApiKey.value = "";
    drawerTrigger?.focus({ preventScroll: true });
    drawerTrigger = null;
    hideDrawerNotice();
    capturingShortcut = null;
    document.querySelectorAll(".shortcut-capture").forEach((item) => item.classList.remove("capturing"));
    updateSettingsUi();
  }
}

function renderModelConnection(connection, message) {
  modelProvider.value = connection.provider || "compatible";
  modelUrl.value = connection.url;
  modelName.value = connection.model;
  modelInputRate.value = connection.inputRate ?? "";
  modelOutputRate.value = connection.outputRate ?? "";
  modelApiKey.value = "";
  updateModelProvider(connection.hasApiKey);
  const removeHasFocus = document.activeElement === clearModelConnection;
  clearModelConnection.classList.toggle("hidden", !connection.active);
  modelConnectionStatus.textContent = connection.error || message ||
    (connection.active ? (connection.provider === "worker" ? "Using your Cloudflare Worker." : "Using your custom model.") : "Using the environment configuration, if available.");
  if (removeHasFocus && !connection.active && drawerOpen) modelUrl.focus();
}

function updateModelProvider(hasSavedKey = false) {
  const worker = modelProvider.value === "worker";
  const showUrl = modelProvider.value === "compatible" || worker;
  modelUrl.hidden = !showUrl;
  modelUrlLabel.hidden = !showUrl;
  modelUrl.required = showUrl;
  modelUrlLabel.textContent = worker ? "Worker URL" : "Model URL";
  modelUrl.placeholder = worker ? "https://your-worker.workers.dev" : "https://api.openai.com/v1";
  modelName.hidden = worker;
  modelNameLabel.hidden = worker;
  modelName.required = !worker;
  modelPricing.hidden = worker;
  modelApiKeyLabel.textContent = worker ? "Worker application token" : "API key";
  modelApiKeyHelp.textContent = hasSavedKey
    ? "Leave blank to keep the saved credential for this URL."
    : worker ? "Enter the Worker’s WRITING_APP_TOKEN. Keep your Cloudflare account token private."
    : showUrl ? "Leave blank if your server allows requests without a key."
    : "Enter the API key for this provider.";
}

async function loadModelConnection() {
  modelConnectionFields.disabled = true;
  try {
    const connection = await window.writingAssistant.getModelConnection();
    if (!connection) throw new Error();
    renderModelConnection(connection);
    modelConnectionFields.disabled = false;
  } catch {
    modelConnectionStatus.textContent = "Could not load the model connection. Reopen Settings to try again.";
  }
}

async function updateModelConnection(action, message) {
  const focused = document.activeElement;
  modelConnectionFields.disabled = true;
  let connection;
  try {
    const result = await action();
    if (!result?.ok) {
      modelConnectionStatus.textContent = result?.error || "Could not update the model connection.";
    } else {
      connection = result.connection;
    }
  } catch {
    modelConnectionStatus.textContent = "Could not update the model connection.";
  } finally {
    modelConnectionFields.disabled = false;
    if (drawerOpen && document.activeElement === document.body) focused?.focus();
  }
  if (connection) renderModelConnection(connection, message);
}

function displayShortcut(accelerator) {
  return String(accelerator || "").replace("CommandOrControl", "Ctrl").replaceAll("+", " + ");
}

function dashboardContent() {
  const key = displayShortcut(currentSettings.shortcuts.floatingGrammar || DEFAULT_SETTINGS.shortcuts.floatingGrammar);
  if (!currentSettings.floatingEnabled) {
    return ["Off", "Get grammar suggestions as you type in chats, comments and documents on Windows.", "Enable assistant", "enable"];
  }
  if (bar.status === "closed") return ["Bar closed", "Show the floating bar to connect a text field or write a draft.", "Show bar", "show"];
  if (bar.status === "connecting") return ["Connecting", "Checking whether the selected field supports live grammar."];
  if (bar.paused && bar.canPause) return ["Paused", "Resume to check the current paragraph.", "Resume checks", "resume"];
  if (bar.draft && !bar.canPause) return ["Draft open", "Choose Start on the floating bar when you’re ready to check your draft."];
  if (bar.canPause) {
    if (bar.status === "waiting") return ["Waiting for a field", "Return to " + bar.app + " or use Switch on the floating bar.", "Pause checks", "pause"];
    if (bar.status === "limit") return ["Text limit reached", "Shorten the connected draft to 2,000 characters or less.", "Pause checks", "pause"];
    if (bar.status === "error") return ["Check failed", "Try again on the floating bar or edit your text to retry.", "Pause checks", "pause"];
    return ["Active", bar.draft ? "Live grammar is on for your draft in the floating bar." :
      "Checking the current paragraph in " + bar.app + ".", "Pause checks", "pause"];
  }
  if (bar.status === "unsupported") return ["Field unavailable", "Click a supported editor and press " + key + " to try again.", "Write a draft", "write"];
  return ["Ready to connect", "Click a text field in another app, then press " + key + ".", "Write a draft", "write"];
}

function updateLocalEngineLabel() {
  const label = document.getElementById("localEngines");
  const status = label.dataset.engineStatus;
  if (!status) return;
  label.textContent = currentSettings.grammarMode === "ai-only"
    ? `Local engines (not used in AI only): ${status}`
    : status;
}

function renderDashboard() {
  updateLocalEngineLabel();
  const [status, detail, label, action] = dashboardContent();
  document.getElementById("reviewSummary").textContent = currentSettings.saveCorrections ? "Review saved fixes and patterns" : "Manage learned patterns and correction history";
  if (assistantStatus.textContent !== status) assistantStatus.textContent = status;
  assistantStatus.dataset.tone = bar.paused ? "pause" : bar.status === "closed" ? "off" : "live";
  assistantDetail.textContent = detail;
  assistantControl.hidden = !action;
  closeBar.hidden = action !== "write";
  closeBar.disabled = savingDashboard;
  assistantControl.disabled = savingDashboard || !action;
  assistantControl.dataset.actionName = action || "";
  assistantControl.textContent = label || "";
  grammarMode.value = currentSettings.grammarMode || (currentSettings.localOnly ? "local-only" : "local-first");
  grammarMode.disabled = savingDashboard;
  grammarModeHelp.textContent = {
    "local-first": "Check locally first and use AI when needed.",
    "local-only": "Keep floating bar checks on this device. Writing Tools are separate.",
    "ai-only": "Send eligible floating bar text to your AI service. This can increase usage and cost.",
  }[grammarMode.value];
  for (const control of defaultSwitches) {
    control.checked = ["tabByDefault", "followByDefault", "learnPatterns"].includes(control.id)
      ? currentSettings[control.id] !== false
      : currentSettings[control.id] === true;
    control.disabled = savingDashboard;
  }
}

async function dashboardAction(action) {
  if (savingDashboard) return;
  dashboardError.hidden = true;
  document.getElementById("activityWarning").hidden = true;
  savingDashboard = true;
  assistantControl.disabled = true;
  for (const control of defaultSwitches) control.disabled = true;
  try {
    if (typeof action === "string") {
      bar = await window.writingAssistant.controlFloating(action);
    } else if (!(await saveSettings(action))) {
      throw new Error(drawerNotice.textContent || "Could not save settings.");
    }
  } catch (error) {
    dashboardError.textContent = error.message;
    dashboardError.hidden = false;
    if (!drawerOpen) showActivityWarning(error.message);
  } finally {
    savingDashboard = false;
    renderDashboard();
  }
}

function updateSettingsUi() {
  renderDashboard();
  floatingEnabled.checked = currentSettings.floatingEnabled === true;
  document.querySelectorAll("[data-shortcut-setting]").forEach((button) => {
    const key = button.dataset.shortcutSetting;
    const raw =
      currentSettings.shortcuts?.[key] ||
      DEFAULT_SETTINGS.shortcuts[key];
    button.textContent = displayShortcut(raw);
  });
  defaultInputSource.value = currentSettings.defaultInputSource || "selected";
  explanationLanguage.value = currentSettings.understandExplanation || "simple_english";
}

async function saveSettings(partial) {
  hideDrawerNotice();
  const candidate = {
    ...currentSettings,
    ...partial,
    shortcuts: {
      ...currentSettings.shortcuts,
      ...(partial?.shortcuts || {}),
    },
  };
  const result = await window.writingAssistant.saveSettings(candidate);
  if (!result?.ok) {
    showDrawerNotice(result?.error || "Could not save settings.");
    updateSettingsUi();
    return false;
  }
  currentSettings = result.settings;
  updateSettingsUi();
  return true;
}

function acceleratorFromEvent(event) {
  const parts = [];
  if (event.ctrlKey || event.metaKey) parts.push("CommandOrControl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  let key = event.key;
  if (["Control", "Shift", "Alt", "Meta"].includes(key)) return null;
  if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();
  parts.push(key);
  return parts.length >= 2 ? parts.join("+") : null;
}

function initializeSettingsPanel() {
  modelProvider.addEventListener("change", () => {
    modelUrl.value = "";
    modelName.value = "";
    modelInputRate.value = "";
    modelOutputRate.value = "";
    modelApiKey.value = "";
    updateModelProvider();
  });
  modelUrl.addEventListener("input", () => {
    modelApiKey.value = "";
    modelInputRate.value = "";
    modelOutputRate.value = "";
    updateModelProvider();
  });
  modelName.addEventListener("input", () => {
    modelInputRate.value = "";
    modelOutputRate.value = "";
  });
  modelConnectionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (modelConnectionFields.disabled) return;
    const candidate = { provider: modelProvider.value, url: modelUrl.value, model: modelName.value, apiKey: modelApiKey.value, inputRate: modelInputRate.value, outputRate: modelOutputRate.value };
    updateModelConnection(() => window.writingAssistant.saveModelConnection(candidate), "Connection saved.");
  });
  clearModelConnection.addEventListener("click", () => {
    if (modelConnectionFields.disabled) return;
    updateModelConnection(() => window.writingAssistant.clearModelConnection(), "Connection removed. Using the environment configuration, if available.");
  });
  closeBar.addEventListener("click", () => dashboardAction("close"));
  assistantControl.addEventListener("click", () => {
    const action = assistantControl.dataset.actionName;
    dashboardAction(action === "enable" ? { floatingEnabled: true } : action);
  });
  for (const control of defaultSwitches) {
    control.addEventListener("change", () => dashboardAction({ [control.id]: control.checked }));
  }
  window.writingAssistant.onFloatingStatus((state) => {
    bar = state;
    renderDashboard();
  });
  drawerToggleBtn.addEventListener("click", () => setDrawer(!drawerOpen));
  drawerCloseBtn.addEventListener("click", () => setDrawer(false));
  drawerBackdrop.addEventListener("click", () => setDrawer(false));
  floatingEnabled.addEventListener("change", async () => {
    await saveSettings({ floatingEnabled: floatingEnabled.checked });
  });
  grammarMode.addEventListener("change", () => dashboardAction({ grammarMode: grammarMode.value }));
  defaultInputSource.addEventListener("change", async () => {
    await saveSettings({ defaultInputSource: defaultInputSource.value });
  });
  explanationLanguage.addEventListener("change", async () => {
    await saveSettings({ understandExplanation: explanationLanguage.value });
  });
  document.querySelectorAll("[data-shortcut-setting]").forEach((button) => {
    button.addEventListener("click", () => {
      capturingShortcut = button.dataset.shortcutSetting;
      document.querySelectorAll(".shortcut-capture").forEach((item) => item.classList.remove("capturing"));
      button.classList.add("capturing");
      button.textContent = "Press keys…";
    });
  });
}
