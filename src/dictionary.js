const fs = require("node:fs");
const path = require("node:path");

const WORD_RE = /^[A-Za-z][A-Za-z0-9'’-]{1,48}$/;
const MAX_WORDS = 500;

function createDictionary(directory, notify = () => {}) {
  const file = path.join(directory, "dictionary.json");
  let entries = [];
  let lowerSet = new Set();

  function rebuild(list) {
    const seen = new Set();
    const cleaned = [];
    for (const raw of Array.isArray(list) ? list : []) {
      if (typeof raw !== "string") continue;
      const word = raw.trim();
      if (!WORD_RE.test(word)) continue;
      const key = word.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(word);
    }
    cleaned.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    if (cleaned.length > MAX_WORDS) cleaned.length = MAX_WORDS;
    entries = cleaned;
    lowerSet = new Set(entries.map(word => word.toLowerCase()));
  }

  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    rebuild(saved?.words);
  } catch {
    rebuild([]);
  }

  function save() {
    try {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file + ".tmp", JSON.stringify({ words: entries }, null, 2), { mode: 0o600 });
      fs.renameSync(file + ".tmp", file);
    } catch {
      // Ignore write failures so checking stays available in-memory.
    }
    notify();
  }

  return {
    list: () => [...entries],
    words: () => [...lowerSet],
    has: (word) => typeof word === "string" && lowerSet.has(word.trim().toLowerCase()),
    add(raw) {
      if (typeof raw !== "string") return false;
      const word = raw.trim();
      if (!WORD_RE.test(word)) return false;
      const key = word.toLowerCase();
      if (lowerSet.has(key) || entries.length >= MAX_WORDS) return false;
      rebuild([...entries, word]);
      save();
      return true;
    },
    remove(raw) {
      if (typeof raw !== "string") return false;
      const key = raw.trim().toLowerCase();
      if (!lowerSet.has(key)) return false;
      rebuild(entries.filter(word => word.toLowerCase() !== key));
      save();
      return true;
    },
    clear() {
      if (!entries.length) return;
      rebuild([]);
      save();
    },
  };
}

module.exports = { createDictionary };
