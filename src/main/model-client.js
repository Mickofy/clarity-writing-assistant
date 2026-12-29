const { buildWritingPrompt } = require("./writing-prompt.cjs");
const { readResponseJson } = require("./response-json");

function estimateCost(connection, usage) {
  const { inputRate, outputRate } = connection;
  if (![inputRate, outputRate].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) return undefined;
  const anthropic = connection.provider === "anthropic";
  const input = anthropic ? usage?.input_tokens : usage?.prompt_tokens;
  const output = anthropic ? usage?.output_tokens : usage?.completion_tokens;
  if (![input, output].every(value => Number.isSafeInteger(value) && value >= 0)) return undefined;
  // Anthropic reports cache tokens separately. Apply the standard input rate as an estimate.
  const cached = anthropic ? [usage.cache_read_input_tokens, usage.cache_creation_input_tokens] : [];
  if (!cached.every(value => value == null || (Number.isSafeInteger(value) && value >= 0))) return undefined;
  const totalInput = input + cached.reduce((sum, value) => sum + (value ?? 0), 0);
  const estimate = (totalInput * inputRate + output * outputRate) / 1000000;
  return Number.isFinite(estimate) ? estimate : undefined;
}

function writingMessages(body) {
  const reply = body.mode === "client_reply";
  const prompt = buildWritingPrompt({
    ...body,
    text: reply ? body.context : body.text,
    context: reply ? "" : body.context,
  });
  const format = body.mode === "understand"
    ? "Return one JSON object without Markdown fences with contentType, simpleMeaning, breakdownLabel, keyPoints, actionNeeded, unfamiliarTerms, and ambiguityNote."
    : body.mode === "express"
      ? "Return one JSON object without Markdown fences with text, intentSummary, needsClarification, and clarificationQuestion."
      : "Return only the final text.";
  return [
    { role: "system", content: prompt.instructions + "\n\n" + format },
    { role: "user", content: prompt.input },
  ];
}

function parseWritingResult(mode, content) {
  if (mode === "client_reply" || mode === "grammar") return { text: content };

  const json = /^```(?:json)?\s*\n([\s\S]+)\n```$/iu.exec(content)?.[1] || content;
  let result;
  try {
    result = JSON.parse(json);
  } catch {
    // Express can display a plain-text draft from a model without reliable JSON output.
    return mode === "express" && !/^(?:\{|\[|```)/u.test(content) ? { text: content } : null;
  }

  if (mode === "understand") {
    return typeof result?.simpleMeaning === "string" && result.simpleMeaning.trim() ? result : null;
  }

  const text = typeof result?.text === "string" ? result.text.trim() : "";
  const clarificationQuestion = typeof result?.clarificationQuestion === "string" ? result.clarificationQuestion.trim() : "";
  const needsClarification = result?.needsClarification === true;
  if (!text && !needsClarification) return null;
  return {
    text,
    intentSummary: typeof result?.intentSummary === "string" ? result.intentSummary : "",
    needsClarification,
    clarificationQuestion,
  };
}

async function requestCustomModel(connection, body, signal, fetchImpl) {
  if (!["grammar", "express", "understand", "client_reply"].includes(body.mode)) {
    return { ok: false, error: "Invalid writing mode." };
  }

  const messages = writingMessages(body);
  const anthropic = connection.provider === "anthropic";
  const response = await fetchImpl(connection.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(connection.apiKey && (anthropic ? { "x-api-key": connection.apiKey } : { Authorization: `Bearer ${connection.apiKey}` })),
      ...(anthropic && { "anthropic-version": "2023-06-01" }),
    },
    body: JSON.stringify(anthropic
      ? { model: connection.model, max_tokens: 4000, system: messages[0].content, messages: [messages[1]] }
      : { model: connection.model, messages }),
    // Keep the API key and writing on the endpoint the user configured.
    redirect: "manual",
    signal,
  });

  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: "The custom model rejected the request. Check the API key and model access in Settings." };
    }
    if (response.status === 400 || response.status === 404 || response.status === 405 || response.status === 422) {
      return { ok: false, error: "The custom model could not process the request. Check the model name and provider settings." };
    }
    if (response.status === 429) {
      return { ok: false, error: "The custom model is rate limited or out of quota. Try again or check your provider." };
    }
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, error: "The custom model URL redirects. Enter the final Chat Completions URL in Settings." };
    }
    return { ok: false, error: "The custom model is unavailable. Try again shortly." };
  }

  let data;
  try {
    data = await readResponseJson(response);
  } catch (error) {
    if (signal.aborted) throw error;
    return { ok: false, error: "The custom model did not return a Chat Completions response." };
  }
  const estimatedUsd = estimateCost(connection, data?.usage);
  const cost = estimatedUsd === undefined ? {} : { estimatedUsd };
  if (anthropic) {
    if (data?.stop_reason !== "end_turn") return { ok: false, error: "The custom model did not complete the writing request." };
    const content = Array.isArray(data.content) ? data.content.filter((item) => item.type === "text").map((item) => item.text).join("").trim() : "";
    const result = content && content.length <= 50000 ? parseWritingResult(body.mode, content) : null;
    return result ? { ok: true, mode: body.mode, result, ...cost } : { ok: false, error: "The custom model returned an unusable result. Try again or choose another model." };
  }
  const choice = data?.choices?.[0];
  if (choice?.message?.refusal || ["content_filter", "length", "tool_calls", "function_call"].includes(choice?.finish_reason)) {
    return { ok: false, error: "The custom model did not complete the writing request." };
  }
  const content = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
  const result = content && content.length <= 50000 ? parseWritingResult(body.mode, content) : null;
  return result
    ? { ok: true, mode: body.mode, result, ...cost }
    : { ok: false, error: "The custom model returned an unusable result. Try again or choose another model." };
}

module.exports = { requestCustomModel };
