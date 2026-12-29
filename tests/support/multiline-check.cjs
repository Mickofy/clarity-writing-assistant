// Windows-only. No backend, no clipboard, and no editor outside this fixture.
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const encode = text => Buffer.from(text).toString("base64");
app.commandLine.appendSwitch("force-renderer-accessibility");
app.setPath("userData", path.join(app.getPath("temp"), "clarity-multiline-test"));
let child;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 550, height: 350, alwaysOnTop: true,
    webPreferences: { backgroundThrottling: false } });
  const hwnd = Number(win.getNativeWindowHandle().readBigUInt64LE());
  const before = "We was here.";
  const after = "We were here.";
  const lines = process.argv.includes("--gap") ? ["Hello, what's up?", ...Array(process.argv.includes("--wide") ? 6 : 1).fill(process.argv.includes("--spaces") ? "   " : ""), before] :
    process.argv.includes("--last") ? ["Hello 👋", before] :
    process.argv.includes("--single") ? [before] : ["Hello!", before, before, "See you later."];
  const rich = process.argv.includes("--rich");
  const combobox = process.argv.includes("--combobox");
  const role = combobox ? "combobox" : "textbox";
  const uiaType = combobox ? "ComboBox" : "Edit";
  const html = rich || combobox
    ? '<div id="draft" style="white-space:pre-wrap" role="' + role + '" contenteditable="true">' + lines.map(s => "<div>" + (s || "<br>") + "</div>").join("") + "</div>"
    : '<textarea rows="8" id="draft">' + lines.join("\n") + "</textarea>";
  await win.loadURL("data:text/html," + encodeURIComponent('<meta charset="utf-8"><title>Clarity multiline test</title>' + html));
  const edit = code => win.webContents.executeJavaScript(code);
  win.focus();
  await edit(`draft.setAttribute("aria-label", "Type a message"); draft.focus();
    window.sends = 0; window.edits = 0;
    document.addEventListener("keydown", e => {if (e.key === "Enter") window.sends++});
    document.addEventListener("beforeinput", e => {if (/insertParagraph|insertLineBreak/.test(e.inputType)) window.sends++});
    draft.addEventListener("input", () => window.edits++);`);
  await wait(500);
  let script = fs.readFileSync(path.join(__dirname, "../../src/field-session.ps1"), "utf8")
    .replace("} catch {\n    [Console]::WriteLine('{\"status\":\"stopped\"}", "} catch {\n    [Console]::Error.WriteLine($_.InvocationInfo.ScriptLineNumber.ToString() + ' ' + $_.Exception.Message); [Console]::WriteLine('{\"status\":\"stopped\"}")
    .replace("    . Connect-Field", "    if ([ClarityFocus]::GetForegroundWindow().ToInt64() -ne " + hwnd + ") { throw 'focus' }\n    . Connect-Field\n    if ($window.ToInt64() -ne " + hwnd + ") { throw 'focus' }");
  const fixture = process.argv.includes("--fixture");
  if (lines.length === 1 && !combobox) script = script.replace("(Test-MessengerEditor $target)) {\n                    $rangeEdit", "$true) {\n                    $rangeEdit");
  if (fixture) {
    // On desktops that deny foreground focus, keep UIA range selection real
    // and route the final insert to this webContents only.
    script = script.replaceAll("[ClarityFocus]::GetForegroundWindow()", "([IntPtr]" + hwnd + ")")
      .replaceAll("[System.Windows.Automation.AutomationElement]::FocusedElement",
        "[System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]" + hwnd + ").FindFirst([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::" + uiaType + "))")
      .replaceAll("!$info.HasKeyboardFocus -or", "").replaceAll("!$target.Current.HasKeyboardFocus -or", "")
      .replaceAll("[ClarityFocus]::IsQuiet()", "$true")
      .replace("[ClarityFocus]::ReplaceSelection($window, $after)", "([string]::Equals($after, 'We were here.'))")
      .replace("return SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input))) == events.Length;", "return false;");
  }
  script = script.replace("# Dot-source", [
    "$null = (New-Object -ComObject WScript.Shell).AppActivate(" + process.pid + ")",
    "$root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]" + hwnd + ")",
    "$edit = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::" + uiaType + "))",
    "try { $edit.SetFocus() } catch {}",
    "Start-Sleep -Milliseconds 150",
    "# Dot-source",
  ].join("\n"));
  const tempScript = path.join(app.getPath("temp"), "clarity-multiline-fixture-" + process.pid + ".ps1");
  fs.writeFileSync(tempScript, script, "utf8");
  child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", tempScript],
    { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  child.once("exit", () => { try { fs.rmSync(tempScript, { force: true }); } catch {} });
  const results = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  async function command(data) {
    if (data) child.stdin.write(JSON.stringify(data) + "\n");
    return JSON.parse((await results.next()).value);
  }
  assert.equal((await command()).status, "ready", "The test window must have focus");
  const field = await command({action:"read"});
  assert.equal(field.status, "value");
  const value = Buffer.from(field.data, "base64").toString();
  assert.ok(value.includes(before) && field.writable);
  const offset = value.lastIndexOf(before);
  const accept = { action: "accept", expected: encode(value), offset, length: before.length };
  for (const unsafe of ["a\nb","a\rb","a\tb","a\u2028b"]) {
    assert.equal((await command({...accept, replacement:encode(unsafe)})).status, "blocked");
  }
  for (let i = 0; i < 20; i++) {
    await wait(200);
    const check = await command({action:"read", review:true});
    if (check.status === "waiting") continue;
    assert.equal(check.status, "value");
    if (check.quiet) break;
  }
  assert.equal((await command({...accept, replacement:encode(after)})).status, "verify");
  if (fixture) await win.webContents.insertText(after);
  await wait(400);
  const updated = await command({action:"read"});
  assert.equal(Buffer.from(updated.data, "base64").toString(), value.slice(0,offset) + after + value.slice(offset + before.length));
  assert.equal(await edit("window.sends"), 0);
  assert.ok(await edit("window.edits") > 0);
  if (!fixture) assert.ok(win.isFocused());
  console.log("MULTILINE_OK", combobox ? "combobox" : rich ? "rich editor" : "textarea");
}).then(() => app.exit(0)).catch(err => {console.error(err); app.exit(1)}).finally(() => child?.kill());
