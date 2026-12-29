const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { validateApiUrl, createApiClient } = require("../src/main/api-client");
const { createModelConnectionStore } = require("../src/main/model-connection");
const { requestCustomModel } = require("../src/main/model-client");

test("direct providers estimate cost using reported usage and configured rates", async () => {
  const body = { mode: "grammar", text: "Hello" };
  const signal = new AbortController().signal;
  const compatible = { url: "https://model.example", model: "example", inputRate: 2, outputRate: 4 };
  const call = (connection, data) => requestCustomModel(connection, body, signal, async () => Response.json(data));
  const response = { choices: [{ message: { content: "Hello." } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } };
  assert.equal((await call(compatible, response)).estimatedUsd, 0.004);
  assert.equal((await call({ ...compatible, provider: "gemini" }, response)).estimatedUsd, 0.004);
  assert.equal((await call({ ...compatible, provider: "anthropic" }, {
    stop_reason: "end_turn", content: [{ type: "text", text: "Hello." }],
    usage: { input_tokens: 800, cache_read_input_tokens: 100, cache_creation_input_tokens: 100, output_tokens: 500 },
  })).estimatedUsd, 0.004);
  assert.equal((await call({ ...compatible, inputRate: 0, outputRate: 0 }, response)).estimatedUsd, 0);
  assert.equal((await call(compatible, { ...response, usage: undefined })).estimatedUsd, undefined);
  assert.equal((await call(compatible, { ...response, usage: { prompt_tokens: -1, completion_tokens: 1 } })).estimatedUsd, undefined);
  assert.equal((await call({ ...compatible, inputRate: undefined }, response)).estimatedUsd, undefined);
});

test("direct connection prices persist and reject incomplete or invalid values", t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-price-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const storage = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret" };
  const store = createModelConnectionStore(directory, storage);
  const config = { url: "https://models.example/v1", model: "example", inputRate: "2.5", outputRate: "0" };
  assert.equal(store.save(config).ok, true);
  const reopened = createModelConnectionStore(directory, storage);
  assert.equal(reopened.status().inputRate, 2.5);
  assert.equal(reopened.getConnection().outputRate, 0);
  for (const inputRate of ["-1", "NaN", "1e3", "1000001"]) {
    assert.equal(store.save({ ...config, inputRate }).ok, false);
  }
  assert.equal(store.save({ ...config, outputRate: "" }).ok, false);
  assert.equal(store.save({ ...config, inputRate: "", outputRate: "" }).ok, true);
});

test("direct provider cost is recorded in the activity totals", async t => {
  const { createUsage } = require("../src/usage");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-direct-usage-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const usage = createUsage(directory, {}, () => {});
  const client = createApiClient({
    getModelConnection: () => ({ url: "https://models.example", model: "model", inputRate: 2, outputRate: 4 }),
    getSettings: () => ({}),
    getUsage: () => usage,
    fetchImpl: async () => Response.json({
      choices: [{ message: { content: "Done." } }],
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    }),
  });
  assert.equal((await client.callWritingApi({ mode: "grammar", text: "Draft" })).ok, true);
  const [day] = Object.values(usage.snapshot().days);
  assert.equal(day.requests, 1);
  assert.equal(day.priced, 1);
  assert.equal(day.usd, 0.004);
});

test("validateApiUrl enforces HTTPS for remote hosts and allows localhost HTTP", () => {
  assert.equal(validateApiUrl("https://worker.example.com/").url, "https://worker.example.com");
  assert.equal(validateApiUrl("http://localhost:8787").ok, true);
  assert.equal(validateApiUrl("http://127.0.0.1:8787").ok, true);
  assert.equal(validateApiUrl("http://remote.example.com").ok, false);
  assert.equal(validateApiUrl("ftp://remote.example.com").ok, false);
  assert.equal(validateApiUrl("").ok, false);
  for (const url of ["https://user:pass@worker.example", "https://worker.example?key=private", "https://worker.example/#fragment", "https://worker.example\\other"]) {
    assert.equal(validateApiUrl(url).ok, false);
  }
});

test("Worker failures cannot echo credentials, and both paths limit response size", async () => {
  let connection = null;
  let response = Response.json({ error: "private credential" }, { status: 401 });
  const client = createApiClient({
    getApiUrl: () => "https://worker.example",
    getApiToken: () => "private credential",
    getModelConnection: () => connection,
    getSettings: () => ({}),
    getUsage: () => ({ start: () => () => {} }),
    fetchImpl: async () => response,
  });
  const call = () => client.callWritingApi({ text: "Draft" });
  const failure = await call();
  assert.equal(failure.ok, false);
  assert.doesNotMatch(JSON.stringify(failure), /private credential/);
  const padding = "x".repeat(1024 * 1024);
  response = Response.json({ ok: true, result: { text: "OK" }, padding });
  assert.equal((await call()).ok, false);
  connection = { url: "https://model.example", model: "sample" };
  response = Response.json({ choices: [{ message: { content: "OK" } }], padding });
  assert.equal((await call()).ok, false);
});

test("createApiClient ignores untrusted renderer source, forwards controls, and enforces 40k context limit", async () => {
  const starts = [];
  const bodies = [];
  const client = createApiClient({
    getApiUrl: () => "https://worker.example.com",
    getApiToken: () => "tok-123",
    getSettings: () => ({ understandExplanation: "simple_english", saveRequestText: false }),
    getUsage: () => ({
      start(live, meta) {
        starts.push({ live, meta });
        return () => {};
      },
    }),
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return Response.json({ ok: true, result: { text: "Polished." } });
    },
  });

  const tooLong = await client.callWritingApi({
    mode: "express",
    text: "hello",
    context: "x".repeat(40001),
  });
  assert.equal(tooLong.ok, false);
  assert.equal(bodies.length, 0);

  const ok = await client.callWritingApi({
    mode: "express",
    text: "inspect first, do not edit",
    source: "spoofed-source",
    purpose: "prompt",
    operation: "develop",
    refinement: "keep concise",
    context: "x".repeat(30000),
  });
  assert.equal(ok.ok, true);
  assert.equal(starts[0].meta.source, "express");
  assert.equal(bodies[0].purpose, "prompt");
  assert.equal(bodies[0].operation, "develop");
  assert.equal(bodies[0].refinement, "keep concise");
  assert.equal(bodies[0].context.length, 30000);

  const message = "Hi, how are you Alex? whats the weather today";
  const reply = await client.callWritingApi({
    mode: "client_reply", text: message, context: "Old client", refinement: "Old draft",
  });
  assert.equal(reply.ok, true);
  assert.equal(starts[1].meta.source, "client_reply");
  assert.equal(starts[1].meta.text, message);
  // Older Workers interpret text as the user's own draft and context as the client.
  assert.equal(bodies[1].mode, "client_reply");
  assert.equal(bodies[1].context, message);
  assert.equal(bodies[1].replySource, "context");
  assert.match(bodies[1].text, /reply as the person receiving/i);
  assert.doesNotMatch(bodies[1].text, /Alex|weather|Old client|Old draft/i);
  assert.equal(bodies[1].refinement, undefined);
  assert.equal(bodies[1].tone, "auto");
  await client.callWritingApi({ mode: "client_reply", text: message, tone: "professional" });
  assert.equal(bodies[2].tone, "professional");
  assert.match(bodies[2].text, /polished professional tone/);
  await client.callWritingApi({ mode: "client_reply", text: message, tone: "unsupported" });
  assert.equal(bodies[3].tone, "auto");
});

test("model connection persists an encrypted key and keeps it scoped to the saved endpoint", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-model-test-"));
  const file = path.join(directory, "model-connection.json");
  t.after(() => {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(directory);
  });
  const tokens = new Map();
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptString: (text) => {
      const token = String(tokens.size + 1);
      tokens.set(token, text);
      return Buffer.from(token);
    },
    decryptString: (buffer) => tokens.get(buffer.toString()),
  };
  const store = createModelConnectionStore(directory, safeStorage);
  const apiKey = "synthetic-model-key";
  const model = "example-model";
  assert.equal(store.getConnection(), null);
  for (const url of ["http://remote.example.com/v1", "ftp://localhost/v1", "https://user:pass@models.example/v1", "https://models.example/v1?key=secret"]) {
    assert.equal(store.save({ url, model, apiKey }).ok, false, url);
  }
  assert.equal(store.save({ url: "https://models.example/v1", model, apiKey: "abc\nother" }).ok, false);

  const saved = store.save({ url: "https://models.example/v1/", model, apiKey });
  assert.equal(saved.ok, true);
  assert.equal(saved.connection.url, "https://models.example/v1/chat/completions");
  assert.equal(saved.connection.hasApiKey, true);
  assert.equal(JSON.stringify(saved).includes(apiKey), false);
  assert.equal(fs.readFileSync(file, "utf8").includes(apiKey), false);

  const reopened = createModelConnectionStore(directory, safeStorage);
  assert.equal(reopened.getConnection().apiKey, apiKey);
  const stored = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ ...stored, url: "https://other.example" }));
  assert.match(createModelConnectionStore(directory, safeStorage).getConnection().error, /unlock/);
  fs.writeFileSync(file, JSON.stringify({ ...stored, provider: "worker", encryptedKey: "" }));
  assert.match(createModelConnectionStore(directory, safeStorage).getConnection().error, /read/);
  assert.equal(reopened.save({ url: "https://models.example/v1/chat/completions", model: "another-model" }).ok, true);
  assert.equal(reopened.getConnection().apiKey, apiKey);
  assert.equal(reopened.save({ url: "http://127.0.0.1:11434", model }).ok, true);
  assert.deepEqual(reopened.getConnection(), { url: "http://127.0.0.1:11434/v1/chat/completions", model, apiKey: "" });

  const locked = createModelConnectionStore(directory, { isEncryptionAvailable: () => false });
  assert.equal(locked.save({ url: "https://models.example", model, apiKey }).ok, false);
  assert.equal(locked.getConnection().model, model);
  assert.equal(locked.clear().ok, true);
  assert.equal(createModelConnectionStore(directory, safeStorage).getConnection(), null);

  fs.writeFileSync(file, "{incomplete");
  const broken = createModelConnectionStore(directory, safeStorage);
  assert.equal(broken.status().active, true);
  assert.match(broken.getConnection().error, /could not read/i);
});

test("custom models receive each writing mode and are selected independently of the Worker", async () => {
  const calls = [];
  const responses = [
    "```json\n" + JSON.stringify({ text: "Updated prompt.", intentSummary: "Clarify the task", needsClarification: false }) + "\n```",
    JSON.stringify({ simpleMeaning: "Check first.", keyPoints: ["Read the logs"] }),
    "Could you send the file?",
    "Hello.",
  ];
  const completed = [];
  let model = { url: "https://models.example/v1/chat/completions", model: "my-model", apiKey: "test-key" };
  const client = createApiClient({
    getApiUrl: () => "https://worker.example.com",
    getApiToken: () => "worker-token",
    getModelConnection: () => model,
    getSettings: () => ({ understandExplanation: "taglish" }),
    getUsage: () => ({ start: () => (_cost, outcome) => completed.push(outcome) }),
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return url.endsWith("/improve")
        ? Response.json({ ok: true, result: { text: "Worker result." } })
        : Response.json({ choices: [{ message: { content: responses.shift() } }] });
    },
  });

  const express = await client.callWritingApi({ mode: "express", text: "check task", purpose: "prompt", operation: "refine", refinement: "Make it short", context: "CI failed" });
  assert.equal(express.result.text, "Updated prompt.");
  assert.equal(express.result.intentSummary, "Clarify the task");
  assert.match(calls[0].body.messages[0].content, /AI PROMPT/);
  assert.equal(calls[0].body.messages[1].content, "<context>\nCI failed\n</context>\n\n<source_material>\ncheck task\n</source_material>\n\n<revision_request>\nMake it short\n</revision_request>");

  const understand = await client.callWritingApi({ mode: "understand", text: "Inspect before changing anything." });
  assert.equal(understand.result.simpleMeaning, "Check first.");
  assert.match(calls[1].body.messages[0].content, /Taglish/);

  const reply = await client.callWritingApi({ mode: "client_reply", text: "Can we fix it?", context: "Old conversation", tone: "professional" });
  assert.equal(reply.result.text, "Could you send the file?");
  assert.equal(calls[2].body.messages[1].content, "<client_message>\nCan we fix it?\n</client_message>");
  assert.match(calls[2].body.messages[0].content, /polished professional tone/);

  model = { ...model, apiKey: "" };
  const grammar = await client.callWritingApi({ mode: "grammar", text: "Hello." });
  assert.equal(grammar.result.text, "Hello.");
  assert.equal(calls[3].init.headers.Authorization, undefined);
  assert.ok(completed.includes("unchanged"));
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-key");
  assert.equal(calls[0].init.redirect, "manual");
  assert.ok(calls.every(({ url, body }) => url === model.url && body.model === model.model));

  model = null;
  assert.equal((await client.callWritingApi({ text: "Please revise." })).result.text, "Worker result.");
  assert.equal(calls[4].init.headers.Authorization, "Bearer worker-token");
});

test("custom authentication and response errors do not expose provider messages or fall back to the Worker", async () => {
  let calls = 0;
  let response = Response.json({ error: "echoed credential" }, { status: 401 });
  const client = createApiClient({
    getApiUrl: () => assert.fail("Unexpected Worker lookup"),
    getModelConnection: () => ({ url: "https://models.example/v1/chat/completions", model: "my-model", apiKey: "test-key" }),
    getSettings: () => ({}),
    getUsage: () => ({ start: () => () => {} }),
    fetchImpl: async () => { calls += 1; return response; },
  });

  const authentication = await client.callWritingApi({ text: "Some material" });
  assert.equal(authentication.ok, false);
  assert.match(authentication.error, /check the API key/i);
  assert.doesNotMatch(authentication.error, /echoed credential/);
  response = new Response(null, { status: 307, headers: { Location: "https://other.example" } });
  assert.match((await client.callWritingApi({ text: "Some material" })).error, /redirects/);
  response = Response.json({ choices: [{ message: { content: "Unexpected shape" } }] });
  assert.match((await client.callWritingApi({ mode: "understand", text: "Some material" })).error, /unusable result/);
  assert.equal(calls, 3);
});

test("Claude and Gemini use their provider endpoints and credentials", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-provider-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptString: (value) => Buffer.from(value),
    decryptString: (value) => value.toString(),
  };
  const store = createModelConnectionStore(directory, safeStorage);
  const calls = [];
  const client = createApiClient({
    getModelConnection: () => store.getConnection(),
    getSettings: () => ({}),
    getUsage: () => ({ start: () => () => {} }),
    fetchImpl: async (url, init) => {
      calls.push({ url, ...init, body: JSON.parse(init.body) });
      return Response.json(url.includes("anthropic")
        ? { stop_reason: "end_turn", content: [{ type: "text", text: "A reply." }] }
        : { choices: [{ finish_reason: "stop", message: { content: "A reply." } }] });
    },
  });

  assert.equal(store.save({ provider: "anthropic", model: "claude-model", apiKey: "claude-key", url: "https://attacker.example" }).ok, true);
  assert.equal((await client.callWritingApi({ mode: "client_reply", text: "Hello" })).result.text, "A reply.");
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0].headers["x-api-key"], "claude-key");
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[0].body.messages[0].role, "user");
  assert.match(calls[0].body.system, /reply/i);
  assert.equal(calls[0].redirect, "manual");

  assert.equal(store.save({ provider: "gemini", model: "gemini-model" }).ok, false);
  assert.equal(store.save({ provider: "gemini", model: "gemini-model", apiKey: "gemini-key" }).ok, true);
  assert.equal(createModelConnectionStore(directory, safeStorage).getConnection().apiKey, "gemini-key");
  assert.equal((await client.callWritingApi({ mode: "client_reply", text: "Hello" })).result.text, "A reply.");
  assert.equal(calls[1].url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(calls[1].headers.Authorization, "Bearer gemini-key");
});

test("saved Worker settings route requests with the protected token", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-worker-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const storage = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret", encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };
  const store = createModelConnectionStore(directory, storage);
  assert.equal(store.save({ provider: "worker", url: "https://worker.example.com", model: "unused", apiKey: "worker-token" }).ok, true);
  assert.equal(store.status().model, "");
  assert.equal(store.status().provider, "worker");
  assert.equal(store.status().hasApiKey, true);
  let request;
  const client = createApiClient({
    getModelConnection: () => store.getConnection(),
    getSettings: () => ({}),
    getUsage: () => ({ start: () => () => {} }),
    fetchImpl: async (url, init) => { request = { url, init }; return Response.json({ ok: true, result: { text: "Done." } }); },
  });
  assert.equal((await client.callWritingApi({ text: "Draft" })).result.text, "Done.");
  assert.equal(request.url, "https://worker.example.com/improve");
  assert.equal(request.init.headers.Authorization, "Bearer worker-token");
  assert.equal(request.init.redirect, "manual");
  assert.equal(store.save({ provider: "worker", url: "https://other.example" }).ok, false);
});
