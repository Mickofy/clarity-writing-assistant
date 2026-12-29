const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");

test("field-session.ps1 and static helpers are unpacked from asar and launched via -File", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  for (const rel of [
    "src/ClarityGrammar.java",
    "src/local-grammar.json",
    "src/field-session.ps1",
    "src/win-capture-helper.ps1",
    "src/win-paste-helper.ps1",
    "src/whatsapp-renderer.ps1",
    "scripts/setup-grammar.ps1",
  ]) {
    assert.ok(pkg.build.asarUnpack.includes(rel), `Missing from asarUnpack: ${rel}`);
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing file: ${rel}`);
  }
  const source = fs.readFileSync(path.join(root, "src", "floating-grammar.js"), "utf8");
  assert.match(source, /"-File",\s*script/);
  assert.match(source, /"-OwnerPid"/);
  assert.doesNotMatch(source, /"-Command",\s*script/);
  for (const rel of ["src/main.js", "src/main/win-helpers.js"]) {
    const code = fs.readFileSync(path.join(root, rel), "utf8");
    assert.doesNotMatch(code, /clarity-capture-helper-|clarity-paste-helper-/);
    assert.doesNotMatch(code, /app\.getPath\(["']temp["']\)/);
  }
});

test("ClarityFocus compiles and reports IsQuiet after idle period", { skip: process.platform !== "win32" }, () => {
  const ps1 = fs.readFileSync(path.join(root, "src", "field-session.ps1"), "utf8");
  const match = ps1.match(/Add-Type -TypeDefinition @'\r?\n([\s\S]*?)\r?\n'@/);
  assert.ok(match, "ClarityFocus Add-Type block missing");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `Add-Type -TypeDefinition @'\n${match[1]}\n'@`,
    "[ClarityFocus]::SampleInput()",
    "Start-Sleep -Milliseconds 420",
    "$quiet = [ClarityFocus]::IsQuiet()",
    "Write-Output ('QUIET=' + $quiet)",
  ].join("\n");
  const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /QUIET=True|QUIET=False/);
});

test("Test-Composer allows safe editable fields and blocks sensitive or search fields", { skip: process.platform !== "win32" }, () => {
  const ps1 = fs.readFileSync(path.join(root, "src", "field-session.ps1"), "utf8");
  const notepadFn = ps1.match(/function Test-NotepadEditor[\s\S]*?\n\}/);
  const composerFn = ps1.match(/function Test-Composer[\s\S]*?\n\}/);
  assert.ok(notepadFn && composerFn, "Test-Composer functions missing");
  const cases = [
    [true, { Name: "Message Body" }],
    [true, { Name: "Mail body" }],
    [true, { Name: "Write an email" }],
    [true, { Name: "Compose email" }],
    [true, { Name: "Message #general" }],
    [true, { Name: "Message @alex" }],
    [true, { Name: "Type a new message" }],
    [true, { Name: "Start a new conversation" }],
    [true, { Name: "Ask Claude" }],
    [true, { Name: "Ask a follow-up" }],
    [true, { AutomationId: "new-message" }],
    [true, { AutomationId: "mail-editor" }],
    [true, { AutomationId: "compose-box" }],
    [true, { Name: "Message input", ClassName: "max-h-[300px] rounded-md [&_p]:[unicode-bidi:plaintext]" }],
    [true, { AutomationId: "prompt-textarea", ClassName: "ProseMirror text-token-text-primary backdrop-filter" }],
    [true, {}],
    [true, { Name: "Notes" }],
    [true, { Name: "Rich text editor" }],
    [false, { Name: "Email address" }],
    [false, { Name: "Your email" }],
    [false, { Name: "Sign in with email" }],
    [false, { Name: "Search messages" }],
    [false, { Name: "Address and search bar" }],
    [false, { Name: "Find in page" }],
    [false, { Name: "Post code" }],
    [false, { Name: "API key" }],
    [false, { AutomationId: "urlbar-input" }],
    [false, { ClassName: "OmniboxViewViews" }],
    [false, { Name: "Password" }],
    [false, { Name: "One-time code" }],
    [false, { Name: "Credit card" }],
    [false, { Name: "Billing address" }],
    [false, { Name: "Phone number" }],
    [false, { Name: "Username" }],
  ];
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    notepadFn[0],
    composerFn[0],
    ...cases.map(([expected, info], idx) => {
      const name = (info.Name || "").replace(/'/g, "''");
      const id = (info.AutomationId || "").replace(/'/g, "''");
      const cls = (info.ClassName || "").replace(/'/g, "''");
      return `$r = [bool](Test-Composer ([pscustomobject]@{Name='${name}'; HelpText=''; AutomationId='${id}'; ClassName='${cls}'}) 'Chrome'); if ($r -ne $${expected}) { throw "Case ${idx} mismatch: got $r" }`;
    }),
    "Write-Output 'COMPOSER_OK'",
  ];
  const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", lines.join("\n")], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /COMPOSER_OK/);
});

test("Test-RichTextTarget detects ComboBox and Chromium rich editors", { skip: process.platform !== "win32" }, () => {
  const ps1 = fs.readFileSync(path.join(root, "src", "field-session.ps1"), "utf8");
  const richFn = ps1.match(/function Test-RichTextTarget[\s\S]*?\n\}/);
  assert.ok(richFn, "Test-RichTextTarget function missing");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes",
    richFn[0],
    "$cases = @(",
    "  @($true,  [System.Windows.Automation.ControlType]::ComboBox, 'Chrome', '', ''),",
    "  @($true,  [System.Windows.Automation.ControlType]::Edit, 'Chrome', 'ProseMirror text-token-text-primary', ''),",
    "  @($true,  [System.Windows.Automation.ControlType]::Edit, 'Chrome', 'lexical-editor', ''),",
    "  @($true,  [System.Windows.Automation.ControlType]::Edit, 'Chrome', '', 'prompt-textarea'),",
    "  @($false, [System.Windows.Automation.ControlType]::Edit, 'Chrome', 'plain-input', 'draft'),",
    "  @($false, [System.Windows.Automation.ControlType]::Edit, 'Win32', 'ProseMirror', 'prompt-textarea')",
    ")",
    "for ($i = 0; $i -lt $cases.Count; $i++) {",
    "  $c = $cases[$i]",
    "  $info = [pscustomobject]@{ ControlType = $c[1]; FrameworkId = $c[2]; ClassName = $c[3]; AutomationId = $c[4] }",
    "  $r = [bool](Test-RichTextTarget $info)",
    "  if ($r -ne $c[0]) { throw \"Case $i mismatch: got $r\" }",
    "}",
    "Write-Output 'RICHTEXT_OK'",
  ].join("\n");
  const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /RICHTEXT_OK/);
});

test("initial Connect-Field fallback enters standby for sensitive and transient UIA errors", { skip: process.platform !== "win32" }, () => {
  const ps1 = fs.readFileSync(path.join(root, "src", "field-session.ps1"), "utf8");
  const match = ps1.match(/try \{\s*\.\s*Connect-Field\s*\}\s*catch\s*\{[\s\S]*?\r?\n    \}/);
  assert.ok(match, "initial Connect-Field try/catch block missing");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes",
    "$cases = @(",
    "  { throw 'sensitive' },",
    "  { throw [System.Windows.Automation.ElementNotAvailableException]::new('gone') },",
    "  { throw [System.Runtime.InteropServices.COMException]::new('uia') },",
    "  { throw [System.NotSupportedException]::new('prop') },",
    "  { throw [System.ArgumentException]::new('arg') }",
    ")",
    "foreach ($c in $cases) {",
    "  function Connect-Field { & $c }",
    `  ${match[0]}`,
    "}",
    "Write-Output 'STANDBY_OK'",
  ].join("\n");
  const res = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split(/\r?\n/);
  assert.deepEqual(lines, [
    '{"status":"standby"}',
    '{"status":"standby"}',
    '{"status":"standby"}',
    '{"status":"standby"}',
    '{"status":"standby"}',
    "STANDBY_OK",
  ]);
});
