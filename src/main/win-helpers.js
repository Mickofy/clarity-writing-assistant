const { execFile, spawn } = require("node:child_process");
const path = require("node:path");
const { acceleratorToWindowsVirtualKeys } = require("./settings");

function unpackedPath(relativePath) {
  return path.join(__dirname, "..", relativePath)
    .replace(/\.asar([\\/])/, ".asar.unpacked$1");
}

function createPersistentPsHelper({
  scriptPath,
  startTimeoutMs,
  requestTimeoutMs,
  label,
}) {
  let childProcess = null;
  let ready = false;
  let startPromise = null;
  let requestSeq = 0;
  const pending = new Map();

  function rejectAll(error) {
    for (const [id, entry] of pending.entries()) {
      pending.delete(id);
      clearTimeout(entry.timer);
      try {
        entry.reject(error);
      } catch {}
    }
  }

  function stop() {
    const child = childProcess;
    childProcess = null;
    ready = false;
    startPromise = null;
    rejectAll(new Error(`${label} stopped.`));
    if (child && !child.killed) {
      try {
        child.kill();
      } catch {}
    }
  }

  function handleResponseLine(line) {
    const value = String(line || "").trim();
    if (!value || value === "READY") return;
    try {
      const json = Buffer.from(value, "base64").toString("utf8");
      const payload = JSON.parse(json);
      const id = Number(payload?.id);
      if (!Number.isFinite(id)) return;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      entry.resolve(payload);
    } catch {
      console.warn(`Could not parse ${label} response.`);
    }
  }

  function start() {
    if (process.platform !== "win32") {
      return Promise.resolve(false);
    }
    if (childProcess && !childProcess.killed && ready) {
      return Promise.resolve(true);
    }
    if (startPromise) {
      return startPromise;
    }

    startPromise = new Promise((resolve) => {
      const child = spawn(
        "powershell.exe",
        [
          "-NoLogo",
          "-NoProfile",
          "-Sta",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-OutputFormat",
          "Text",
          "-WindowStyle",
          "Hidden",
          "-File",
          scriptPath,
        ],
        {
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        },
      );

      childProcess = child;
      ready = false;
      let stdoutBuffer = "";
      let settled = false;

      const finishStart = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(startTimer);
        if (child !== childProcess) {
          resolve(false);
          return;
        }
        ready = Boolean(ok);
        if (!ok) startPromise = null;
        resolve(Boolean(ok));
      };

      const startTimer = setTimeout(() => {
        console.warn(`${label} did not become ready in time.`);
        if (child === childProcess) {
          try { child.kill(); } catch {}
          childProcess = null;
          ready = false;
          startPromise = null;
        }
        finishStart(false);
      }, startTimeoutMs);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdoutBuffer += String(chunk || "");
        while (true) {
          const newlineIndex = stdoutBuffer.indexOf("\n");
          if (newlineIndex < 0) break;
          const line = stdoutBuffer.slice(0, newlineIndex).replace(/\r$/, "").trim();
          stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
          if (!line) continue;
          if (line === "READY") {
            finishStart(true);
            continue;
          }
          handleResponseLine(line);
        }
      });

      // PowerShell errors can include captured text and local paths.
      child.stderr.on("error", () => {});
      child.stderr.resume();

      child.on("error", (error) => {
        console.warn(`Could not start ${label}.`);
        if (child === childProcess) {
          childProcess = null;
          ready = false;
          startPromise = null;
        }
        rejectAll(error);
        finishStart(false);
      });

      child.on("exit", (code, signal) => {
        if (child === childProcess) {
          childProcess = null;
          ready = false;
          startPromise = null;
          rejectAll(
            new Error(`${label} exited (${code ?? "null"}/${signal ?? "none"}).`),
          );
        }
        if (!settled) finishStart(false);
      });
    });

    return startPromise;
  }

  async function send(body, timeoutMs = requestTimeoutMs) {
    const isReady = await start();
    if (!isReady || !childProcess || childProcess.killed || !ready) {
      throw new Error(`${label} is unavailable.`);
    }
    const child = childProcess;
    const id = ++requestSeq;
    const encoded = Buffer.from(JSON.stringify({ id, ...body }), "utf8").toString("base64");

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        if (child === childProcess) stop();
        reject(new Error(`${label} timed out.`));
      }, timeoutMs);

      pending.set(id, { timer, resolve, reject });
      child.stdin.write(`${encoded}\n`, "utf8", (error) => {
        if (!error) return;
        const entry = pending.get(id);
        if (entry) {
          pending.delete(id);
          clearTimeout(entry.timer);
          entry.reject(error);
        }
      });
    });
  }

  return {
    start,
    stop,
    send,
    isReady: () => Boolean(childProcess && !childProcess.killed && ready),
  };
}

function runPowerShell(script, timeout = 3000, input = "") {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-Sta",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        script,
      ],
      { windowsHide: true, timeout },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(String(stdout || "").trim());
      },
    );
    // Keep replacement text out of process listings and command-line logs.
    child.stdin.on("error", reject);
    child.stdin.end(input);
  });
}

function createWindowsHelpers({
  clipboardHelpers,
  getMainWindow,
  getOpenRequestId,
  getNativeWindowHandle,
  getLastExternalWindowHandle,
  placeWindow,
  delay,
}) {
  const captureHelper = createPersistentPsHelper({
    scriptPath: unpackedPath("win-capture-helper.ps1"),
    startTimeoutMs: 7000,
    requestTimeoutMs: 2000,
    label: "Persistent selected-text helper",
  });

  const pasteHelper = createPersistentPsHelper({
    scriptPath: unpackedPath("win-paste-helper.ps1"),
    startTimeoutMs: 2500,
    requestTimeoutMs: 1500,
    label: "Persistent Replace Selection helper",
  });

  const PASTE_CLIPBOARD_RESTORE_DELAY_MS = 700;
  let pendingReplaceClipboardRestore = null;

  async function getForegroundWindowHandle() {
    if (process.platform !== "win32") return null;

    if (captureHelper.isReady()) {
      try {
        const res = await captureHelper.send({ action: "foreground" }, 500);
        const hwnd = Number(res?.hwnd);
        if (Number.isFinite(hwnd) && hwnd > 0) return hwnd;
        return null;
      } catch {
        // Fall through to one-shot lookup if the helper stopped unexpectedly.
      }
    }

    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ForegroundWindowReader {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
}
"@;
[ForegroundWindowReader]::GetForegroundWindow().ToInt64()
`;
    try {
      const output = await runPowerShell(script);
      const hwnd = Number(output);
      return Number.isFinite(hwnd) && hwnd > 0 ? hwnd : null;
    } catch {
      return null;
    }
  }

  async function readSelectedTextViaUIAutomation(targetHwnd) {
    if (process.platform !== "win32" || !targetHwnd) {
      return { ok: false, text: "", reason: "uia-unavailable" };
    }

    const script = `
Add-Type -AssemblyName UIAutomationClient;
Add-Type -AssemblyName UIAutomationTypes;

$root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]${targetHwnd});
if ($null -eq $root) { exit }

$condition = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::IsTextPatternAvailableProperty,
  $true
);

$elements = $root.FindAll(
  [System.Windows.Automation.TreeScope]::Descendants,
  $condition
);

foreach ($element in $elements) {
  try {
    $patternObject = $null;
    if (
      $element.TryGetCurrentPattern(
        [System.Windows.Automation.TextPattern]::Pattern,
        [ref]$patternObject
      )
    ) {
      $ranges = ([System.Windows.Automation.TextPattern]$patternObject).GetSelection();
      foreach ($range in $ranges) {
        $value = $range.GetText(-1);
        if ($value -and $value.Trim().Length -gt 0) {
          $bytes = [System.Text.Encoding]::UTF8.GetBytes($value.Trim());
          [Convert]::ToBase64String($bytes);
          exit
        }
      }
    }
  } catch {}
}
`;
    try {
      const encoded = await runPowerShell(script, 4500);
      if (!encoded) return { ok: false, text: "", reason: "uia-no-selection" };
      const text = Buffer.from(encoded, "base64").toString("utf8").trim();
      if (!text) return { ok: false, text: "", reason: "uia-no-selection" };
      return { ok: true, text, reason: "uia-selection" };
    } catch {
      return { ok: false, text: "", reason: "uia-failed" };
    }
  }

  async function captureSelectedText(targetHwnd) {
    if (process.platform !== "win32") {
      return { ok: false, text: "", reason: "unsupported-platform" };
    }
    if (!targetHwnd) {
      return { ok: false, text: "", reason: "no-source-window" };
    }

    const marker = `__CLARITY_SELECTION_${Date.now()}_${Math.random().toString(36).slice(2)}__`;
    const markerBase64 = Buffer.from(marker, "utf8").toString("base64");

    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ClaritySelectionCapture {
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@;
Add-Type -AssemblyName System.Windows.Forms;
$marker = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${markerBase64}'));
$snapshot = $null;
$copied = '';
try {
  try { $snapshot = [System.Windows.Forms.Clipboard]::GetDataObject(); } catch {}
  [System.Windows.Forms.Clipboard]::SetText($marker);
  [ClaritySelectionCapture]::SetForegroundWindow([IntPtr]${targetHwnd}) | Out-Null;
  Start-Sleep -Milliseconds 110;
  [System.Windows.Forms.SendKeys]::SendWait('^c');
  Start-Sleep -Milliseconds 180;
  try { $copied = [System.Windows.Forms.Clipboard]::GetText(); } catch { $copied = ''; }
} finally {
  try {
    if ($null -ne $snapshot) { [System.Windows.Forms.Clipboard]::SetDataObject($snapshot, $true); }
    else { [System.Windows.Forms.Clipboard]::Clear(); }
  } catch {}
}
if ($copied -and $copied -ne $marker -and $copied.Trim().Length -gt 0) {
  [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($copied.Trim()));
}
`;
    try {
      const encoded = await runPowerShell(script, 5000);
      if (!encoded) return { ok: false, text: "", reason: "no-selection" };
      const text = Buffer.from(encoded, "base64").toString("utf8").trim();
      if (!text) return { ok: false, text: "", reason: "no-selection" };
      return { ok: true, text, reason: "selection" };
    } catch {
      console.warn("Selected-text capture failed.");
      return { ok: false, text: "", reason: "capture-failed" };
    }
  }

  async function captureSelectedTextWithPersistentHelper(shortcutAccelerator = "") {
    if (process.platform !== "win32") {
      throw new Error("Persistent selected-text helper is only available on Windows.");
    }

    const timing = {
      snapshotMs: 0,
      helperMs: 0,
      focusWaitMs: null,
      shortcutReleaseWaitMs: null,
      shortcutReleased: null,
      shortcutKeyCount: null,
      triggerKeyCount: null,
      modifierKeyCount: null,
      heldModifierCount: null,
      modifierNeutralized: null,
      modifierRestoreOk: null,
      usedFallbackTarget: null,
      copyWaitMs: null,
      focusReady: null,
      modifiersReleased: null,
      readMs: 0,
      restoreMs: 0,
    };

    const snapshotStarted = Date.now();
    const clipboardSnapshot = await clipboardHelpers.snapshotClipboardForPersistentCapture();
    timing.snapshotMs = Date.now() - snapshotStarted;

    const selfHwnd = getNativeWindowHandle() || 0;
    const lastExternal = getLastExternalWindowHandle();
    const fallbackTargetHwnd =
      Number.isFinite(Number(lastExternal)) && Number(lastExternal) > 0
        ? Number(lastExternal)
        : 0;
    const shortcutKeyCodes = acceleratorToWindowsVirtualKeys(shortcutAccelerator);

    let payload = null;
    let text = "";
    let restoreNeeded = false;

    try {
      const helperStarted = Date.now();
      payload = await captureHelper.send({
        selfHwnd,
        fallbackTargetHwnd,
        shortcutAccelerator,
        shortcutKeyCodes,
      });
      timing.helperMs = Date.now() - helperStarted;

      for (const field of [
        "focusWaitMs",
        "shortcutReleaseWaitMs",
        "shortcutKeyCount",
        "triggerKeyCount",
        "modifierKeyCount",
        "heldModifierCount",
        "copyWaitMs",
      ]) {
        timing[field] = Number.isFinite(Number(payload?.[field])) ? Number(payload[field]) : null;
      }
      for (const field of [
        "shortcutReleased",
        "modifierNeutralized",
        "modifierRestoreOk",
        "usedFallbackTarget",
        "focusReady",
        "modifiersReleased",
      ]) {
        timing[field] = typeof payload?.[field] === "boolean" ? payload[field] : null;
      }

      if (payload?.reason === "helper-error") {
        throw new Error("Persistent selected-text helper reported an internal error.");
      }

      restoreNeeded = Boolean(payload?.clipboardChanged);
      if (restoreNeeded) {
        const readStarted = Date.now();
        text = (await clipboardHelpers.readClipboardText()).trim();
        timing.readMs = Date.now() - readStarted;
      }
    } finally {
      if (restoreNeeded) {
        const restoreStarted = Date.now();
        try {
          await clipboardHelpers.restoreClipboardAfterPersistentCapture(clipboardSnapshot);
        } catch {
          console.warn("Could not restore clipboard after persistent capture.");
        }
        timing.restoreMs = Date.now() - restoreStarted;
      }
    }

    const targetHwnd = Number(payload?.hwnd);
    const resolvedTargetHwnd =
      Number.isFinite(targetHwnd) && targetHwnd > 0 ? targetHwnd : null;
    const ok = Boolean(payload?.clipboardChanged && text);

    return {
      ok,
      text,
      reason: ok
        ? "selection"
        : ["no-source-window", "shortcut-trigger-still-held", "modifier-neutralize-failed"].includes(payload?.reason)
          ? payload.reason
          : "no-selection",
      targetHwnd: resolvedTargetHwnd,
      timing,
    };
  }

  async function captureSelectedTextFromForeground(shortcutAccelerator = "") {
    const started = Date.now();
    try {
      const result = await captureSelectedTextWithPersistentHelper(shortcutAccelerator);
      console.log(
        "[CLARITY CAPTURE PERF]",
        JSON.stringify({
          path: "persistent-helper",
          ms: Date.now() - started,
          ...result.timing,
          shortcut: shortcutAccelerator || null,
          ok: result.ok,
          reason: result.reason,
        }),
      );
      return result;
    } catch {
      console.warn("Using fallback after selected-text capture failed.");
      const fallbackStarted = Date.now();
      const targetHwnd = getLastExternalWindowHandle();
      const result = targetHwnd
        ? await captureSelectedText(targetHwnd)
        : { ok: false, text: "", reason: "capture-failed" };
      captureHelper.start().catch(() => {});
      console.log(
        "[CLARITY CAPTURE PERF]",
        JSON.stringify({
          path: "one-shot-fallback",
          helperAttemptMs: fallbackStarted - started,
          fallbackMs: Date.now() - fallbackStarted,
          totalMs: Date.now() - started,
          ok: result.ok,
          reason: result.reason,
        }),
      );
      return { ...result, targetHwnd: targetHwnd || null };
    }
  }

  async function refreshSelectedText() {
    const requestId = getOpenRequestId();
    const lastExternalWindowHandle = getLastExternalWindowHandle();
    if (!lastExternalWindowHandle) {
      return { ok: false, text: "", reason: "no-source-window" };
    }
    const uiaResult = await readSelectedTextViaUIAutomation(lastExternalWindowHandle);
    if (uiaResult.ok) return uiaResult;

    const fallbackResult = await captureSelectedText(lastExternalWindowHandle);
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed() && getOpenRequestId() === requestId) {
      mainWindow.show();
      mainWindow.focus();
    }
    return fallbackResult;
  }

  async function acquireReplaceClipboardSnapshot() {
    if (pendingReplaceClipboardRestore) {
      const pending = pendingReplaceClipboardRestore;
      pendingReplaceClipboardRestore = null;
      clearTimeout(pending.timer);
      return { snapshot: pending.snapshot, reusedPendingSnapshot: true };
    }
    return {
      snapshot: await clipboardHelpers.snapshotClipboardForPersistentCapture(),
      reusedPendingSnapshot: false,
    };
  }

  function scheduleReplaceClipboardRestore(snapshot, temporaryText) {
    const token = Symbol("clarity-replace-clipboard-restore");
    const timer = setTimeout(async () => {
      if (
        !pendingReplaceClipboardRestore ||
        pendingReplaceClipboardRestore.token !== token
      ) {
        return;
      }
      pendingReplaceClipboardRestore = null;
      try {
        const stillOwned =
          (await clipboardHelpers.readClipboardText()) === String(temporaryText ?? "");
        if (!stillOwned) return;
        await clipboardHelpers.restoreClipboardAfterPersistentCapture(snapshot);
      } catch {
        console.warn("Could not restore clipboard after Replace Selection.");
      }
    }, PASTE_CLIPBOARD_RESTORE_DELAY_MS);
    timer.unref?.();
    pendingReplaceClipboardRestore = {
      token,
      timer,
      snapshot,
      temporaryText: String(temporaryText ?? ""),
    };
  }

  async function replaceSelectionOneShotFallback(value, requestId) {
    const targetHwnd = Number(getLastExternalWindowHandle());
    if (!Number.isFinite(targetHwnd) || targetHwnd <= 0) {
      return {
        ok: false,
        error: "The source window is no longer available. Use Copy instead.",
      };
    }

    const valueBase64 = Buffer.from(value, "utf8").toString("base64");
    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ClarityPasteTarget {
  private const int SW_RESTORE = 9;
  private const uint INPUT_KEYBOARD = 1;
  private const uint KEYEVENTF_KEYUP = 0x0002;
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
  public static bool IsKeyDown(int vKey) { return (GetAsyncKeyState(vKey) & 0x8000) != 0; }
  public static bool Activate(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
    IntPtr fg = GetForegroundWindow();
    uint curT = GetCurrentThreadId();
    uint fgT = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, IntPtr.Zero);
    uint tgT = GetWindowThreadProcessId(hWnd, IntPtr.Zero);
    bool af = false, at = false;
    try {
      if (fgT != 0 && fgT != curT) af = AttachThreadInput(curT, fgT, true);
      if (tgT != 0 && tgT != curT) at = AttachThreadInput(curT, tgT, true);
      if (IsIconic(hWnd)) ShowWindowAsync(hWnd, SW_RESTORE);
      BringWindowToTop(hWnd);
      SetForegroundWindow(hWnd);
      return GetForegroundWindow() == hWnd;
    } finally {
      if (at) AttachThreadInput(curT, tgT, false);
      if (af) AttachThreadInput(curT, fgT, false);
    }
  }
  public static bool SendCtrlV() {
    INPUT[] inputs = new INPUT[4];
    inputs[0].type = INPUT_KEYBOARD; inputs[0].U.ki.wVk = 0x11;
    inputs[1].type = INPUT_KEYBOARD; inputs[1].U.ki.wVk = 0x56;
    inputs[2].type = INPUT_KEYBOARD; inputs[2].U.ki.wVk = 0x56; inputs[2].U.ki.dwFlags = KEYEVENTF_KEYUP;
    inputs[3].type = INPUT_KEYBOARD; inputs[3].U.ki.wVk = 0x11; inputs[3].U.ki.dwFlags = KEYEVENTF_KEYUP;
    return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) == (uint)inputs.Length;
  }
}
"@;
Add-Type -AssemblyName System.Windows.Forms;
$value = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));
$target = [IntPtr]${targetHwnd};
$snapshot = $null; $activated = $false; $sent = $false; $success = $false;
try {
  try { $snapshot = [System.Windows.Forms.Clipboard]::GetDataObject(); } catch {}
  [System.Windows.Forms.Clipboard]::SetText($value);
  $focusDeadline = [DateTime]::UtcNow.AddMilliseconds(700);
  do {
    $activated = [ClarityPasteTarget]::Activate($target);
    if (-not $activated) { Start-Sleep -Milliseconds 25; }
  } while (-not $activated -and [DateTime]::UtcNow -lt $focusDeadline);
  if ($activated) {
    $releaseDeadline = [DateTime]::UtcNow.AddMilliseconds(400);
    while (([ClarityPasteTarget]::IsKeyDown(0x11) -or [ClarityPasteTarget]::IsKeyDown(0x12) -or [ClarityPasteTarget]::IsKeyDown(0x10)) -and [DateTime]::UtcNow -lt $releaseDeadline) {
      Start-Sleep -Milliseconds 10;
    }
    Start-Sleep -Milliseconds 60;
    $sent = [ClarityPasteTarget]::SendCtrlV();
    if ($sent) { Start-Sleep -Milliseconds 700; $success = $true; }
  }
} finally {
  try {
    if ($null -ne $snapshot) { [System.Windows.Forms.Clipboard]::SetDataObject($snapshot, $true); }
    else { [System.Windows.Forms.Clipboard]::Clear(); }
  } catch {}
}
if ($success) { 'OK' } elseif (-not $activated) { 'FAIL_FOCUS' } else { 'FAIL_SEND' }
`;

    if (getOpenRequestId() === requestId) getMainWindow()?.hide();
    await delay(120);

    try {
      const output = (await runPowerShell(script, 6500, valueBase64)).trim();
      if (output === "OK") return { ok: true };
    } catch {
      console.warn("Replace selection fallback failed.");
    }

    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed() && getOpenRequestId() === requestId) {
      placeWindow();
      mainWindow.show();
      mainWindow.focus();
    }
    return {
      ok: false,
      error: "Could not replace the selected text. Use Copy instead.",
    };
  }

  async function replaceSelection(text) {
    const requestId = getOpenRequestId();
    const started = Date.now();
    const value = typeof text === "string" ? text : "";
    if (!value.trim()) {
      return { ok: false, error: "There is no result to replace." };
    }

    const targetHwnd = Number(getLastExternalWindowHandle());
    if (!Number.isFinite(targetHwnd) || targetHwnd <= 0) {
      return {
        ok: false,
        error: "The source window is no longer available. Use Copy instead.",
      };
    }

    let clipboardSnapshot = null;
    let temporaryClipboardWritten = false;

    try {
      const acquired = await acquireReplaceClipboardSnapshot();
      clipboardSnapshot = acquired.snapshot;
      const written = await clipboardHelpers.writeClipboardText(value);
      if (!written) {
        throw new Error("Could not place the replacement text on the clipboard.");
      }
      temporaryClipboardWritten = true;

      if (getOpenRequestId() === requestId) getMainWindow()?.hide();
      const result = await pasteHelper.send({ targetHwnd });
      if (!result?.ok) {
        throw new Error(`Persistent helper did not paste (${result?.reason || "unknown"}).`);
      }

      scheduleReplaceClipboardRestore(clipboardSnapshot, value);
      clipboardSnapshot = null;
      console.log("[CLARITY REPLACE PERF]", JSON.stringify({
        path: "persistent-helper",
        totalMs: Date.now() - started,
        focusMs: result.focusMs ?? null,
        sendMs: result.sendMs ?? null,
      }));
      return { ok: true };
    } catch {
      console.warn("Using fallback after fast Replace Selection failed.");
      if (temporaryClipboardWritten && clipboardSnapshot) {
        try {
          await clipboardHelpers.restoreClipboardAfterPersistentCapture(clipboardSnapshot);
        } catch {}
      }
      return replaceSelectionOneShotFallback(value, requestId);
    }
  }

  return {
    startCaptureHelper: captureHelper.start,
    stopCaptureHelper: captureHelper.stop,
    startPasteHelper: pasteHelper.start,
    stopPasteHelper: pasteHelper.stop,
    getForegroundWindowHandle,
    captureSelectedTextFromForeground,
    refreshSelectedText,
    replaceSelection,
  };
}

module.exports = { createPersistentPsHelper, createWindowsHelpers };
