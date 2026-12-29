const { contextBridge, ipcRenderer } = require("electron");
let patterns = [{label:"Past tense with a finished time",count:2}];

contextBridge.exposeInMainWorld("writingAssistant", {
  getModelConnection: async () => ({ active: false, provider: "compatible", url: "", model: "", hasApiKey: false }),
  forgetPatterns: async () => { patterns = []; },
  dictionary: async () => [],
  restartGrammarEngine: async () => "ready",
  installGrammarEngine: async () => ({ ok: true, status: "ready" }),
  onGrammarInstallProgress: () => () => {},
  activity: async () => {
    const days = {};
    [8,14,4,10,21,12,16].forEach((requests,i) => {
      const d = new Date();
      d.setDate(d.getDate()+i-6);
      days[[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-")] =
        {requests,live:requests-3,accepted:Math.floor(requests/3),usd:requests*.004,priced:requests-(i === 6 ? 2 : 0)};
    });
    return {days, languageTool:"ready", patterns};
  },
  requestLog: async clear => clear ? [] : [
    {time: Date.now(), source:"floating", outcome:"changed", reasons:["spelling","ltChoices"], text:"How are you doins?"},
    {time: Date.now()-90000, source:"floating", outcome:"unchanged", reasons:["context"], text:"I sent the files yesterday."},
    {time: Date.now()-240000, source:"grammar", outcome:"changed", reasons:["direct"], text:"We was ready."},
    {time: Date.now()-330000, source:"floating", outcome:"failed", reasons:["spelling"]},
  ],
  onActivity: () => {},
  accepted: () => {},
  review: async clear => clear ? [] : [
    {before:"We was here.", after:"We were here.", time:Date.now()},
    {before:"They was late.", after:"They were late.", time:Date.now()-3600000},
    {before:"i sent an email.", after:"I sent an email.", time:Date.now()-7200000},
  ],
  getSettings: async () => ({
    shortcuts: {
      openAssistant: "CommandOrControl+Alt+Q",
      quickExpress: "CommandOrControl+Alt+W",
      quickUnderstand: "CommandOrControl+Alt+E",
      quickClientReply: "CommandOrControl+Alt+R",
      quickGrammar: "CommandOrControl+Alt+T",
    },
    defaultInputSource: "selected", understandExplanation: "simple_english",
  }),
  getAppInfo: async () => ({ version: "test", developer: "Mickofy" }),
  floatingStatus: async () => ({ status: "closed" }),
  onFloatingStatus: callback => ipcRenderer.on("test-status", (_, state) => callback(state)),
  controlFloating: action => ipcRenderer.invoke("test-control", action),
  improveText: (payload) => ipcRenderer.invoke("test-improve", payload),
  copyResult: (text) => ipcRenderer.invoke("test-copy", text),
  replaceSelection: (text) => ipcRenderer.invoke("test-paste", text),
  refreshInput: async () => ({ ok: false, text: "" }),
  hideWindow: () => ipcRenderer.invoke("test-hide"),
  minimizeWindow: async () => true,
  onAssistantOpened: callback => ipcRenderer.on("test-open", (_, payload) => callback(payload)),
  saveSettings: async (settings) => ({ ok: true, settings }),
});
