const fs = require("node:fs");
const path = require("node:path");
const { hasSecureStorage } = require("./secure-storage");

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const UNREADABLE_CONNECTION = "Could not read the saved model connection. Re-enter it in Settings.";
const UNREADABLE_KEY = "Could not unlock the model API key. Re-enter it in Settings.";

function normalizeModelConnection(candidate) {
  const provider = candidate?.provider || "compatible";
  if (!["compatible", "anthropic", "gemini", "worker"].includes(provider)) return { error: "Choose a valid AI provider." };
  const rawUrl = provider === "anthropic" ? "https://api.anthropic.com/v1/messages" : provider === "gemini" ? "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions" : typeof candidate?.url === "string" ? candidate.url.trim() : "";
  const model = provider !== "worker" && typeof candidate?.model === "string" ? candidate.model.trim() : "";
  let url;

  try {
    if (!/^https?:\/\//i.test(rawUrl) || rawUrl.length > 2048 || /[?#\s\\]/u.test(rawUrl)) {
      throw new Error();
    }
    url = new URL(rawUrl);
  } catch {
    return { error: "Enter a valid model URL without query parameters or a fragment." };
  }

  if (url.username || url.password) {
    return { error: "Enter credentials in the API key field." };
  }
  if (url.protocol !== "https:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    return { error: "Use HTTPS for a remote model, or HTTP for a model on this computer." };
  }
  if (provider !== "worker" && (!model || model.length > 256 || /[\u0000-\u001f\u007f]/u.test(model))) {
    return { error: "Enter the model name or ID from your provider." };
  }
  const rates = {};
  if (provider !== "worker") {
    for (const key of ["inputRate", "outputRate"]) {
      const value = candidate?.[key];
      if (value === undefined || value === null || value === "") continue;
      if ((typeof value !== "number" && typeof value !== "string") ||
          (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) ||
          !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 1000000) {
        return { error: "Enter valid non-negative prices per million tokens." };
      }
      rates[key] = Number(value);
    }
    if (Object.keys(rates).length === 1) return { error: "Enter both input and output prices, or leave both blank." };
  }

  const route = url.pathname.replace(/\/+$/, "");
  if (provider === "worker") url.pathname = route || "/";
  if (provider === "compatible") url.pathname = route.endsWith("/chat/completions") ? route : `${route || "/v1"}/chat/completions`;
  return { url: url.href, model, ...rates, ...(provider !== "compatible" && { provider }) };
}

function validApiKey(value) {
  return value.length <= 4096 && /^[\x21-\x7e]*$/u.test(value);
}

function createModelConnectionStore(userDataDir, safeStorage) {
  const file = path.join(userDataDir, "model-connection.json");
  const tempFile = `${file}.tmp`;
  let saved;

  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const connection = normalizeModelConnection(raw);
    if (connection.error || typeof raw.encryptedKey !== "string" || (connection.provider && !raw.encryptedKey)) throw new Error();
    saved = { ...connection, encryptedKey: raw.encryptedKey };
  } catch (error) {
    saved = error.code === "ENOENT" ? null : { error: UNREADABLE_CONNECTION };
  }

  function status() {
    return {
      active: saved !== null,
      url: saved?.url || "",
      model: saved?.model || "",
      inputRate: saved?.inputRate ?? "",
      outputRate: saved?.outputRate ?? "",
      provider: saved?.provider || "compatible",
      hasApiKey: Boolean(saved?.encryptedKey),
      error: saved?.error,
    };
  }

  function getConnection() {
    if (!saved || saved.error) return saved;
    const { encryptedKey, ...connection } = saved;
    const { url, provider } = connection;
    if (!encryptedKey) return { ...connection, apiKey: "" };

    try {
      if (!hasSecureStorage(safeStorage)) throw new Error();
      const credential = JSON.parse(safeStorage.decryptString(Buffer.from(encryptedKey, "base64")));
      if (credential.url !== url || (credential.provider || "compatible") !== (provider || "compatible") || !credential.apiKey || !validApiKey(credential.apiKey)) throw new Error();
      return { ...connection, apiKey: credential.apiKey };
    } catch {
      return { error: UNREADABLE_KEY };
    }
  }

  function save(candidate) {
    const connection = normalizeModelConnection(candidate);
    if (connection.error) return { ok: false, error: connection.error };
    const apiKey = typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "";
    if (!validApiKey(apiKey)) {
      return { ok: false, error: "Enter an API key of up to 4,096 characters without spaces." };
    }

    // Never reuse a credential for a different endpoint.
    let encryptedKey = saved?.url === connection.url && (saved?.provider || "compatible") === (connection.provider || "compatible") ? saved.encryptedKey : "";
    if (connection.provider && !apiKey && !encryptedKey) return { ok: false, error: "Enter an API key for this provider." };
    if (apiKey) {
      try {
        if (!hasSecureStorage(safeStorage)) throw new Error();
        encryptedKey = safeStorage.encryptString(JSON.stringify({ url: connection.url, provider: connection.provider || "compatible", apiKey })).toString("base64");
      } catch {
        return { ok: false, error: "Secure storage is unavailable. The API key could not be saved." };
      }
    }

    const next = { ...connection, encryptedKey };
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(tempFile, JSON.stringify(next), { mode: 0o600 });
      fs.renameSync(tempFile, file);
    } catch {
      try { fs.rmSync(tempFile, { force: true }); } catch {}
      return { ok: false, error: "Could not save the model connection." };
    }
    saved = next;
    return { ok: true, connection: status() };
  }

  function clear() {
    try {
      fs.rmSync(tempFile, { force: true });
      fs.rmSync(file, { force: true });
    } catch {
      return { ok: false, error: "Could not remove the model connection." };
    }
    saved = null;
    return { ok: true, connection: status() };
  }

  return { status, getConnection, save, clear };
}

module.exports = { createModelConnectionStore };
