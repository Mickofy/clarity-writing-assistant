const learning = require("./learning");
const fs = require("node:fs");
const path = require("node:path");
const { hasSecureStorage } = require("./main/secure-storage");

function dayKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n => String(n).padStart(2,"0")).join("-");
}

function createUsage(directory, crypto, notify) {
  const file = path.join(directory, "activity.json");
  let learned = {}, days = {}, entries = [], requests = [], warning = "";
  try {
    ({ days, entries, requests = [], learned = {} } = JSON.parse(fs.readFileSync(file, "utf8")));
    learned = Object.fromEntries(Object.keys(learning.labels)
      .filter(id => Number.isSafeInteger(learned?.[id]) && learned[id] > 0)
      .map(id => [id, learned[id]]));
    for (const entry of requests) if (entry.outcome === "pending") entry.outcome = "interrupted";
    if (!days || typeof days !== "object" || !Array.isArray(entries) || !Array.isArray(requests)) throw Error();
  } catch (error) {
    learned = {};
    days = {};
    entries = [];
    requests = [];
    if (error.code !== "ENOENT") warning = "Could not read saved activity.";
  }

  function save() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate()-29);
    for (const key of Object.keys(days)) if (key < dayKey(cutoff)) delete days[key];
    try {
      fs.writeFileSync(file + ".tmp", JSON.stringify({days, entries, requests, learned}), {mode:0o600});
      fs.renameSync(file + ".tmp", file);
    } catch {
      warning = "Could not save activity on disk.";
    }
    notify();
  }

  function today() {
    return days[dayKey()] ??= {requests:0, live:0, accepted:0, usd:0, priced:0};
  }

  return {
    snapshot: () => ({days, count: entries.length, warning,
      patterns:Object.entries(learned).map(([id,count]) => ({label:learning.labels[id],count}))}),
    forgetPatterns() { learned = {}; save(); },
    suggest: text => learning.apply(text, learned),
    local() {
      const day = today();
      day.local = (day.local || 0) + 1;
      save();
    },
    requestLog(clear) {
      if (clear) {
        requests = [];
        save();
      }
      return requests.map(({encrypted, ...entry}) => {
        if (!encrypted) return entry;
        try {
          return {...entry, text:crypto.decryptString(Buffer.from(encrypted, "base64"))};
        } catch {
          return {...entry, locked:true};
        }
      });
    },
    start(live, {source, reasons, text, saveText} = {}) {
      const day = today();
      day.requests++;
      if (live) day.live++;
      const record = {time:Date.now(), source, reasons, outcome:"pending"};
      if (saveText === true && typeof text === "string") {
        try {
          if (!hasSecureStorage(crypto)) throw Error();
          record.encrypted = crypto.encryptString(text).toString("base64");
        } catch {
          record.locked = true;
          warning = "Encryption unavailable. AI request text was not saved.";
        }
      }
      requests.unshift(record);
      requests.length = Math.min(requests.length, 50);
      save();
      return (cost, outcome = "completed") => {
        if (record.outcome !== "pending") return;
        record.outcome = outcome;
        if (Number.isFinite(cost) && cost >= 0) {
          day.usd += cost;
          day.priced++;
        }
        save();
      };
    },
    accept(before, after, enabled, learn = false) {
      if (![before, after].every(t => typeof t === "string" && t.trim() && t.length <= 12000) || before === after) return;
      today().accepted++;
      const id = learn && learning.infer(before, after);
      if (id) learned[id] = (learned[id] || 0) + 1;
      if (enabled === true) {
        try {
          if (!hasSecureStorage(crypto)) throw Error();
          const data = JSON.stringify({before, after, time:Date.now()});
          entries.unshift(crypto.encryptString(data).toString("base64"));
          entries.length = Math.min(entries.length, 50);
        } catch {
          warning = "Encryption unavailable. Correction was not saved.";
        }
      }
      save();
    },
    review(clear) {
      if (clear) {
        entries = [];
        save();
      }
      return entries.map(data => {
        try { return JSON.parse(crypto.decryptString(Buffer.from(data,"base64"))); }
        catch { return null; }
      });
    },
  };
}

module.exports = {createUsage};
