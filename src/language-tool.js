const {spawn} = require("node:child_process");
const {createHash} = require("node:crypto");
const {existsSync, readFileSync} = require("node:fs");
const path = require("node:path");
const {createInterface} = require("node:readline");
const grammarManifest = require("./local-grammar.json");

function hasValidCompiledBridge(root, bridgeSource) {
  const classesDir = path.join(root, "classes");
  const classFile = path.join(classesDir, "ClarityGrammar.class");
  const hashFile = path.join(classesDir, "ClarityGrammar.sha256");
  if (!existsSync(classFile) || !existsSync(hashFile) || !existsSync(bridgeSource)) return false;
  try {
    const saved = readFileSync(hashFile, "utf8").trim().toUpperCase();
    const current = createHash("sha256").update(readFileSync(bridgeSource)).digest("hex").toUpperCase();
    return Boolean(saved) && saved === current;
  } catch {
    return false;
  }
}

// Project-local on Windows. Only launch the pinned distribution, never a
// PATH lookup, shell, public API, or listener on a shared localhost port.
function createLanguageTool({
  root = path.join(__dirname, "..", ".artifacts", "local-grammar"),
  onStatus = () => {},
} = {}) {
  const java = path.join(root, ...grammarManifest.jdk.java.split("/"));
  const lt = path.join(root, grammarManifest.languageTool.dir);
  const ltJar = path.join(root, ...grammarManifest.languageTool.jar.split("/"));
  const bridge = path.join(__dirname, "ClarityGrammar.java").replace(/\.asar([\\/])/, ".asar.unpacked$1");
  const classesDir = path.join(root, "classes");
  const isInstalled = () => [java, bridge, ltJar].every(p => existsSync(p));
  let state = isInstalled() ? "idle" : "missing";
  let child, timer, retryTimer, pending;
  const queue = [];
  let retries = 0;
  let manuallyStopped = false;
  function status(value) {
    state = value;
    onStatus(value);
  }
  function drain() {
    while (!pending && queue.length) {
      const job = queue.shift();
      if (state !== "ready" || !child || !job.current()) {
        job.resolve(null);
        continue;
      }
      pending = job.resolve;
      timer = setTimeout(() => stop("failed"), 5000);
      child.stdin.write(JSON.stringify(job.text) + "\n");
    }
  }
  function stop(next = isInstalled() ? "idle" : "missing", keepRetry = false) {
    clearTimeout(timer);
    if (!keepRetry) {
      clearTimeout(retryTimer);
      retryTimer = null;
      manuallyStopped = next === "idle" || next === "missing" || next === "installing";
    }
    const process = child;
    child = null;
    process?.kill();
    pending?.(null);
    pending = null;
    while (queue.length) queue.shift().resolve(null);
    if (state !== next) status(next);
  }
  function start() {
    if (!isInstalled() || child || state === "installing") return;
    manuallyStopped = false;
    status("starting");
    const useCompiled = hasValidCompiledBridge(root, bridge);
    const cpParts = useCompiled
      ? [classesDir, lt, path.join(lt, "libs", "*")]
      : [lt, path.join(lt, "libs", "*")];
    const target = useCompiled ? "ClarityGrammar" : bridge;
    const args = ["-Xmx384m", "-XX:TieredStopAtLevel=1", "-Djava.awt.headless=true",
      "-cp", cpParts.join(path.delimiter), target];
    try {
      child = spawn(java, args, {cwd:lt, windowsHide:true, stdio:["pipe","pipe","pipe"]});
    } catch { return stop("failed"); }
    const instance = child;
    const fail = () => {
      if (child !== instance) return;
      const shouldRetry = !manuallyStopped && retries < 1;
      stop("failed", shouldRetry);
      if (shouldRetry) {
        retries++;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!manuallyStopped && state === "failed" && isInstalled()) start();
        }, 1500);
      }
    };
    timer = setTimeout(fail, 45000);
    instance.once("error", fail);
    instance.once("exit", fail);
    instance.stdin.on("error", fail);
    instance.stdout.on("error", fail);
    if (instance.stderr) {
      instance.stderr.on("error", () => {});
      // Diagnostics from the grammar engine may contain the user's input.
      instance.stderr.resume();
    }
    createInterface({input:instance.stdout}).on("line", line => {
      if (child !== instance) return;
      clearTimeout(timer);
      if (state === "starting" && line === "READY") {
        retries = 0;
        return status("ready");
      }
      if (!pending) return fail();
      try {
        const response = JSON.parse(line);
        pending(Array.isArray(response) ? response : null);
        pending = null;
        drain();
      } catch { fail(); }
    });
  }
  function restart() {
    retries = 0;
    manuallyStopped = false;
    stop(isInstalled() ? "idle" : "missing");
    if (isInstalled()) start();
    return state;
  }
  function setInstalling(active) {
    stop(active ? "installing" : isInstalled() ? "idle" : "missing");
  }
  async function check(text, current = () => true, needsAI = false) {
    // Give an AI-bound draft a chance to stay local during cold startup.
    // Discard superseded drafts before writing anything to the pipe.
    const deadline = Date.now() + 10000;
    while (needsAI && state === "starting" && current() && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (state !== "ready" || !current()) return null;
    return new Promise(resolve => {
      queue.push({ text, current, resolve });
      drain();
    });
  }
  return {start, stop, restart, setInstalling, check, status:() => state};
}

const SENTENCE_START_RE = /(?:^\s*(?:[\p{Extended_Pictographic}\uFE0F\u200D]+\s+)?$|[.!?]["'”’)]*\s+$)/u;

function isSentenceStart(text, start) {
  return SENTENCE_START_RE.test(text.slice(0, start));
}

function isAdjacentTransposition(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

// Accept only one insertion, deletion, substitution or adjacent transposition.
// Multiple possible spellings otherwise still require context.
function closeSpelling(a, b) {
  const lower5 = /^[a-z]{5,}$/.test(a) && /^[a-z]+$/.test(b);
  const title5 = /^[A-Z][a-z]{4,}$/.test(a) && /^[A-Z][a-z]{4,}$/.test(b);
  if (typeof b !== "string" || (!lower5 && !title5) || a === b || Math.abs(a.length-b.length) > 1) return false;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return false;
  let i = 0;
  while (x[i] === y[i]) i++;
  if (x.length > y.length) return x.slice(i+1) === y.slice(i);
  if (x.length < y.length) return x.slice(i) === y.slice(i+1);
  return x.slice(i+1) === y.slice(i+1) ||
    (x[i] === y[i+1] && x[i+1] === y[i] && x.slice(i+2) === y.slice(i+2));
}

const ACTIVE_CATEGORIES = new Set([
  "GRAMMAR", "COLLOCATIONS", "CONFUSED_WORDS", "NONSTANDARD_PHRASES",
]);
const EXPLICIT_RULES = new Set([
  "ENGLISH_WORD_REPEAT_RULE", "EN_A_VS_AN", "SINCE_FOR", "UPPERCASE_SENTENCE_START",
]);
const PREPOSITION_RE = "(?:of|for|to|in|on|at|with|from|about|by)";
const CONTRACTION_RE = /^(could|should|would|must)(?: have|'ve)$/i;

function isSafeDualOption(original, options) {
  if (options.length !== 2) return false;
  const [first, second] = options;
  if (typeof first !== "string" || typeof second !== "string") return false;
  const firstModal = CONTRACTION_RE.exec(first);
  const secondModal = CONTRACTION_RE.exec(second);
  if (firstModal && secondModal &&
      firstModal[1].toLowerCase() === secondModal[1].toLowerCase() &&
      / have$/i.test(first) !== / have$/i.test(second)) {
    return true;
  }
  const phrase = new RegExp(`^([a-zA-Z]+) ${PREPOSITION_RE}$`, "i").exec(original);
  if (!phrase) return false;
  const head = phrase[1].toLowerCase();
  const a = first.toLowerCase();
  const b = second.toLowerCase();
  const preservesHead = a === head || new RegExp(`^${head} ${PREPOSITION_RE}$`, "i").test(a);
  return preservesHead && !b.startsWith(head + " ");
}

function matchesGrammarCandidate(start, end, original, change, grammarCandidates) {
  return grammarCandidates.some(item => {
    if (!item || typeof item.word !== "string" || typeof item.first !== "string") return false;
    if (item.start === start && item.end === end && item.word === original && item.first === change) {
      return true;
    }
    if (item.start >= start && item.end <= end) {
      const relStart = item.start - start;
      const relEnd = item.end - start;
      if (original.slice(relStart, relEnd) === item.word) {
        return original.slice(0, relStart) + item.first + original.slice(relEnd) === change;
      }
    }
    return false;
  });
}

// LanguageTool positions are UTF-16 offsets into Harper's output. Apply one
// unambiguous replacement per span, working backwards so offsets stay valid.
function combine(text, matches, spellingCandidates = [], grammarCandidates = [], customWords = []) {
  let output = text;
  let boundary = text.length;
  let ambiguous = false;
  let grammarPending = false;
  let tenseMismatch = false;
  const customSet = new Set(Array.isArray(customWords) ? customWords.map(w => String(w).toLowerCase()) : []);
  for (const {start,end,rule,category,options,commonWord} of [...matches].sort((a,b) => b.start-a.start)) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 ||
        start >= end || end > text.length || !Array.isArray(options)) return null;
    const original = text.slice(start,end);
    const token = text.slice(0,start).split(/\s/).at(-1) + original + text.slice(end).split(/\s/)[0];
    if (/[@#_\\/=\x60]|www\.|\w\.\w/.test(token.replace(/\b[ap]\.m\./gi, ""))) continue;
    if (rule === "PAST_TENSE_MISMATCH") {
      tenseMismatch = true;
      continue;
    }
    const spelling = rule === "MORFOLOGIK_RULE_EN_US";
    if (spelling && customSet.has(original.toLowerCase())) continue;
    const lower5 = spelling && /^[a-z]{5,}$/.test(original);
    const titleStart = spelling && !lower5 && isSentenceStart(text, start) && /^[A-Z][a-z]{4,}$/.test(original);
    const short4 = spelling && !lower5 && !titleStart && /^[a-z]{4}$/.test(original);
    if (spelling && !lower5 && !titleStart && !short4) continue;
    const activeNonSpelling = !spelling && (
      ACTIVE_CATEGORIES.has(category) || category === "TYPOS" || EXPLICIT_RULES.has(rule)
    );
    if (!spelling && !activeNonSpelling) continue;
    if (end > boundary) return null;
    const [change] = options;
    if (titleStart) {
      const agreed = commonWord === true && closeSpelling(original, change) &&
        spellingCandidates.some(item => item.sentenceStart === true && item.start === start && item.word === original && item.first === change);
      if (!agreed || typeof change !== "string" || !/^[A-Z][a-z]{4,}$/.test(change)) continue;
    } else if (short4) {
      const agreed = typeof change === "string" && /^[a-z]{4}$/.test(change) &&
        isAdjacentTransposition(original, change) &&
        spellingCandidates.some(item => !item.sentenceStart && item.start === start && item.word === original && item.first === change);
      if (!agreed) continue;
    } else {
      const agreeSpelling = lower5 && options.length > 1 && closeSpelling(original, change) &&
        spellingCandidates.some(item => !item.sentenceStart && item.start === start && item.word === original && item.first === change);
      const agreeGrammar = !spelling && options.length > 1 &&
        matchesGrammarCandidate(start, end, original, change, grammarCandidates);
      const dualSafe = !spelling && isSafeDualOption(original, options);
      const singleCloseSpelling = !spelling || !lower5 || options.length !== 1 ||
        closeSpelling(original, change) || original.toLowerCase() === change.toLowerCase();
      if ((options.length !== 1 && !agreeSpelling && !agreeGrammar && !dualSafe) ||
          !singleCloseSpelling ||
          typeof change !== "string" || !change.trim() ||
          !/^[a-zA-Z0-9'’ ,.:-]+$/.test(change) || !/^[a-zA-Z0-9'’ ,.:-]+$/.test(original)) {
        ambiguous = true;
        if (activeNonSpelling) grammarPending = true;
        continue;
      }
    }
    output = output.slice(0,start) + change + output.slice(end);
    boundary = start;
  }
  const result = {text:output, ambiguous};
  if (grammarPending) result.grammarPending = true;
  if (tenseMismatch) result.tenseMismatch = true;
  return result;
}

module.exports = {createLanguageTool, combine};
