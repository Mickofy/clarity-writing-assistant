// Optional interactive Windows smoke test. The helper is restricted to the
// synthetic window and never calls a writing backend. --fixture selects
// its accessibility elements directly on desktops denying foreground focus.
const { app, BrowserWindow, screen, ipcMain, globalShortcut } = require("electron");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createFloatingGrammar } = require("../../src/floating-grammar");
const fixture = process.argv.includes("--fixture");
const auto = fixture && process.argv.includes("--auto");
const chat = process.argv.includes("--chat");
const rich = chat || process.argv.includes("--rich");
const group = auto && rich && !chat;
const composers = auto ? [
  [true, '<div role="textbox" contenteditable aria-label="Rich text editor" aria-placeholder="Join the conversation"></div>'],
  [true, '<textarea placeholder="Add a comment"></textarea>'],
  [true, '<div role="textbox" contenteditable aria-label="What’s on your mind, Alex?"></div>'],
  [true, '<input aria-label="Comment as Alex">'],
  [true, '<input aria-label="What’s new?">'],
  [true, '<input aria-label="Empty text field. Type to compose a new post.">'],
  [true, '<input aria-label="Add to thread">'],
  [true, '<input aria-label="Type a message to Alex">'],
  [true, '<input aria-label="Write a message…">'],
  [true, '<input id="editable-message-text">'],
  [true, '<input class="input-message-input">'],
  [true, '<div role="combobox" contenteditable="true" aria-label="Message input"></div>'],
  [true, '<textarea></textarea>'],
  [false, '<select aria-label="Choose model"><option>A</option></select>'],
  [false, '<input aria-label="Address and search bar">'],
  [false, '<input aria-label="Email address">'],
  [false, '<input aria-label="Search comments" id="comment-input">'],
  [false, '<input aria-label="Post code">'],
  [false, '<input aria-label="Verification code" class="message-input">'],
  [false, '<input aria-label="Write a comment" readonly>'],
  [true, '<input aria-label="Rich text editor">'],
  [false, '<div contenteditable aria-label="Write a comment">Unrelated selection</div>'],
] : [];

app.commandLine.appendSwitch("force-renderer-accessibility");
const profile = path.join(app.getPath("temp"), "clarity-field-test-profile");
fs.mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let editor, panel, assistant;
const read = (code) => panel.webContents.executeJavaScript(code);
const edit = (code) => editor.webContents.executeJavaScript(code);
async function until(code) {
  for (let i = 0; i < 100; i++) {
    if (panel?.isDestroyed()) break;
    if (panel?.isVisible() && await read(code)) return;
    await wait(75);
  }
  const status = panel?.isDestroyed() ? "closed" : await read("document.body.dataset.status + ' / ' + label.textContent");
  throw new Error("Missing state: " + code + " (last panel status " + status + ")");
}
async function click(name) {
  const selector = 'document.querySelector("[data-action=' + name + ']")';
  await until("!" + selector + ".hidden");
  await read(selector + ".click()");
}
async function capture(name) {
  await wait(180);
  const image = await panel.webContents.capturePage();
  fs.writeFileSync(path.join(app.getPath("temp"), "clarity-panel-" + name + ".png"), image.toPNG());
  assert.ok(await read("Array.from(document.querySelectorAll('button:not([hidden])')).every(b => b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().bottom <= innerHeight)"), name);
}

app.whenReady().then(async () => {
  // Probe OS support without leaving Tab bound during the fixture run.
  if (process.argv.includes("--probe-tab")) {
    const available = globalShortcut.register("Tab", () => {});
    if (available) globalShortcut.unregister("Tab");
    assert.ok(available, "Tab is already reserved or unavailable");
    assert.equal(globalShortcut.isRegistered("Tab"), false);
    console.log("TAB_REGISTER_OK");
  }
  let triggerTab;
  let scriptId = 0;
  editor = new BrowserWindow({
    width: 460, height: auto ? 520 : 180, title: "Clarity test",
    webPreferences: { backgroundThrottling: false },
  });
  await editor.loadURL("data:text/html," + encodeURIComponent(
    '<meta charset="UTF-8"><title>Clarity field test</title>' + (rich
      ? '<div id="draft" role="textbox" contenteditable="true"><p>We was here.</p></div>'
      : '<input id="draft" value="We was here.">') + '<input id="secure" aria-label="Message" type="password">' +
      (auto ? '<input aria-label="Search messages" value="Search"><input aria-label="Reply" value="Other">' : "") +
      composers.map(([, html]) => html).join(""),
  ));
  editor.focus();
  await edit(group ? "draft.removeAttribute('role'); draft.setAttribute('aria-label', 'Write a comment…')"
    : "draft.setAttribute('aria-label', 'Type a message')");
  await edit("draft.focus()");
  await wait(300);
  const hwnd = Number(editor.getNativeWindowHandle().readBigUInt64LE());
  const requests = [];
  const local = fixture && process.argv.includes("--local-engines");
  let checkLocal;
  if (local) {
    const {createLocalChecker, localFirst} = require("../../src/local-checker");
    const dictionary = createLocalChecker();
    const lt = require("../../src/language-tool").createLanguageTool();
    app.once("quit", () => { lt.stop(); dictionary.stop(); });
    lt.start();
    while (lt.status() === "starting") await wait(100);
    assert.equal(lt.status(), "ready");
    checkLocal = localFirst({
      analyze:dictionary.analyze, secondPass:lt.check, localOnly:()=>false,
      countLocal:()=>{}, remote:()=>assert.fail("unexpected AI fallback"),
    });
  }
  const copies = [];
  assistant = createFloatingGrammar({
    BrowserWindow: class extends BrowserWindow {
      constructor(options) { super(options); panel = this; }
    },
    ipcMain, screen,
    preferences: () => ({ tab: true, follow: !fixture || auto }),
    globalShortcut: {
      isRegistered: () => !!triggerTab,
      register: (key, callback) => {
        assert.equal(key, "Tab");
        triggerTab = callback;
        return true;
      },
      unregister: () => { triggerTab = null; },
    },
    copy: async (text) => { copies.push(text); return true; },
    connect() {
      const source = fs.readFileSync(path.join(__dirname, "../../src/field-session.ps1"), "utf8");
      const guard = "if ($window.ToInt64() -ne " + hwnd + ") { throw 'wrong foreground window' }";
      assert.ok(source.includes("function Connect-Field {"));
      let script = source.replace(/(function Connect-Field \{\s+\$window = [^\n]+\n)/, "$1    " + guard + "\n")
        .replace("} catch {", "} catch { [Console]::Error.WriteLine($_.InvocationInfo.ScriptLineNumber.ToString() + ' ' + $_.Exception.Message);");
      if (fixture) {
        // Exercise the document path even on Chromium versions exposing both patterns.
        if (rich && !chat && !group) script = script.replace("if ($info.ControlType -eq", "if ($false -and $info.ControlType -eq");
        const count = auto ? 4 + composers.length : 2;
        const setup = [
          "$root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]" + hwnd + ")",
          "$condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)",
          "if (" + Number(auto) + ") { $condition = [System.Windows.Automation.OrCondition]::new($condition, [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Group), [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ComboBox)) }",
          "for ($i=0;$i -lt 10;$i++) { $fields = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition); if ($fields.Count -eq " + count + ") {break}; Start-Sleep -Milliseconds 90 }",
          "if ($fields.Count -ne " + count + ") { throw 'Unexpected fixture inputs' }",
          "$fixture = $fields[" + (requests.length ? 1 : auto ? 3 : 0) + "]",
        ].join("\n");
        script = script.replace(guard, setup)
          // Synthetic edits have no corresponding OS input. Ignore unrelated
          // desktop activity here; interactive runs still require a real pause.
          .replaceAll("[ClarityFocus]::IsQuiet()", "$true")
          .replace("GetAsyncKeyState(button) < 0", "false")
          .replaceAll("[ClarityFocus]::GetForegroundWindow()", "([IntPtr]" + hwnd + ")")
          .replaceAll("[System.Windows.Automation.AutomationElement]::FocusedElement", "$fixture")
          .replace("!$info.HasKeyboardFocus -or", "");
        if (!requests.length && auto) {
          // Exercise the real eligibility checks using only synthetic controls
          // and a simulated click in the middle of their UIA bounds.
          script = script.replace("public static bool HasClick()", `
            public static void Simulate(IntPtr hwnd, int x, int y) {
                clicked = hwnd; point.x = x; point.y = y; tick = Environment.TickCount;
            }
            public static bool HasClick()`)
            .replace("$command = $line | ConvertFrom-Json", [
              "$command = $line | ConvertFrom-Json",
              "if ($command.follow -and $step -eq 0) {",
              "  $note = @{ClassName='RichEditD2DPT'; Name='Text editor'}",
              "  $chat = @{AutomationId='ComposeBox'; ClassName='RichEditBox'}",
              "  if (!(Test-Composer $note Notepad) -or !(Test-Composer $note Other)) {throw 'Text editor scope'}",
              "  if (!(Test-Composer $chat WhatsApp) -or !(Test-Composer $chat Other)) {throw 'ComposeBox scope'}",
              "  $chat.Name = 'Search'; $note.Name = 'Search'",
              "  if ((Test-Composer $chat WhatsApp) -or (Test-Composer $note Notepad)) {throw 'Search scope'}",
              "  $expected = @(" + composers.map(([allowed]) => "$" + allowed).join(",") + ")",
              "  for ($i=0; $i -lt $expected.Count; $i++) {",
              "    $fixture = $fields[$i+4]",
              "    $rect = $fixture.Current.BoundingRectangle",
              "    [ClarityFocus]::Simulate($window, $rect.Left+2, $rect.Top+2)",
              "    try { $match = [bool](Get-ClickedComposer) } catch { $match = $false }",
              "    if ($match -ne $expected[$i]) { [Console]::Error.WriteLine('Unexpected composer match at index ' + $i); throw 'Composer mismatch' }",
              "  }",
              "  [ClarityFocus]::ForgetClick()",
              "}",
              "if ($command.follow -and $step -lt 4) {",
              "  $fixture = $fields[@(0,1,2,0)[$step]]",
              "  $rect = $fixture.Current.BoundingRectangle",
              "  if ($step -gt 0) { [ClarityFocus]::Simulate($window, $rect.Left+2, $rect.Top+2) }",
              "  $step++",
              "}",
            ].join("\n")).replace("$follow = $false", "$step = 0; $follow = $false");
        } else if (!requests.length) {
          script = script.replace("$command = $line | ConvertFrom-Json", [
            "$command = $line | ConvertFrom-Json",
            "if ($command.action -eq 'switch') { $switched = $true }",
            "if (!$switched -and $command.action -eq 'read') { [Console]::WriteLine('{\"status\":\"waiting\"}'); continue }",
          ].join("\n"));
        }
      }
      const tempScript = path.join(app.getPath("temp"), "clarity-field-fixture-" + process.pid + "-" + (++scriptId) + ".ps1");
      fs.writeFileSync(tempScript, script, "utf8");
      const child = spawn("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", tempScript,
      ], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
      child.once("exit", () => { try { fs.rmSync(tempScript, { force: true }); } catch {} });
      return child;
    },
    check: async (text, current) => {
      requests.push(text);
      if (local) return checkLocal(text, current);
      return { ok: true, result: { text: text.replace(" was ", " were ") } };
    },
  });
  assistant.show();
  await until("document.body.dataset.status === 'ready'");
  await capture("ready");
  const compactSize = panel.getContentSize();
  await click("link");
  if (auto) await until("document.body.dataset.status === 'waiting' || document.body.dataset.status === 'idle'");
  if (fixture && !auto) {
    await until("!buttons['switch-field'].hidden");
    await click("switch-field");
  }
  await until("preview.textContent === 'We were here.'");
  if (!fixture) assert.ok(editor.isFocused());
  assert.deepEqual(requests, ["We was here."]);
  const writable = !rich || chat;
  assert.equal(await read("!buttons.accept.hidden"), writable);
  if (writable) {
    await click("accept");
    await until("document.body.dataset.status === 'applying'");
  }
  await edit(rich ? "getSelection().selectAllChildren(draft)" : "draft.select()");
  await editor.webContents.insertText("They was here.");
  const value = rich ? "draft.textContent" : "draft.value";
  assert.equal(await edit(value), "They was here.");
  await until("preview.textContent === 'They were here.'");
  assert.equal(await edit(value), "They was here.");
  assert.deepEqual(requests, ["We was here.", "They was here."]);
  if (writable) await until("!tabBadge.hidden");
  else assert.equal(triggerTab, undefined);
  await capture("suggestion");
  await click("copy");
  await until("document.body.dataset.status === 'copied'");
  assert.equal(await edit(value), "They was here.");
  assert.deepEqual(copies, ["They were here."]);
  await click("pause");
  await until("document.body.dataset.status === 'paused'");
  await capture("paused");
  await click("toggle-options");
  await until("!optionsCard.hidden");
  await capture("options");
  await click("toggle-options");
  await until("optionsCard.hidden");
  await edit(rich ? "getSelection().selectAllChildren(draft)" : "draft.select()");
  const original = local ? "can you clean up these mess?" : "You was here.";
  const corrected = local ? "Can you clean up this mess?" : "You were here.";
  await editor.webContents.insertText(original);
  await wait(1000);
  assert.equal(requests.length, 2);
  assistant.toggle();
  await until("preview.textContent === " + JSON.stringify(corrected));
  if (writable) {
    await edit(`window.changes = 0; window.sends = 0;
      window.observedDraft = null;
      new MutationObserver(() => { window.observedDraft = draft.textContent; })
        .observe(draft, { subtree: true, childList: true, characterData: true });
      draft.addEventListener("input", () => window.changes++);
      draft.addEventListener("keydown", (event) => { if (event.key === "Enter") window.sends++; })`);
    await until("!tabBadge.hidden");
    triggerTab();
    assert.equal(triggerTab, null);
    await until("document.body.dataset.status === 'applied'");
    assert.equal(await edit(value), corrected);
    assert.equal(await edit("window.sends"), 0);
    if (chat) {
      assert.equal(await edit("window.observedDraft"), corrected);
      console.log("Rich editor events", await edit("({inputs:window.changes, html:draft.innerHTML})"));
    } else {
      assert.ok(await edit("window.changes > 0"), "The editor must receive an input event");
    }
    assert.deepEqual(copies, ["They were here."]);
    assert.equal(requests.length, 3);
  } else {
    await click("ignore");
    await until("document.body.dataset.status === 'idle'");
  }
  await capture("live");
  assistant.stop();
  await edit("secure.focus()");
  assistant.toggle();
  await until("document.body.dataset.status === 'waiting'");
  assert.equal(await read("buttons['switch-field'].hidden"), auto);
  await capture("standby");
  assert.ok(await read("label.scrollWidth <= label.clientWidth"), "The Waiting label must fit alongside the connection controls");
  assert.equal(requests.length, 3);
  await click("write");
  await until("!reply.hidden");
  await capture("draft");
  await read("reply.value='Hello!\\nWe was here.'; reply.dispatchEvent(new Event('input'))");
  await wait(650);
  assert.equal(requests.length, 3);
  await click("resume");
  await until("preview.textContent === 'We were here.'");
  await capture("reply");
  await click("copy");
  await until("document.body.dataset.status === 'copied'");
  assert.equal(copies.at(-1), "Hello!\nWe were here.");
  await click("next");
  await until("reply.value === '' && document.body.dataset.status === 'idle'");
  await read("reply.value='They was here.'; reply.dispatchEvent(new Event('input'))");
  await until("preview.textContent === 'They were here.'");
  await click("back");
  await until("document.body.dataset.status === 'waiting'");
  await click("write");
  await until("!reply.hidden && reply.value === 'They was here.'");
  await until("preview.textContent === 'They were here.'");
  await click("pause");
  await until("resumeText.textContent === 'Resume' && !buttons.resume.hidden");
  if (fixture) {
    panel.setContentSize(...compactSize);
    const appName = "T3 Code (Beta)";
    panel.webContents.send("field-state", { status: "idle", linked: true, app: appName });
    await until("label.title === " + JSON.stringify(appName));
    assert.equal(await read("label.textContent"), appName);
    assert.ok(await read("label.scrollWidth <= label.clientWidth && label.offsetHeight <= header.clientHeight"));
    await capture("connected-app");
    const longName = "An application name too long for the compact assistant pill";
    panel.webContents.send("field-state", { status: "idle", linked: true, app: longName });
    await until("label.title === " + JSON.stringify(longName));
    assert.equal(await read("label.textContent"), "Live");
  }
  console.log(fixture ? "FIELD_FIXTURE_OK" : "FIELD_CHECK_OK");
}).then(() => { assistant.stop(); app.exit(0); }).catch((err) => {
  console.error(err);
  assistant?.stop();
  app.exit(1);
});
