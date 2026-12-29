const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("writingAssistant", {
  activity: () => ipcRenderer.invoke("activity"),
  requestLog: clear => ipcRenderer.invoke("request-log", clear),
  review: clear => ipcRenderer.invoke("review", clear),
  forgetPatterns: () => ipcRenderer.invoke("forget-patterns"),
  dictionary: (payload) => ipcRenderer.invoke("dictionary", payload),
  restartGrammarEngine: () => ipcRenderer.invoke("restart-grammar-engine"),
  installGrammarEngine: () => ipcRenderer.invoke("install-grammar-engine"),
  onGrammarInstallProgress: (callback) => {
    const listener = (_event, text) => callback(text);
    ipcRenderer.on("grammar-install-progress", listener);
    return () => ipcRenderer.removeListener("grammar-install-progress", listener);
  },
  accepted: (before, after, isAI = false) =>
    ipcRenderer.send("accepted", before, after, isAI === true),
  onActivity: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = () => callback();
    ipcRenderer.on("activity-changed", listener);
    return () => ipcRenderer.removeListener("activity-changed", listener);
  },
  refreshInput: (source) => ipcRenderer.invoke("refresh-input", source),

  improveText: (payload) => ipcRenderer.invoke("improve-text", payload),

  copyResult: (text) => ipcRenderer.invoke("copy-result", text),

  replaceSelection: (text) => ipcRenderer.invoke("replace-selection", text),

  hideWindow: () => ipcRenderer.invoke("hide-window"),

  minimizeWindow: () => ipcRenderer.invoke("minimize-window"),

  getSettings: () => ipcRenderer.invoke("get-settings"),
  getModelConnection: () => ipcRenderer.invoke("get-model-connection"),
  saveModelConnection: (connection) => ipcRenderer.invoke("save-model-connection", connection),
  clearModelConnection: () => ipcRenderer.invoke("clear-model-connection"),
  floatingStatus: () => ipcRenderer.invoke("floating-status"),
  controlFloating: (action) => ipcRenderer.invoke("floating-control", action),
  onFloatingStatus: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("floating-status", listener);
    return () => ipcRenderer.removeListener("floating-status", listener);
  },

  saveSettings: (settings) => ipcRenderer.invoke("save-settings", settings),

  getAppInfo: () => ipcRenderer.invoke("get-app-info"),

  assistantFrameReady: (requestId) =>
    ipcRenderer.send("assistant-frame-ready", requestId),

  onAssistantOpened: (callback) => {
    if (typeof callback !== "function") return () => {};

    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("assistant-opened", listener);

    return () => {
      ipcRenderer.removeListener("assistant-opened", listener);
    };
  },

});
