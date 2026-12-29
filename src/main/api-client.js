const { requestCustomModel } = require("./model-client");
const { readResponseJson } = require("./response-json");

// Older Workers treat text as the user's draft or intent, even in Client Reply.
const REPLY_INTENT = [
  "I want to reply as the person receiving the client's message.",
  "Answer their questions directly in one short, natural English reply.",
  "Don't rewrite or repeat their message or address me by the name they used.",
  "If a detail is unknown, say so naturally or ask the client one useful question.",
  "Don't invent facts, status, availability or promises. Return only the reply.",
].join(" ");

const REPLY_TONES = {
  auto: "Match the client's tone.",
  casual: "Use a relaxed, conversational tone.",
  professional: "Use a direct, polished professional tone.",
  friendly: "Use a warm, approachable tone.",
};

function validateApiUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { ok: false, error: "WRITING_API_URL is not configured." };
  }
  let parsed;
  try {
    if (!/^https?:\/\//i.test(trimmed) || /[?#\s\\]/u.test(trimmed)) throw new Error();
    parsed = new URL(trimmed);
    if (parsed.username || parsed.password) throw new Error();
  } catch {
    return { ok: false, error: "WRITING_API_URL is not a valid URL." };
  }
  const isLocalHost =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "::1" ||
    parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalHost)) {
    return { ok: false, error: "WRITING_API_URL must use HTTPS." };
  }
  return { ok: true, url: trimmed };
}

function createApiClient({
  getApiUrl,
  getApiToken,
  getModelConnection = () => null,
  getSettings,
  getUsage,
  fetchImpl = globalThis.fetch,
}) {
  async function requestWorker(url, token, body, signal) {
    const response = await fetchImpl(`${url}/improve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      redirect: "manual",
      signal,
    });

    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: "Check your Worker application token and access permissions." };
      }
      if (response.status === 429) return { ok: false, error: "Too many requests. Try again shortly." };
      return { ok: false, error: "The writing service is unavailable." };
    }

    let data;
    try {
      data = await readResponseJson(response);
    } catch (error) {
      if (signal.aborted) throw error;
      return { ok: false, error: "The writing service returned an invalid response." };
    }

    if (data?.ok !== true || !data.result || typeof data.result !== "object" || Array.isArray(data.result)) {
      return { ok: false, error: "The writing service returned an invalid result." };
    }
    return { ok: true, mode: body.mode, result: data.result, estimatedUsd: data.estimatedUsd };
  }

  async function callWritingApi(payload, fallbackReasons) {
    const connection = getModelConnection();
    if (connection?.error) return { ok: false, error: connection.error };

    let workerUrl;
    let token;
    if (!connection || connection.provider === "worker") {
      const urlCheck = validateApiUrl(connection?.url || getApiUrl());
      if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
      workerUrl = urlCheck.url;
      token = connection ? connection.apiKey : getApiToken();
      if (!token) return { ok: false, error: "WRITING_APP_TOKEN is not configured." };
    }

    const text = typeof payload?.text === "string" ? payload.text.trim() : "";
    const context =
      typeof payload?.context === "string" ? payload.context.trim() : "";
    const mode = typeof payload?.mode === "string" ? payload.mode : "express";

    if (!text) {
      return {
        ok: false,
        error:
          mode === "client_reply"
            ? "Enter the client’s message first."
            : "No text was provided.",
      };
    }

    if (text.length > 12000) {
      return { ok: false, error: "Maximum input is 12,000 characters." };
    }

    if (context.length > 40000) {
      return { ok: false, error: "Conversation context is too long." };
    }

    const purpose =
      typeof payload?.purpose === "string" ? payload.purpose : undefined;
    const operation =
      typeof payload?.operation === "string" ? payload.operation : undefined;
    const refinement =
      typeof payload?.refinement === "string"
        ? payload.refinement.trim()
        : undefined;

    if (purpose !== undefined && !["message", "prompt"].includes(purpose)) {
      return { ok: false, error: "Invalid writing purpose." };
    }
    if (
      operation !== undefined &&
      !["rewrite", "refine", "develop"].includes(operation)
    ) {
      return { ok: false, error: "Invalid writing operation." };
    }
    if (refinement !== undefined && refinement.length > 2000) {
      return { ok: false, error: "Revision instruction is too long." };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), connection ? 60000 : 30000);

    const settings = getSettings() || {};
    const live = payload?.live === true;
    const tool = ["grammar", "express", "understand", "client_reply"].includes(mode)
      ? mode
      : "writing";

    // Never trust renderer-supplied source metadata for persisted usage logs.
    const derivedSource = fallbackReasons
      ? "floating"
      : live
        ? "draft"
        : tool;

    const finishUsage = getUsage().start(live, {
      source: derivedSource,
      reasons: fallbackReasons || [live ? "draftAI" : "direct"],
      saveText: settings.saveRequestText === true,
      text,
    });

    const requestBody = { mode, text };
    if (mode === "client_reply") {
      const tone = Object.hasOwn(REPLY_TONES, payload?.tone) ? payload.tone : "auto";
      requestBody.context = text;
      requestBody.text = REPLY_INTENT + " " + REPLY_TONES[tone];
      requestBody.replySource = "context";
      requestBody.tone = tone;
    } else {
      requestBody.context = context;
      requestBody.explanationLanguage =
        payload?.explanationLanguage || settings.understandExplanation || "simple_english";
      if (purpose !== undefined) requestBody.purpose = purpose;
      if (operation !== undefined) requestBody.operation = operation;
      if (refinement) requestBody.refinement = refinement;
    }

    try {
      const data = connection && connection.provider !== "worker"
        ? await requestCustomModel(connection, requestBody, controller.signal, fetchImpl)
        : await requestWorker(workerUrl, token, requestBody, controller.signal);
      if (!data.ok) return data;

      const output = data.result.text;
      finishUsage(
        data.estimatedUsd,
        mode === "grammar" && typeof output === "string"
          ? output.trim() === text
            ? "unchanged"
            : "changed"
          : "completed",
      );
      return data;
    } catch (error) {
      if (error?.name === "AbortError") {
        return {
          ok: false,
          error: "The request took too long. Please try again.",
        };
      }

      return {
        ok: false,
        error: connection
          ? "Could not connect to the custom model. Check the URL and make sure the server is running."
          : "Could not connect to the writing service.",
      };
    } finally {
      clearTimeout(timeout);
      finishUsage(undefined, "failed");
    }
  }

  return { callWritingApi };
}

module.exports = { validateApiUrl, createApiClient };
