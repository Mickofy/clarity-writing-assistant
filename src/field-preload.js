const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("fieldAssistant", {
  onState: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("field-state", listener);
    return () => ipcRenderer.removeListener("field-state", listener);
  },
  action: (action, revision, tabEnabled, follow) =>
    ipcRenderer.send("field-action", action, revision, tabEnabled, follow),
  createReply: (tone) => ipcRenderer.send("field-reply", "create", tone),
  copyReply: (text) => ipcRenderer.send("field-reply", "copy", text),
  edit: (text, caret) => ipcRenderer.send("field-edit", text, caret),
});
