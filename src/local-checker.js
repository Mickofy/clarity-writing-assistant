const {combine} = require("./language-tool");
const { Worker } = require("node:worker_threads");
const path = require("node:path");

function createLocalChecker() {
  let worker;
  let sequence = 0;
  const pending = new Map();
  function stop() {
    const old = worker;
    worker = null;
    old?.terminate();
    for (const finish of pending.values()) finish(null);
    pending.clear();
  }
  function analyze(text, customWords) {
    return new Promise(resolve => {
      if (!worker) {
        const instance = new Worker(path.join(__dirname, "grammar-worker.js"));
        worker = instance;
        instance.on("message", ({id, result}) => pending.get(id)?.(result));
        instance.on("error", () => { if (worker === instance) stop(); });
        instance.on("exit", () => { if (worker === instance) stop(); });
        instance.unref();
      }
      const id = ++sequence;
      const timer = setTimeout(stop, 12000);
      pending.set(id, result => {
        clearTimeout(timer);
        pending.delete(id);
        resolve(result);
      });
      const payload = customWords?.length ? {id, text, customWords} : {id, text};
      worker.postMessage(payload);
    });
  }
  return {analyze, stop};
}

function localFirst({analyze, learnedEdit, secondPass, localOnly, aiOnly = () => false, remote, countLocal, customWords = () => []}) {
  return async (text, current = () => true) => {
    if (aiOnly()) {
      if (!current() || localOnly() || !aiOnly()) return;
      return remote(text, ["aiOnly"]);
    }
    const offline = localOnly();
    const words = customWords?.() || [];
    const learned = learnedEdit?.(text);
    let result;
    try { result = await analyze(learned?.text || text, words); } catch { result = null; }
    // A field change, pause or newer edit can arrive during dictionary startup.
    if (!current()) return;
    let detail;
    const spellingWords = new Set(result?.spellingWords || []);
    if (secondPass && result) {
      const seen = new Set();
      try {
        // Reparse the whole draft after each round. Edits can expose new
        // dependencies or invalidate another engine's earlier suggestions.
        while (true) {
          const waitForGrammar = result.needsAI || offline || /\s/.test(result.text);
          const matches = await secondPass(result.text, current, waitForGrammar);
          if (!current()) return;
          if (!matches) {
            detail = "ltUnavailable";
            break;
          }
          const customSet = new Set(words.map(w => String(w).toLowerCase()));
          for (const match of matches) {
            if (match?.rule === "MORFOLOGIK_RULE_EN_US" &&
                Number.isInteger(match.start) && Number.isInteger(match.end) &&
                match.start >= 0 && match.end > match.start && match.end <= result.text.length) {
              const token = result.text.slice(match.start, match.end);
              if (!customSet.has(token.toLowerCase())) spellingWords.add(token);
            }
          }
          const checked = combine(result.text, matches, result.spelling, result.candidates, words);
          if (!checked) {
            detail = "unsafeEdit";
            break;
          }
          if (checked.text === result.text) {
            if (checked.tenseMismatch) {
              result.needsAI = true;
            }
            if (checked.ambiguous) {
              detail = "ltChoices";
              if (checked.grammarPending) result.needsAI = true;
            } else if (!checked.tenseMismatch && (result.lengthOnly || result.contextOnly)) {
              result.needsAI = false;
            }
            break;
          }
          seen.add(result.text);
          if (seen.size > 3 || seen.has(checked.text)) {
            detail = "verification";
            break;
          }
          const next = await analyze(checked.text, words);
          if (!current()) return;
          if (!next || seen.has(next.text)) {
            detail = "verification";
            break;
          }
          for (const w of next.spellingWords || []) spellingWords.add(w);
          result = next;
        }
      } catch { detail = "ltUnavailable"; }
      if (detail === "verification" || detail === "unsafeEdit") result.needsAI = true;
    }
    if (!current()) return;
    const extraWords = spellingWords.size ? { spellingWords: [...spellingWords] } : {};
    // A learned past tense resolves only the time marker, never unrelated
    // grammar or spelling warnings. Keep the original input for AI fallback.
    if (learned?.id === "past" && result?.text === learned.text && !detail &&
        result.reasons?.length === 1 && result.reasons[0] === "context") {
      result.needsAI = false;
    }
    if (!offline && !localOnly() && (!result || result.needsAI)) {
      const reasons = new Set(result ? result.reasons : ["harperUnavailable"]);
      if (detail) reasons.add(detail);
      if (!reasons.size) reasons.add("unresolved");
      const response = await remote(text, [...reasons]);
      if (response?.ok || !result || result.text === text) {
        return response?.ok && spellingWords.size ? { ...response, ...extraWords } : response;
      }
      // Keep known corrections available if the service is offline.
      return {ok:true, local:true, partial:result.needsAI, result:{text:result.text}, ...extraWords};
    }
    if (!result) return {ok:false};
    countLocal();
    return {ok:true, local:true, partial:result.needsAI, result:{text:result.text}, ...extraWords};
  };
}

module.exports = {createLocalChecker, localFirst};
