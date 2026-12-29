const assert = require("node:assert/strict");
const test = require("node:test");
const {
  normalizeUnderstandResult,
  formatUnderstandPlainText,
} = require("../src/renderer/understand-format");

test("normalizes instructions with ordered steps and action heading", () => {
  const raw = {
    contentType: "instructions",
    simpleMeaning: "  Back up the file before editing.  ",
    breakdownLabel: "steps",
    keyPoints: ["  Copy config.json  ", "", "Edit the copy", "Restart the app"],
    actionNeeded: "Verify the app starts cleanly.",
    unfamiliarTerms: [
      { term: "config.json", meaning: "Configuration file." },
      { term: "", meaning: "Ignored" },
    ],
    ambiguityNote: "Doesn't say which folder.",
  };

  const normalized = normalizeUnderstandResult(raw);
  assert.equal(normalized.typeLabel, "Instructions");
  assert.equal(normalized.simpleMeaning, "Back up the file before editing.");
  assert.equal(normalized.breakdownLabel, "steps");
  assert.equal(normalized.breakdownHeading, "Step-by-step");
  assert.equal(normalized.ordered, true);
  assert.deepEqual(normalized.keyPoints, ["Copy config.json", "Edit the copy", "Restart the app"]);
  assert.equal(normalized.actionLabel, "What you need to do");
  assert.equal(normalized.actionNeeded, "Verify the app starts cleanly.");
  assert.equal(normalized.unfamiliarTerms.length, 1);

  const plain = formatUnderstandPlainText(raw);
  assert.ok(plain.includes("Step-by-step:\n1. Copy config.json\n2. Edit the copy\n3. Restart the app"));
  assert.ok(plain.includes("What you need to do:\nVerify the app starts cleanly."));
  assert.ok(plain.includes("Useful terms:\n- config.json: Configuration file."));
  assert.ok(plain.includes("May be unclear:\nDoesn't say which folder."));
});

test("normalizes policy rules, paragraph key_points, and term without redundant breakdown", () => {
  const policy = normalizeUnderstandResult({
    contentType: "policy",
    simpleMeaning: "Refunds are allowed within 14 days.",
    breakdownLabel: "invalid_label",
    keyPoints: ["Unused items only", "Keep the receipt"],
    actionNeeded: "Keep proof of purchase.",
  });
  assert.equal(policy.breakdownLabel, "rules");
  assert.equal(policy.breakdownHeading, "Key rules & conditions");
  assert.equal(policy.ordered, false);
  assert.equal(policy.actionLabel, "What this means for you");
  assert.ok(formatUnderstandPlainText(policy).includes("Key rules & conditions:\n- Unused items only\n- Keep the receipt"));

  const paragraph = normalizeUnderstandResult({
    contentType: "paragraph",
    simpleMeaning: "Summary.",
    keyPoints: ["Point A", "Point B"],
  });
  assert.equal(paragraph.breakdownLabel, "key_points");
  assert.equal(paragraph.ordered, false);
  assert.equal(paragraph.actionNeeded, "");

  const term = normalizeUnderstandResult({
    contentType: "term",
    simpleMeaning: "Short-term memory for a program.",
    breakdownLabel: "steps",
    keyPoints: [],
    actionNeeded: "",
    unfamiliarTerms: [],
  });
  assert.equal(term.breakdownLabel, "");
  assert.equal(term.breakdownHeading, "");
  assert.equal(term.typeLabel, "Term");
  assert.equal(formatUnderstandPlainText(term), "Short-term memory for a program.");
});

test("supports legacy whatTheyWant payload and caps unfamiliarTerms at 5", () => {
  const legacy = normalizeUnderstandResult({
    simpleMeaning: "Please send the report.",
    whatTheyWant: "Wants the report today.",
    unfamiliarTerms: Array.from({ length: 7 }, (_, i) => ({
      term: `T${i + 1}`,
      meaning: `M${i + 1}`,
    })),
  });
  assert.equal(legacy.contentType, "");
  assert.equal(legacy.typeLabel, "");
  assert.equal(legacy.actionLabel, "Takeaway / action");
  assert.equal(legacy.actionNeeded, "Wants the report today.");
  assert.equal(legacy.unfamiliarTerms.length, 5);
});
