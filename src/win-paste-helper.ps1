Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class ClarityPersistentPaste {
  private const int SW_RESTORE = 9;
  private const uint INPUT_KEYBOARD = 1;
  private const uint KEYEVENTF_KEYUP = 0x0002;

  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool BringWindowToTop(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(
    IntPtr hWnd,
    IntPtr lpdwProcessId
  );

  [DllImport("kernel32.dll")]
  public static extern uint GetCurrentThreadId();

  [DllImport("user32.dll")]
  public static extern bool AttachThreadInput(
    uint idAttach,
    uint idAttachTo,
    bool fAttach
  );

  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern uint SendInput(
    uint nInputs,
    INPUT[] pInputs,
    int cbSize
  );

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)]
    public MOUSEINPUT mi;

    [FieldOffset(0)]
    public KEYBDINPUT ki;

    [FieldOffset(0)]
    public HARDWAREINPUT hi;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL;
    public ushort wParamH;
  }

  public static bool IsKeyDown(int virtualKey) {
    return (GetAsyncKeyState(virtualKey) & 0x8000) != 0;
  }

  public static bool Activate(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) {
      return false;
    }

    IntPtr foreground = GetForegroundWindow();

    uint currentThread = GetCurrentThreadId();
    uint foregroundThread =
      foreground == IntPtr.Zero
        ? 0
        : GetWindowThreadProcessId(foreground, IntPtr.Zero);
    uint targetThread =
      GetWindowThreadProcessId(hWnd, IntPtr.Zero);

    bool attachedForeground = false;
    bool attachedTarget = false;

    try {
      if (foregroundThread != 0 && foregroundThread != currentThread) {
        attachedForeground =
          AttachThreadInput(currentThread, foregroundThread, true);
      }

      if (targetThread != 0 && targetThread != currentThread) {
        attachedTarget =
          AttachThreadInput(currentThread, targetThread, true);
      }

      if (IsIconic(hWnd)) {
        ShowWindowAsync(hWnd, SW_RESTORE);
      }

      BringWindowToTop(hWnd);
      SetForegroundWindow(hWnd);

      return GetForegroundWindow() == hWnd;
    }
    finally {
      if (attachedTarget) {
        AttachThreadInput(currentThread, targetThread, false);
      }

      if (attachedForeground) {
        AttachThreadInput(currentThread, foregroundThread, false);
      }
    }
  }

  private static INPUT KeyboardInput(ushort virtualKey, bool keyUp) {
    INPUT input = new INPUT();

    input.type = INPUT_KEYBOARD;
    input.U.ki.wVk = virtualKey;
    input.U.ki.dwFlags = keyUp ? KEYEVENTF_KEYUP : 0;

    return input;
  }

  public static bool SendCleanCtrlV() {
    ushort[] releaseKeys = new ushort[] {
      0xA2, // Left Ctrl
      0xA3, // Right Ctrl
      0xA4, // Left Alt
      0xA5, // Right Alt
      0xA0, // Left Shift
      0xA1, // Right Shift
      0x5B, // Left Windows
      0x5C, // Right Windows
      0x11, // Generic Ctrl
      0x12, // Generic Alt
      0x10  // Generic Shift
    };

    INPUT[] inputs = new INPUT[releaseKeys.Length + 4];
    int index = 0;

    foreach (ushort key in releaseKeys) {
      inputs[index++] = KeyboardInput(key, true);
    }

    inputs[index++] = KeyboardInput(0x11, false); // Ctrl down
    inputs[index++] = KeyboardInput(0x56, false); // V down
    inputs[index++] = KeyboardInput(0x56, true);  // V up
    inputs[index++] = KeyboardInput(0x11, true);  // Ctrl up

    uint sent = SendInput(
      (uint)inputs.Length,
      inputs,
      Marshal.SizeOf(typeof(INPUT))
    );

    return sent == (uint)inputs.Length;
  }
}
"@;

function Write-ClarityPasteResponse {
  param(
    [Parameter(Mandatory = $true)]
    $Response
  );

  $json = $Response | ConvertTo-Json -Compress;
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json);
  $line = [Convert]::ToBase64String($bytes);

  [Console]::Out.WriteLine($line);
  [Console]::Out.Flush();
}

[Console]::Out.WriteLine('READY');
[Console]::Out.Flush();

while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ([string]::IsNullOrWhiteSpace($line)) {
    continue;
  }

  $requestId = 0;

  try {
    $requestBytes = [Convert]::FromBase64String($line);
    $requestJson =
      [System.Text.Encoding]::UTF8.GetString($requestBytes);
    $request = $requestJson | ConvertFrom-Json;

    $requestId = [Int64]$request.id;
    $targetHwnd = [Int64]$request.targetHwnd;

    if (
      $targetHwnd -le 0 -or
      -not [ClarityPersistentPaste]::IsWindow([IntPtr]$targetHwnd)
    ) {
      Write-ClarityPasteResponse @{
        id = $requestId
        ok = $false
        reason = 'invalid-target'
        focusMs = 0
        modifierWaitMs = 0
        sendMs = 0
      };

      continue;
    }

    $focusTimer =
      [System.Diagnostics.Stopwatch]::StartNew();

    $activated = $false;

    while ($focusTimer.ElapsedMilliseconds -lt 350) {
      $activated =
        [ClarityPersistentPaste]::Activate(
          [IntPtr]$targetHwnd
        );

      if ($activated) {
        break;
      }

      Start-Sleep -Milliseconds 5;
    }

    $focusMs = [Int32]$focusTimer.ElapsedMilliseconds;

    if (-not $activated) {
      Write-ClarityPasteResponse @{
        id = $requestId
        ok = $false
        reason = 'focus-failed'
        focusMs = $focusMs
        modifierWaitMs = 0
        sendMs = 0
      };

      continue;
    }

    $modifierWaitMs = 0;

    $sendTimer =
      [System.Diagnostics.Stopwatch]::StartNew();

    $sent = [ClarityPersistentPaste]::SendCleanCtrlV();

    $sendMs =
      [Int32]$sendTimer.ElapsedMilliseconds;

    if ($sent) {
      Write-ClarityPasteResponse @{
        id = $requestId
        ok = $true
        reason = 'paste-sent'
        focusMs = $focusMs
        modifierWaitMs = $modifierWaitMs
        modifierStrategy = 'clean-sendinput'
        sendMs = $sendMs
      };
    }
    else {
      $lastError =
        [Runtime.InteropServices.Marshal]::GetLastWin32Error();

      $inputSize =
        [Runtime.InteropServices.Marshal]::SizeOf(
          [type][ClarityPersistentPaste+INPUT]
        );

      Write-ClarityPasteResponse @{
        id = $requestId
        ok = $false
        reason = 'send-failed'
        focusMs = $focusMs
        modifierWaitMs = $modifierWaitMs
        modifierStrategy = 'clean-sendinput'
        sendMs = $sendMs
        lastError = [Int32]$lastError
        inputSize = [Int32]$inputSize
      };
    }
  }
  catch {
    Write-ClarityPasteResponse @{
      id = $requestId
      ok = $false
      reason = 'helper-error'
      message = $_.Exception.Message
      focusMs = 0
      modifierWaitMs = 0
      sendMs = 0
    };
  }
}
