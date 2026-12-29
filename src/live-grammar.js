// Shared by the draft editor and the Windows field session. Only one request
// runs at a time. A newer edit invalidates even an identical earlier snapshot.
function createLiveGrammar(check, render, preferences = () => ({})) {
  let revision = 0;
  let timer;
  let running = false;
  let queued;

  function reset() {
    revision++;
    clearTimeout(timer);
    queued = null;
    render({ status: "idle" });
  }

  async function run() {
    if (running || !queued) return;
    const job = queued;
    queued = null;
    running = true;
    render({ status: "checking" });
    try {
      const response = await check(job.text, () => job.id === revision);
      if (job.id !== revision) return;
      const result = response?.result?.text;
      if (!response?.ok || typeof result !== "string" || !result.trim()) {
        throw new Error("No correction");
      }
      const local = response.local === true;
      const partial = response.partial === true;
      const replacement = result.trim();
      if (replacement === job.text) {
        render({ status: "clean", local, partial });
      } else if (replacement.length - job.text.length + job.value.length > job.limit) {
        render({ status: "tooLong" });
      } else {
        const spellingWords = Array.isArray(response.spellingWords) && response.spellingWords.length
          ? { spellingWords: response.spellingWords } : {};
        render({ ...job, status: "suggestion", local, partial, replacement, ...spellingWords });
      }
    } catch {
      if (job.id === revision) render({ status: "error" });
    } finally {
      running = false;
      run();
    }
  }

  function edit(value, caret = value.length, limit = 12000) {
    reset();
    // Check the paragraph at the edit, including the line just completed
    // with Enter. Never submit the rest of the document for context.
    let position = caret;
    if (value[position - 1] === "\n") {
      position--;
      if (value[position - 1] === "\r") position--;
    } else if (/[\r\u2028\u2029]/.test(value[position - 1])) position--;
    const breaks = /[\r\n\u2028\u2029]/;
    let start = position, end = position;
    while (start > 0 && !breaks.test(value[start - 1])) start--;
    while (end < value.length && !breaks.test(value[end])) end++;
    const line = value.slice(start, end);
    const text = line.trim();
    if (!/\p{L}/u.test(text)) return;
    if (text.length > 2000) return render({ status: "tooLong" });
    const offset = start + line.length - line.trimStart().length;
    const job = { id: revision, value, text, offset, limit };
    const complete = /(?:[.!?]["'”’)]*[ \t]*|\n)$/u.test(value.slice(0, caret));
    const {slow, finished} = preferences();
    if (finished && !complete) return;
    timer = setTimeout(() => {
      queued = job;
      run();
    }, slow ? 3000 : complete ? 450 : 1500);
  }
  return { edit, reset };
}

if (typeof module !== "undefined") module.exports = { createLiveGrammar };
