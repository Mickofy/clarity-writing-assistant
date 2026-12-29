// Keep Worker instructions aligned with direct model connections.
import writingPrompt from "../../src/main/writing-prompt.cjs";

const { MODES, buildWritingPrompt } = writingPrompt;

const SCHEMAS = {
  express: {
    type: "object",
    additionalProperties: false,
    properties: {
      intentSummary: { type: "string" },
      needsClarification: { type: "boolean" },
      clarificationQuestion: { type: "string" },
      text: { type: "string" },
    },
    required: [
      "intentSummary",
      "needsClarification",
      "clarificationQuestion",
      "text",
    ],
  },

  understand: {
    type: "object",
    additionalProperties: false,
    properties: {
      contentType: {
        type: "string",
        enum: [
          "term",
          "sentence",
          "paragraph",
          "message",
          "instructions",
          "technical",
          "policy",
        ],
      },
      simpleMeaning: { type: "string" },
      breakdownLabel: {
        type: "string",
        enum: ["", "steps", "key_points", "rules", "details"],
      },
      keyPoints: {
        type: "array",
        items: { type: "string" },
      },
      actionNeeded: { type: "string" },
      unfamiliarTerms: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            term: { type: "string" },
            meaning: { type: "string" },
          },
          required: ["term", "meaning"],
        },
      },
      ambiguityNote: { type: "string" },
    },
    required: [
      "contentType",
      "simpleMeaning",
      "breakdownLabel",
      "keyPoints",
      "actionNeeded",
      "unfamiliarTerms",
      "ambiguityNote",
    ],
  },

  client_reply: {
    type: "object",
    additionalProperties: false,
    properties: { text: { type: "string" } },
    required: ["text"],
  },

  grammar: {
    type: "object",
    additionalProperties: false,
    properties: {
      text: { type: "string" },
    },
    required: ["text"],
  },
};

const MAX_BODY_BYTES = 131072; // 128 KB

const MAX_OUTPUT_TOKENS = {
  understand: 2200,
  client_reply: 1000,
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function timingSafeEqualStrings(a, b) {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(a ?? ""))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(b ?? ""))),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(viewA, viewB);
  }
  if (viewA.length !== viewB.length) return false;
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

async function readBoundedJson(request, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "Request body is too large." };
  }
  if (!request.body) {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: "Request body is too large." };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(merged);
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
}

function parseUsdRate(raw) {
  if (raw == null || String(raw).trim() === "") return NaN;
  return Number(raw);
}

function extractOutputText(data) {
  if (typeof data?.output_text === "string") {
    return data.output_text.trim();
  }

  let result = "";

  if (Array.isArray(data?.output)) {
    for (const item of data.output) {
      if (!Array.isArray(item?.content)) continue;

      for (const content of item.content) {
        if (
          content?.type === "output_text" &&
          typeof content?.text === "string"
        ) {
          result += content.text;
        }
      }
    }
  }

  return result.trim();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return json({
        ok: true,
        service: "Clarity AI Assistant API",
        version: "0.2.7",
      });
    }

    if (request.method !== "POST" || url.pathname !== "/improve") {
      return json({ ok: false, error: "Not found" }, 404);
    }

    if (!env.WRITING_APP_TOKEN) {
      console.error(JSON.stringify({ event: "config_error", missing: "WRITING_APP_TOKEN" }));
      return json(
        { ok: false, error: "Server authentication is not configured." },
        500,
      );
    }

    if (!env.OPENAI_API_KEY) {
      console.error(JSON.stringify({ event: "config_error", missing: "OPENAI_API_KEY" }));
      return json({ ok: false, error: "AI service is not configured." }, 500);
    }

    const authorization = request.headers.get("Authorization") || "";
    const expected = `Bearer ${env.WRITING_APP_TOKEN}`;

    if (!(await timingSafeEqualStrings(authorization, expected))) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }

    if (typeof env.RATE_LIMITER?.limit === "function") {
      const key = request.headers.get("CF-Connecting-IP") || "global";
      const outcome = await env.RATE_LIMITER.limit({ key });
      if (!outcome?.success) {
        return json({ ok: false, error: "Too many requests. Please try again shortly." }, 429);
      }
    }

    const parsedBody = await readBoundedJson(request, MAX_BODY_BYTES);
    if (!parsedBody.ok) {
      return json({ ok: false, error: parsedBody.error }, parsedBody.status);
    }
    const body = parsedBody.body;

    const mode = typeof body?.mode === "string" ? body.mode : "express";

    const isReply = mode === "client_reply";
    // Only the explicit compatibility format places the incoming message in context.
    // Text-only clients still send it in text. Never concatenate the two.
    const source = isReply && body.replySource === "context" ? body.context : body?.text;
    const text = typeof source === "string" ? source.trim() : "";
    const context =
      !isReply && typeof body?.context === "string" ? body.context.trim() : "";
    const purpose = body?.purpose || "message";
    const operation = body?.operation || "rewrite";
    const refinement = !isReply && typeof body?.refinement === "string" ? body.refinement.trim() : "";
    if (!["message", "prompt"].includes(purpose) ||
        !["rewrite", "refine", "develop"].includes(operation)) {
      return json({ ok: false, error: "Invalid writing purpose or operation." }, 400);
    }
    if (refinement.length > 2000) {
      return json({ ok: false, error: "Revision instruction is too long." }, 400);
    }

    const explanationLanguage =
      body?.explanationLanguage === "taglish" ? "taglish" : "simple_english";

    if (!text) {
      return json({ ok: false, error: "Text is required." }, 400);
    }

    if (text.length > 12000) {
      return json({ ok: false, error: "Text is too long." }, 400);
    }

    if (context.length > 40000) {
      return json(
        { ok: false, error: "Conversation context is too long." },
        400,
      );
    }

    if (!MODES[mode]) {
      return json({ ok: false, error: "Invalid writing mode." }, 400);
    }

    const { instructions, input } = buildWritingPrompt({ mode, text, context, purpose, operation, refinement, explanationLanguage, tone: body.tone });

    try {
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-6-luna",
          instructions,
          input,
          store: false,
          max_output_tokens: MAX_OUTPUT_TOKENS[mode] || 4000,
          text: {
            format: {
              type: "json_schema",
              name: `writing_${mode}`,
              description: "Structured result for the writing assistant.",
              schema: SCHEMAS[mode],
              strict: true,
            },
          },
        }),
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok) {
        console.error(JSON.stringify({
          event: "openai_error",
          status: response.status,
        }));

        return json(
          {
            ok: false,
            error: "The writing service could not process this request.",
          },
          502,
        );
      }

      if (!data) {
        console.error(JSON.stringify({ event: "openai_invalid_json", status: response.status }));
        return json(
          {
            ok: false,
            error: "The writing service returned an invalid result.",
          },
          502,
        );
      }

      const output = extractOutputText(data);

      if (!output) {
        return json(
          { ok: false, error: "The AI returned an empty response." },
          502,
        );
      }

      let result;

      try {
        result = JSON.parse(output);
      } catch {
        console.error(JSON.stringify({ event: "structured_output_parse_error" }));

        return json(
          {
            ok: false,
            error: "The writing service returned an invalid result.",
          },
          502,
        );
      }

      // Optional model-specific USD rates per million tokens.
      const inputRate = parseUsdRate(env.INPUT_USD_PER_MILLION);
      const outputRate = parseUsdRate(env.OUTPUT_USD_PER_MILLION);
      const estimate = (data.usage?.input_tokens * inputRate +
        data.usage?.output_tokens * outputRate) / 1e6;
      return json({
        ok: true,
        mode,
        ...(Number.isFinite(estimate) && inputRate >= 0 && outputRate >= 0
          ? { estimatedUsd: estimate } : {}),
        result,
      });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        console.error(JSON.stringify({ event: "openai_timeout" }));
        return json({ ok: false, error: "The writing service timed out." }, 504);
      }
      console.error(JSON.stringify({ event: "worker_error" }));

      return json({ ok: false, error: "Unable to process the request." }, 500);
    }
  },
};
