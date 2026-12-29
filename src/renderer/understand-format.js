const CONTENT_TYPE_LABELS = {
  term: "Term",
  sentence: "Sentence",
  paragraph: "Paragraph",
  message: "Message",
  instructions: "Instructions",
  technical: "Technical",
  policy: "Policy",
};

const BREAKDOWN_LABELS = {
  steps: "Step-by-step",
  key_points: "Key points",
  rules: "Key rules & conditions",
  details: "Breakdown",
};

const ACTION_LABELS = {
  message: "What they want",
  instructions: "What you need to do",
  technical: "Next step / impact",
  policy: "What this means for you",
  default: "Takeaway / action",
};

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeUnderstandResult(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const rawType = cleanString(source.contentType);
  const contentType = Object.prototype.hasOwnProperty.call(CONTENT_TYPE_LABELS, rawType)
    ? rawType
    : "";
  const typeLabel = contentType ? CONTENT_TYPE_LABELS[contentType] : "";
  const simpleMeaning = cleanString(source.simpleMeaning) || "No explanation returned.";

  const keyPoints = Array.isArray(source.keyPoints)
    ? source.keyPoints.map(cleanString).filter(Boolean).slice(0, 10)
    : [];

  let breakdownLabel = "";
  let breakdownHeading = "";
  let ordered = false;
  if (keyPoints.length > 0) {
    const rawLabel = cleanString(source.breakdownLabel);
    if (Object.prototype.hasOwnProperty.call(BREAKDOWN_LABELS, rawLabel)) {
      breakdownLabel = rawLabel;
    } else if (contentType === "instructions") {
      breakdownLabel = "steps";
    } else if (contentType === "policy") {
      breakdownLabel = "rules";
    } else {
      breakdownLabel = "key_points";
    }
    breakdownHeading = BREAKDOWN_LABELS[breakdownLabel];
    ordered = breakdownLabel === "steps";
  }

  const actionNeeded = cleanString(source.actionNeeded) || cleanString(source.whatTheyWant);
  const actionLabel = contentType && Object.prototype.hasOwnProperty.call(ACTION_LABELS, contentType)
    ? ACTION_LABELS[contentType]
    : ACTION_LABELS.default;

  const unfamiliarTerms = Array.isArray(source.unfamiliarTerms)
    ? source.unfamiliarTerms
        .map((item) => ({
          term: cleanString(item?.term),
          meaning: cleanString(item?.meaning),
        }))
        .filter((item) => item.term && item.meaning)
        .slice(0, 5)
    : [];

  const ambiguityNote = cleanString(source.ambiguityNote);

  return {
    contentType,
    typeLabel,
    simpleMeaning,
    breakdownLabel,
    breakdownHeading,
    ordered,
    keyPoints,
    actionNeeded,
    actionLabel,
    unfamiliarTerms,
    ambiguityNote,
  };
}

function formatUnderstandPlainText(raw) {
  const data = normalizeUnderstandResult(raw);
  const sections = [data.simpleMeaning];

  if (data.keyPoints.length > 0) {
    const lines = data.keyPoints.map((point, index) =>
      data.ordered ? `${index + 1}. ${point}` : `- ${point}`
    );
    sections.push(`${data.breakdownHeading}:\n${lines.join("\n")}`);
  }

  if (data.actionNeeded) {
    sections.push(`${data.actionLabel}:\n${data.actionNeeded}`);
  }

  if (data.unfamiliarTerms.length > 0) {
    const termLines = data.unfamiliarTerms.map((item) => `- ${item.term}: ${item.meaning}`);
    sections.push(`Useful terms:\n${termLines.join("\n")}`);
  }

  if (data.ambiguityNote) {
    sections.push(`May be unclear:\n${data.ambiguityNote}`);
  }

  return sections.join("\n\n");
}

function renderCompactUnderstand(container, raw) {
  if (!container) return;
  const doc = container.ownerDocument;
  const data = normalizeUnderstandResult(raw);
  container.replaceChildren();

  const root = doc.createElement("div");
  root.className = "understand-view";

  const meaningSection = doc.createElement("div");
  meaningSection.className = "u-section";
  const meaningText = doc.createElement("p");
  meaningText.className = "u-meaning";
  meaningText.textContent = data.simpleMeaning;
  meaningSection.appendChild(meaningText);
  root.appendChild(meaningSection);

  if (data.keyPoints.length > 0) {
    const section = doc.createElement("div");
    section.className = "u-section";
    const heading = doc.createElement("div");
    heading.className = "u-label";
    heading.textContent = data.breakdownHeading;
    const list = doc.createElement(data.ordered ? "ol" : "ul");
    list.className = "u-list";
    for (const point of data.keyPoints) {
      const li = doc.createElement("li");
      li.textContent = point;
      list.appendChild(li);
    }
    section.append(heading, list);
    root.appendChild(section);
  }

  if (data.actionNeeded) {
    const section = doc.createElement("div");
    section.className = "u-section";
    const heading = doc.createElement("div");
    heading.className = "u-label";
    heading.textContent = data.actionLabel;
    const text = doc.createElement("p");
    text.className = "u-text";
    text.textContent = data.actionNeeded;
    section.append(heading, text);
    root.appendChild(section);
  }

  if (data.unfamiliarTerms.length > 0) {
    const section = doc.createElement("div");
    section.className = "u-section";
    const heading = doc.createElement("div");
    heading.className = "u-label";
    heading.textContent = "Useful terms";
    const list = doc.createElement("div");
    list.className = "u-terms";
    for (const item of data.unfamiliarTerms) {
      const row = doc.createElement("div");
      row.className = "u-term";
      const term = doc.createElement("strong");
      term.textContent = item.term;
      const meaning = doc.createElement("span");
      meaning.textContent = item.meaning;
      row.append(term, meaning);
      list.appendChild(row);
    }
    section.append(heading, list);
    root.appendChild(section);
  }

  if (data.ambiguityNote) {
    const section = doc.createElement("div");
    section.className = "u-section u-note";
    const heading = doc.createElement("div");
    heading.className = "u-label";
    heading.textContent = "May be unclear";
    const text = doc.createElement("p");
    text.className = "u-text";
    text.textContent = data.ambiguityNote;
    section.append(heading, text);
    root.appendChild(section);
  }

  container.appendChild(root);
}

if (typeof module !== "undefined") {
  module.exports = {
    CONTENT_TYPE_LABELS,
    BREAKDOWN_LABELS,
    ACTION_LABELS,
    normalizeUnderstandResult,
    formatUnderstandPlainText,
    renderCompactUnderstand,
  };
}
