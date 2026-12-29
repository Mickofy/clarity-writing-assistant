const byId = id => document.getElementById(id);
const api = window.writingAssistant;
let period = 7;
let selectedDayKey = null;
let reviewVersion = 0;
let clearTimer;
let installProgress = "";

function formatEstimatedCost(cost) {
  if (cost > 0 && cost < 0.000001) return "<$0.000001";
  return "$" + cost.toFixed(cost > 0 && cost < 0.01 ? 6 : 2);
}

function showActivityWarning(message) {
  const warning = byId("activityWarning");
  warning.textContent = message;
  warning.hidden = !message;
  views[["log","review"].includes(currentView) ? currentView : "dashboard"].append(warning);
}

async function refreshActivity() {
  const {days, warning, languageTool, patterns = []} = await api.activity();
  byId("patternStatus").textContent = patterns.length ? "Learned patterns" : "No patterns learned yet";
  byId("forgetPatterns").hidden = !patterns.length;
  byId("patternList").replaceChildren(...patterns.map(({label,count}) => {
    const row = document.createElement("div");
    row.textContent = label + " · " + count + (count === 1 ? " example" : " examples");
    return row;
  }));
  if (languageTool !== "installing") installProgress = "";
  byId("localEngines").dataset.engineStatus = {
    ready: "Harper + LanguageTool",
    starting: "Harper · LanguageTool is starting…",
    installing: installProgress || "Installing local grammar…",
    idle: "LanguageTool starts with the floating bar",
    missing: "Harper only · LanguageTool not installed",
    failed: "Harper only · Engine stopped",
  }[languageTool] || "Harper";
  updateLocalEngineLabel();
  const restartBtn = byId("restartEngineBtn");
  const installBtn = byId("installEngineBtn");
  if (restartBtn) restartBtn.hidden = languageTool !== "failed";
  if (installBtn) {
    installBtn.hidden = languageTool !== "missing";
    installBtn.disabled = languageTool === "installing";
  }
  if (warning) showActivityWarning(warning);
  const series = Array.from({length:period}, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i - period + 1);
    const key = [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n => String(n).padStart(2,"0")).join("-");
    return {date, requests:0, ...days[key]};
  });
  const sum = key => series.reduce((total, day) => total + (day[key] || 0), 0);
  const total = sum("requests");
  const known = total === sum("priced");
  const priced = sum("priced");
  const cost = sum("usd");
  const local = sum("local");
  byId("requestsTotal").textContent = total.toLocaleString();
  byId("liveTotal").textContent = sum("live").toLocaleString();
  byId("acceptedTotal").textContent = sum("accepted").toLocaleString();
  const amount = formatEstimatedCost(cost);
  byId("costLabel").textContent = !known && priced ? "Partial estimated cost" : "Estimated cost";
  byId("costTotal").textContent = known || priced ? amount : "—";
  byId("costSummary").title = known ? "Estimated cost for all requests in this period." :
    priced ? `Partial estimate for ${priced} of ${total} requests. Other requests have no pricing data.` :
      "No pricing data is available for requests in this period.";
  byId("localChecks").textContent = local.toLocaleString();
  byId("localCheckLabel").textContent = local === 1 ? "local check" : "local checks";
  byId("costNote").hidden = known;
  byId("costNote").textContent = `${priced.toLocaleString()} of ${total.toLocaleString()} ${total === 1 ? "request" : "requests"} priced`;
  const plot = byId("plot");
  const max = Math.max(1, ...series.map(day => day.requests));
  const focus = [...plot.children].indexOf(document.activeElement);
  plot.replaceChildren();
  const today = series.at(-1);
  const dateLabel = day => (day === today ? "Today, " : "") +
    day.date.toLocaleDateString("en-US", {month:"short",day:"numeric"});
  const requestLabel = day => day.requests === 1 ? "request" : "requests";
  const showDay = day => {
    byId("chartDayStats").hidden = !day;
    byId("chartEmpty").hidden = Boolean(day);
    if (!day) return;
    byId("chartDay").textContent = dateLabel(day);
    byId("chartRequests").textContent = day.requests.toLocaleString();
    byId("chartRequestLabel").textContent = requestLabel(day);
    byId("chartLive").textContent = (day.live || 0).toLocaleString();
  };
  const reset = () => showDay(total ? series.find(day => {
    const d = day.date;
    return [d.getFullYear(), d.getMonth()+1, d.getDate()].map(n => String(n).padStart(2,"0")).join("-") === selectedDayKey;
  }) || today : null);
  reset();
  for (const [index, day] of series.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    const dayKey = [day.date.getFullYear(), day.date.getMonth()+1, day.date.getDate()].map(n => String(n).padStart(2,"0")).join("-");
    button.setAttribute("aria-pressed", String(dayKey === selectedDayKey || (!selectedDayKey && day === today && total > 0)));
    button.setAttribute("aria-label", `${dateLabel(day)}, ${day.requests.toLocaleString()} ${requestLabel(day)}, ${(day.live || 0).toLocaleString()} live`);
    const bar = document.createElement("i");
    bar.style.height = Math.max(2, (period === 7 ? 95 : 112) * day.requests / max) + "px";
    if (!day.requests) bar.className = "zero";
    const label = document.createElement("span");
    label.textContent = period === 7 ? day.date.toLocaleDateString("en-US",{weekday:"short"}) :
      index % 5 === 0 || index === 29 ? day.date.getDate() : "";
    if (period === 7 && day.requests) {
      const number = document.createElement("small");
      number.textContent = day.requests.toLocaleString();
      button.append(number);
    }
    button.append(bar, label);
    button.onfocus = button.onmouseenter = () => showDay(day);
    button.onclick = () => {
      selectedDayKey = dayKey;
      for (const other of plot.children) other.setAttribute("aria-pressed", String(other === button));
      showDay(day);
    };
    button.onblur = button.onmouseleave = reset;
    plot.append(button);
  }
  plot.children[focus]?.focus();
}

byId("costNote").addEventListener("click", () => {
  const help = byId("activityHelp");
  help.open = true;
  help.querySelector("summary").focus();
});

document.addEventListener("click", event => {
  const help = byId("activityHelp");
  if (help.open && !help.contains(event.target) && !byId("costNote").contains(event.target)) help.open = false;
});
byId("activityHelp").addEventListener("keydown", event => {
  const help = byId("activityHelp");
  if (event.key === "Escape" && help.open) {
    help.open = false;
    help.querySelector("summary").focus();
    event.stopPropagation();
  }
});

for (const button of document.querySelectorAll("[data-days]")) {
  button.onclick = () => {
    period = Number(button.dataset.days);
    selectedDayKey = null;
    for (const b of button.parentElement.children) b.setAttribute("aria-pressed", String(b === button));
    refreshActivity();
  };
}

function leaveReview() {
  openDashboard();
  byId("openReview").focus();
}

function resetClear() {
  clearTimeout(clearTimer);
  clearTimer = null;
  byId("clearReview").textContent = "Clear history";
}

function renderInsights(entries) {
  const list = byId("insightList");
  const insights = learningInsights(entries);
  const expanded = new Set([...list.querySelectorAll("details[open]")].map(row => row.dataset.rule));
  const initial = !list.children.length;
  list.replaceChildren();
  if (!insights.length) {
    list.textContent = entries.length
      ? "No familiar patterns yet. Clarity looks for changes in verb agreement, articles, capitals, apostrophes and punctuation."
      : "As you save corrections, common patterns and practice tips will appear here.";
  }
  for (const item of insights) {
    const row = document.createElement("details");
    row.dataset.rule = item.title;
    row.open = initial ? !list.children.length : expanded.has(item.title);
    const summary = document.createElement("summary");
    const count = document.createElement("span");
    count.textContent = item.count + (item.count === 1 ? " correction" : " corrections");
    summary.append(item.title, count);
    const example = document.createElement("div");
    const corrected = document.createElement("strong");
    corrected.textContent = item.to;
    example.append(item.from, "  →  ", corrected);
    const tip = document.createElement("p");
    tip.textContent = item.tip;
    row.append(summary, example, tip);
    list.append(row);
  }
}

async function renderReview(clear = false) {
  const version = ++reviewVersion;
  const entries = await api.review(clear);
  if (version !== reviewVersion || currentView !== "review") return;
  renderInsights(entries);
  const list = byId("reviewList");
  list.replaceChildren();
  byId("clearReview").hidden = !entries.length;
  if (!entries.length) list.textContent = "With saving enabled, accept a live suggestion or copy a Grammar Only result to compare the wording here.";
  for (const entry of entries) {
    const row = document.createElement("article");
    list.append(row);
    if (!entry) {
      row.textContent = "This entry could not be decrypted.";
      continue;
    }
    const date = document.createElement("time");
    date.textContent = new Date(entry.time).toLocaleString();
    const before = document.createElement("p");
    const after = document.createElement("p");
    before.textContent = entry.before;
    showCorrection(after, entry.before, entry.after);
    row.append(date, before, after);
  }
}

function openReviewPage() {
  if (currentView === "loading") writingRequestId++;
  showView("review");
  byId("reviewBack").focus();
  resetClear();
  renderReview();
}

byId("reviewBack").onclick = leaveReview;
byId("openReview").onclick = openReviewPage;
byId("clearReview").onclick = () => {
  if (clearTimer) {
    resetClear();
    renderReview(true);
  } else {
    byId("clearReview").textContent = "Confirm deletion";
    clearTimer = setTimeout(resetClear, 4000);
  }
};
api.onActivity(() => {
  refreshActivity();
  if (currentView === "review") renderReview();
  if (currentView === "log") renderLog();
});
window.addEventListener("focus", refreshActivity);
setInterval(() => {
  if (!document.hidden && currentView === "dashboard") refreshActivity();
}, 60000);
refreshActivity();

const logReasons = {
  spelling:"Multiple spelling suggestions",
  unknownWord:"Unresolved spelling",
  rule:"Grammar rule needs review",
  choices:"No single grammar fix",
  unsafeEdit:"Conflicting or unsafe edits",
  context:"Tense or verb pattern",
  long:"Over 120 words",
  length:"Over 14 words",
  sentences:"Multiple sentences",
  ltUnavailable:"LanguageTool unavailable",
  ltChoices:"LanguageTool was uncertain",
  verification:"Local verification failed",
  harperUnavailable:"Harper unavailable",
  unresolved:"Unresolved local check",
  direct:"Requested an AI writing tool",
  aiOnly:"AI-only grammar check",
  draftAI:"In-app live grammar escalated to AI",
  floatingExpress:"Floating Express Clearly",
  floatingReply:"Floating Client Reply",
  floatingUnderstand:"Floating Understand",
};
const logSources = {
  floating:"Floating assistant", draft:"Write", grammar:"Grammar Only",
  express:"Express Clearly", understand:"Understand This", client_reply:"Client Reply", writing:"Writing Tools",
};
const logOutcomes = {
  pending:"Checking…", completed:"Completed", changed:"Edit suggested",
  unchanged:"Unchanged", failed:"Failed", interrupted:"Interrupted",
};
let logVersion = 0;
let logClearTimer;

async function renderLog(clear = false) {
  const version = ++logVersion;
  const records = await api.requestLog(clear);
  if (version !== logVersion || currentView !== "log") return;
  const counts = new Map();
  for (const record of records) {
    for (const key of record.reasons) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const filter = byId("reasonFilter");
  const selected = filter.value;
  filter.replaceChildren(new Option("All reasons", ""));
  for (const [key,count] of [...counts].sort((a,b) => b[1] - a[1])) {
    filter.add(new Option(logReasons[key] + " (" + count + ")", key));
  }
  if (counts.has(selected)) filter.value = selected;
  const unchanged = byId("unchangedOnly").checked;
  const shown = records.filter(row => (!filter.value || row.reasons.includes(filter.value))
    && (!unchanged || row.outcome === "unchanged"));
  const list = byId("logList");
  list.replaceChildren();
  byId("clearLog").hidden = !records.length;
  byId("logCount").textContent = records.length
    ? "Showing " + shown.length + " of " + records.length + " recent requests · Newest first"
    : "No requests logged yet. New AI requests will appear here.";
  if (records.length && !shown.length) list.textContent = "No requests match these filters.";
  for (const record of shown) {
    const row = document.createElement("article");
    const heading = document.createElement("header");
    const time = document.createElement("time");
    time.textContent = new Date(record.time).toLocaleString();
    heading.append(logSources[record.source] + " · " + logOutcomes[record.outcome], time);
    const input = document.createElement("p");
    input.textContent = record.text || (record.locked ? "Request text unavailable" : "Text saving was off");
    if (!record.text) input.className = "unsaved";
    const why = document.createElement("small");
    why.textContent = record.reasons.map(key => logReasons[key]).join(" · ");
    row.append(heading, input, why);
    list.append(row);
  }
}

function resetLogClear() {
  clearTimeout(logClearTimer);
  logClearTimer = null;
  byId("clearLog").textContent = "Clear log";
}
function leaveLog() {
  openDashboard();
  byId("openLog").focus();
}
byId("openLog").onclick = () => {
  showView("log");
  byId("logBack").focus();
  resetLogClear();
  byId("reasonFilter").value = "";
  byId("unchangedOnly").checked = false;
  renderLog();
};
byId("logBack").onclick = leaveLog;
byId("reasonFilter").onchange = byId("unchangedOnly").onchange = () => renderLog();
byId("clearLog").onclick = () => {
  if (logClearTimer) {
    resetLogClear();
    renderLog(true);
  } else {
    byId("clearLog").textContent = "Confirm deletion";
    logClearTimer = setTimeout(resetLogClear,4000);
  }
};

let forgetTimer;
byId("forgetPatterns").onclick = async () => {
  const button = byId("forgetPatterns");
  function reset() {
    clearTimeout(forgetTimer);
    forgetTimer = null;
    button.textContent = "Forget patterns";
  }
  if (!forgetTimer) {
    button.textContent = "Confirm deletion";
    forgetTimer = setTimeout(reset, 4000);
    return;
  }
  reset();
  await api.forgetPatterns();
  refreshActivity();
};

const restartEngineBtn = byId("restartEngineBtn");
if (restartEngineBtn) {
  restartEngineBtn.onclick = async () => {
    restartEngineBtn.disabled = true;
    try {
      await api.restartGrammarEngine?.();
    } finally {
      restartEngineBtn.disabled = false;
      refreshActivity();
    }
  };
}

const installEngineBtn = byId("installEngineBtn");
api.onGrammarInstallProgress?.((text) => {
  installProgress = text || "";
  if (text) {
    const el = byId("localEngines");
    if (el) el.textContent = text;
  }
});
if (installEngineBtn) {
  installEngineBtn.onclick = async () => {
    installEngineBtn.disabled = true;
    const err = byId("dashboardError");
    if (err) err.hidden = true;
    try {
      const result = await api.installGrammarEngine?.();
      if (result && !result.ok && err) {
        err.textContent = result.error || "Could not install local grammar files.";
        err.hidden = false;
      }
    } finally {
      installProgress = "";
      installEngineBtn.disabled = false;
      refreshActivity();
    }
  };
}

function renderDictionary(words = []) {
  const list = byId("dictList");
  if (!list) return;
  list.replaceChildren(...words.map(word => {
    const chip = document.createElement("span");
    chip.className = "dict-chip";
    const label = document.createElement("span");
    label.textContent = word;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove " + word);
    remove.onclick = async () => renderDictionary(await api.dictionary?.({ action: "remove", word }));
    chip.append(label, remove);
    return chip;
  }));
}

const dictForm = byId("dictForm");
const dictInput = byId("dictInput");
if (dictForm && dictInput) {
  dictForm.onsubmit = async (event) => {
    event.preventDefault();
    const word = dictInput.value.trim();
    if (!word) return;
    dictInput.value = "";
    renderDictionary(await api.dictionary?.({ action: "add", word }));
  };
  api.dictionary?.({ action: "list" }).then(renderDictionary);
}
