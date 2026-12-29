const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");

test("floating bar controls fit and work in compact and expanded states", {timeout:30000}, async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const entry = path.join(__dirname, "support/floating-appearance-check.cjs");
  const args = process.env.CI === "true" && process.platform === "linux" ? ["--no-sandbox", entry] : [entry];
  const child = spawn(require("electron"), args, { env, windowsHide:true, stdio:["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  try {
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    assert.equal(code, 0, output);
    assert.match(output, /PILL_APPEARANCE_OK/);
  } finally { child.kill(); }
});
