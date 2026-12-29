// Local writing helpers. No storage or network access.
const agreement = {
  we: {was:"were", is:"are", has:"have", does:"do"},
  they: {was:"were", is:"are", has:"have", does:"do"},
  you: {was:"were", is:"are", has:"have", does:"do"},
  i: {is:"am", are:"am", has:"have", does:"do"},
  he: {are:"is", have:"has", do:"does"},
  she: {are:"is", have:"has", do:"does"},
  it: {are:"is", have:"has", do:"does"},
};

function learningInsights(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!entry?.before || !entry.after) continue;
    const seen = new Set();
    function record(title, tip, from, to) {
      if (seen.has(title)) return;
      seen.add(title);
      if (!groups.has(title)) groups.set(title, {title, tip, from, to, count:0});
      groups.get(title).count++;
    }
    const words = text => text.replaceAll("’", "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*|[.!?,;:]/gu) || [];
    const before = words(entry.before);
    const after = words(entry.after);
    if (after.length === before.length + 1 && /[.!?]/.test(after.at(-1)) &&
        before.length && !/[.!?,;:]/.test(before.at(-1))) {
      const end = after.pop();
      if (before.at(-1).toLowerCase() === after.at(-1).toLowerCase()) {
        record("Sentence endings", "End a complete sentence with a period, a question mark or an exclamation point.", before.at(-1), after.at(-1) + end);
      }
    }
    // Avoid assigning a rule to words shifted by a larger rewrite.
    if (before.length !== after.length) continue;
    for (let i = 0; i < before.length; i++) {
      const from = before[i], to = after[i];
      if (from === to) continue;
      const a = from.toLowerCase(), b = to.toLowerCase();
      if (from === "i" && to === "I") {
        record("Capital I", "Capitalize the pronoun “I” wherever it appears in a sentence.", from, to);
      } else if (a === b && /^[a-z]/.test(from) && /^[A-Z]/.test(to) &&
          (!i || /[.!?]/.test(before[i-1]))) {
        record("Sentence capitals", "Start a new sentence with a capital letter.", from, to);
      } else if (a === b.replace("'", "") && /'(?:m|re|s|ve|ll|d|t)$/.test(b)) {
        record("Apostrophes", "In contractions, an apostrophe marks missing letters. In possessives, it can show ownership.", from, to);
      } else if (i && before[i-1].toLowerCase() === after[i-1].toLowerCase()) {
        const subject = before[i-1].toLowerCase();
        if (agreement[subject]?.[a] === b) {
          record("Subject and verb agreement", "Match the verb to its subject. Compare “we were” with “she was” and “they are” with “he is.”",
            before[i-1] + " " + from, after[i-1] + " " + to);
        }
      }
      if (/^(a|an)$/.test(a) && /^(a|an)$/.test(b) && a !== b && before[i+1] &&
          before[i+1] === after[i+1]) {
        record("A or an", "Use “an” before a vowel sound and “a” before a consonant sound. Listen to the sound in “an hour” and “a user”.",
          from + " " + before[i+1], to + " " + after[i+1]);
      } else if (/^(in|on|at|to|for|of|from|with|about|by|since|into|than)$/.test(a) &&
          /^(in|on|at|to|for|of|from|with|about|by|since|into|than)$/.test(b) && a !== b) {
        record("Prepositions", "Choose prepositions by time, place, or the verb or adjective they follow (for example, “on Monday”, “in 1995”, “at 7:00 AM”, “proud of”).",
          from, to);
      }
    }
  }
  return [...groups.values()].sort((a,b) => b.count - a.count);
}

if (typeof module !== "undefined") module.exports = {learningInsights};
