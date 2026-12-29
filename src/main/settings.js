const fs = require("node:fs");
const path = require("node:path");

const SHORTCUT_DEFAULTS_VERSION = 2;

const DEFAULT_SETTINGS = {
  shortcutDefaultsVersion: SHORTCUT_DEFAULTS_VERSION,
  shortcuts: {
    openAssistant: "CommandOrControl+Alt+Q",
    quickExpress: "CommandOrControl+Alt+W",
    quickUnderstand: "CommandOrControl+Alt+E",
    quickClientReply: "CommandOrControl+Alt+R",
    quickGrammar: "CommandOrControl+Alt+T",
    floatingGrammar: "CommandOrControl+Alt+G",
  },
  floatingEnabled: false,
  grammarMode: "local-first",
  followByDefault: true,
  tabByDefault: true,
  defaultInputSource: "selected",
  understandExplanation: "simple_english",
};

const ALLOWED_SHORTCUT_KEYS = new Set(Object.keys(DEFAULT_SETTINGS.shortcuts));
const BOOLEAN_SETTING_KEYS = [
  "floatingEnabled",
  "followByDefault",
  "tabByDefault",
  "slow",
  "finished",
  "saveCorrections",
  "saveRequestText",
  "learnPatterns",
];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function settingsFilePath(userDataDir) {
  return path.join(userDataDir, "settings.json");
}

function normalizeShortcuts(rawShortcuts, migrateDefaults = false) {
  if (migrateDefaults) {
    return structuredClone(DEFAULT_SETTINGS.shortcuts);
  }
  const source = isPlainObject(rawShortcuts) ? rawShortcuts : {};
  const result = { ...DEFAULT_SETTINGS.shortcuts };
  for (const key of ALLOWED_SHORTCUT_KEYS) {
    if (typeof source[key] === "string") {
      result[key] = source[key];
    }
  }
  // Preserve custom bindings saved while tool 03 was Make Concise.
  if (!hasOwn(source, "quickClientReply") && typeof source.quickConcise === "string") {
    result.quickClientReply = source.quickConcise;
  }
  return result;
}

function sanitizeFloatingPosition(raw) {
  if (!isPlainObject(raw)) return undefined;
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { x: Math.round(x), y: Math.round(y) };
}

function sanitizeSettingsPatch(current, candidate) {
  const oldMode = current?.grammarMode || (current?.localOnly === true ? "local-only" : "local-first");
  const base = {
    ...DEFAULT_SETTINGS,
    ...(isPlainObject(current) ? current : {}),
    shortcutDefaultsVersion: SHORTCUT_DEFAULTS_VERSION,
    shortcuts: normalizeShortcuts(current?.shortcuts, false),
    grammarMode: ["local-first", "local-only", "ai-only"].includes(oldMode) ? oldMode : "local-first",
  };
  delete base.localOnly;

  if (!isPlainObject(candidate)) {
    return base;
  }

  const next = {
    ...base,
    shortcuts: { ...base.shortcuts },
  };

  if (hasOwn(candidate, "grammarMode") && ["local-first", "local-only", "ai-only"].includes(candidate.grammarMode)) {
    next.grammarMode = candidate.grammarMode;
  } else if (!hasOwn(candidate, "grammarMode") && typeof candidate.localOnly === "boolean") {
    next.grammarMode = candidate.localOnly ? "local-only" : "local-first";
  }

  for (const key of BOOLEAN_SETTING_KEYS) {
    if (hasOwn(candidate, key) && typeof candidate[key] === "boolean") {
      next[key] = candidate[key];
    }
  }

  if (hasOwn(candidate, "defaultInputSource")) {
    next.defaultInputSource = candidate.defaultInputSource;
  }

  if (hasOwn(candidate, "understandExplanation")) {
    next.understandExplanation = candidate.understandExplanation;
  }

  if (hasOwn(candidate, "floatingPosition")) {
    const pos = sanitizeFloatingPosition(candidate.floatingPosition);
    if (pos) next.floatingPosition = pos;
  }

  if (isPlainObject(candidate.shortcuts)) {
    const patch = candidate.shortcuts;
    for (const key of ALLOWED_SHORTCUT_KEYS) {
      if (hasOwn(patch, key) && typeof patch[key] === "string") {
        next.shortcuts[key] = patch[key];
      }
    }
  }

  return next;
}

function loadSettings(userDataDir) {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFilePath(userDataDir), "utf8"));
    const migrateShortcutDefaults =
      Number(saved?.shortcutDefaultsVersion || 0) < SHORTCUT_DEFAULTS_VERSION;

    const merged = sanitizeSettingsPatch(
      {
        ...DEFAULT_SETTINGS,
        shortcuts: normalizeShortcuts(saved?.shortcuts, migrateShortcutDefaults),
      },
      migrateShortcutDefaults ? { ...saved, shortcuts: DEFAULT_SETTINGS.shortcuts } : saved,
    );

    if (!["selected", "clipboard"].includes(merged.defaultInputSource)) {
      merged.defaultInputSource = DEFAULT_SETTINGS.defaultInputSource;
    }
    if (!["simple_english", "taglish"].includes(merged.understandExplanation)) {
      merged.understandExplanation = DEFAULT_SETTINGS.understandExplanation;
    }
    merged.shortcutDefaultsVersion = SHORTCUT_DEFAULTS_VERSION;
    return merged;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function saveSettingsFile(userDataDir, value) {
  const filePath = settingsFilePath(userDataDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), { mode: 0o600 });
}

const WINDOWS_VK_BY_ACCELERATOR_KEY = Object.freeze({
  BACKSPACE: 0x08,
  TAB: 0x09,
  ENTER: 0x0d,
  RETURN: 0x0d,
  SHIFT: 0x10,
  CONTROL: 0x11,
  CTRL: 0x11,
  ALT: 0x12,
  PAUSE: 0x13,
  CAPSLOCK: 0x14,
  ESCAPE: 0x1b,
  ESC: 0x1b,
  SPACE: 0x20,
  PAGEUP: 0x21,
  PAGEDOWN: 0x22,
  END: 0x23,
  HOME: 0x24,
  LEFT: 0x25,
  ARROWLEFT: 0x25,
  UP: 0x26,
  ARROWUP: 0x26,
  RIGHT: 0x27,
  ARROWRIGHT: 0x27,
  DOWN: 0x28,
  ARROWDOWN: 0x28,
  PRINTSCREEN: 0x2c,
  INSERT: 0x2d,
  DELETE: 0x2e,
  NUMLOCK: 0x90,
  SCROLLLOCK: 0x91,
  SUPER: [0x5b, 0x5c],
  META: [0x5b, 0x5c],
  COMMAND: [0x5b, 0x5c],
  CMD: [0x5b, 0x5c],
  ";": 0xba,
  "=": 0xbb,
  ",": 0xbc,
  "-": 0xbd,
  ".": 0xbe,
  "/": 0xbf,
  "`": 0xc0,
  "[": 0xdb,
  "\\": 0xdc,
  "]": 0xdd,
  "'": 0xde,
});

function acceleratorTokenToWindowsVirtualKeys(token) {
  const value = String(token || "").trim();
  if (!value) return [];

  const upper = value.toUpperCase();
  if (
    upper === "COMMANDORCONTROL" ||
    upper === "COMMANDORCTRL" ||
    upper === "CMDORCTRL"
  ) {
    return [0x11];
  }

  const mapped =
    WINDOWS_VK_BY_ACCELERATOR_KEY[upper] ??
    WINDOWS_VK_BY_ACCELERATOR_KEY[value];

  if (Array.isArray(mapped)) return mapped;
  if (Number.isInteger(mapped)) return [mapped];
  if (/^[A-Z]$/.test(upper) || /^[0-9]$/.test(upper)) {
    return [upper.charCodeAt(0)];
  }

  const functionKeyMatch = /^F([1-9]|1[0-9]|2[0-4])$/.exec(upper);
  if (functionKeyMatch) {
    return [0x70 + Number(functionKeyMatch[1]) - 1];
  }

  const numpadMatch = /^NUM([0-9])$/.exec(upper);
  if (numpadMatch) {
    return [0x60 + Number(numpadMatch[1])];
  }

  return [];
}

function acceleratorToWindowsVirtualKeys(accelerator) {
  const unique = new Set();
  for (const token of String(accelerator || "").split("+")) {
    for (const keyCode of acceleratorTokenToWindowsVirtualKeys(token)) {
      if (Number.isInteger(keyCode) && keyCode >= 0 && keyCode <= 0xff) {
        unique.add(keyCode);
      }
    }
  }
  return [...unique];
}

function shortcutAcceleratorForAction(settings, action = null) {
  const shortcuts = settings?.shortcuts || DEFAULT_SETTINGS.shortcuts;
  if (action === "express") return shortcuts.quickExpress || "";
  if (action === "understand") return shortcuts.quickUnderstand || "";
  if (action === "client_reply") return shortcuts.quickClientReply || "";
  if (action === "grammar") return shortcuts.quickGrammar || "";
  return shortcuts.openAssistant || "";
}

module.exports = {
  SHORTCUT_DEFAULTS_VERSION,
  DEFAULT_SETTINGS,
  sanitizeSettingsPatch,
  loadSettings,
  saveSettingsFile,
  acceleratorToWindowsVirtualKeys,
  shortcutAcceleratorForAction,
};
