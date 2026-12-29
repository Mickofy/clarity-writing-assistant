$ErrorActionPreference = 'Stop';
$ProgressPreference = 'SilentlyContinue';
$InformationPreference = 'SilentlyContinue';
$VerbosePreference = 'SilentlyContinue';

Add-Type -AssemblyName System.Windows.Forms;

Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class ClarityPersistentCapture {
  private const uint INPUT_KEYBOARD = 1;
  private const uint KEYEVENTF_KEYUP = 0x0002;

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsWindow(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetClipboardSequenceNumber();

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

  public static bool SendVirtualKey(int virtualKey, bool keyUp) {
    INPUT[] inputs = new INPUT[1];

    inputs[0].type = INPUT_KEYBOARD;
    inputs[0].U.ki.wVk = (ushort)virtualKey;
    inputs[0].U.ki.dwFlags = keyUp ? KEYEVENTF_KEYUP : 0;

    return SendInput(
      1,
      inputs,
      Marshal.SizeOf(typeof(INPUT))
    ) == 1;
  }
}
"@;

function Write-ClarityResponse {
  param(
    [Parameter(Mandatory = $true)]
    $Response
  );

  try {
    $responseJson =
      $Response | ConvertTo-Json -Compress;

    $responseBytes =
      [System.Text.Encoding]::UTF8.GetBytes(
        $responseJson
      );

    $responseLine =
      [Convert]::ToBase64String($responseBytes);

    [Console]::Out.WriteLine($responseLine);
    [Console]::Out.Flush();

    return $true;
  }
  catch {
    return $false;
  }
}

function Test-ClarityKeysReleased {
  param(
    [Parameter(Mandatory = $true)]
    [Int32[]]$KeyCodes
  );

  foreach ($keyCode in $KeyCodes) {
    $isDown =
      (([ClarityPersistentCapture]::GetAsyncKeyState(
        [Int32]$keyCode
      ) -band 0x8000) -ne 0);

    if ($isDown) {
      return $false;
    }
  }

  return $true;
}

function Test-ClarityKeyDown {
  param(
    [Parameter(Mandatory = $true)]
    [Int32]$KeyCode
  );

  return (
    ([ClarityPersistentCapture]::GetAsyncKeyState(
      [Int32]$KeyCode
    ) -band 0x8000) -ne 0
  );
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
      [System.Text.Encoding]::UTF8.GetString(
        $requestBytes
      );

    $request = $requestJson | ConvertFrom-Json;

    $requestId = [Int64]$request.id;

    if ($request.action -eq 'foreground') {
      $hwnd = [ClarityPersistentCapture]::GetForegroundWindow().ToInt64();
      Write-ClarityResponse @{
        id = $requestId
        ok = $true
        hwnd = $hwnd
      } | Out-Null;
      continue;
    }

    $selfHwnd = [Int64]$request.selfHwnd;
    $fallbackTargetHwnd = 0;

    try {
      $fallbackTargetHwnd = [Int64]$request.fallbackTargetHwnd;
    }
    catch {
      $fallbackTargetHwnd = 0;
    }

    $shortcutKeyCodes = @();

    if ($null -ne $request.shortcutKeyCodes) {
      foreach ($keyCode in @($request.shortcutKeyCodes)) {
        try {
          $resolvedKeyCode = [Int32]$keyCode;

          if (
            $resolvedKeyCode -ge 0 -and
            $resolvedKeyCode -le 255
          ) {
            $shortcutKeyCodes += $resolvedKeyCode;
          }
        }
        catch {
          # Ignore malformed individual key values.
        }
      }
    }

    $targetHwnd =
      [ClarityPersistentCapture]::GetForegroundWindow().ToInt64();

    $usedFallbackTarget = $false;

    if (
      $selfHwnd -gt 0 -and
      $targetHwnd -eq $selfHwnd -and
      $fallbackTargetHwnd -gt 0 -and
      $fallbackTargetHwnd -ne $selfHwnd -and
      [ClarityPersistentCapture]::IsWindow(
        [IntPtr]$fallbackTargetHwnd
      )
    ) {
      $targetHwnd = $fallbackTargetHwnd;
      $usedFallbackTarget = $true;
    }

    if (
      $targetHwnd -le 0 -or
      ($selfHwnd -gt 0 -and $targetHwnd -eq $selfHwnd)
    ) {
      Write-ClarityResponse @{
        id = $requestId
        hwnd = $targetHwnd
        ok = $false
        reason = 'no-source-window'
        clipboardChanged = $false
        usedFallbackTarget = [bool]$usedFallbackTarget
      } | Out-Null;

      continue;
    }

    $sequenceBefore =
      [ClarityPersistentCapture]::GetClipboardSequenceNumber();

    [ClarityPersistentCapture]::SetForegroundWindow(
      [IntPtr]$targetHwnd
    ) | Out-Null;

    $focusTimer =
      [System.Diagnostics.Stopwatch]::StartNew();

    $focusReady = $false;

    while ($focusTimer.ElapsedMilliseconds -lt 110) {
      $foregroundNow =
        [ClarityPersistentCapture]::GetForegroundWindow().ToInt64();

      $focusReady =
        ($foregroundNow -eq $targetHwnd);

      if ($focusReady) {
        break;
      }

      Start-Sleep -Milliseconds 5;
    }

    $focusWaitMs =
      [Math]::Min(
        [Int32]$focusTimer.ElapsedMilliseconds,
        110
      );

    $acceleratorModifierKeyCodes = @(
      0x10, # Shift
      0x11, # Ctrl
      0x12, # Alt
      0x5B, # Left Windows
      0x5C  # Right Windows
    );

    $physicalModifierKeyCodes = @(
      0xA2, # Left Ctrl
      0xA3, # Right Ctrl
      0xA4, # Left Alt
      0xA5, # Right Alt
      0xA0, # Left Shift
      0xA1, # Right Shift
      0x5B, # Left Windows
      0x5C  # Right Windows
    );

    if ($shortcutKeyCodes.Count -eq 0) {
      $shortcutKeyCodes = @(
        0x11, # Ctrl
        0x12, # Alt
        0x10  # Shift
      );
    }

    $shortcutModifierKeyCodes = @(
      $shortcutKeyCodes |
        Where-Object {
          $acceleratorModifierKeyCodes -contains [Int32]$_
        }
    );

    $shortcutTriggerKeyCodes = @(
      $shortcutKeyCodes |
        Where-Object {
          $acceleratorModifierKeyCodes -notcontains [Int32]$_
        }
    );

    if ($shortcutTriggerKeyCodes.Count -eq 0) {
      $shortcutTriggerKeyCodes = @($shortcutKeyCodes);
    }

    $shortcutReleaseTimer =
      [System.Diagnostics.Stopwatch]::StartNew();

    $shortcutReleased = $false;
    $stableReleaseChecks = 0;

    while (
      $shortcutReleaseTimer.ElapsedMilliseconds -lt 500
    ) {
      $triggerReleased =
        Test-ClarityKeysReleased -KeyCodes $shortcutTriggerKeyCodes;

      if ($triggerReleased) {
        $stableReleaseChecks += 1;

        if ($stableReleaseChecks -ge 2) {
          $shortcutReleased = $true;
          break;
        }
      }
      else {
        $stableReleaseChecks = 0;
      }

      Start-Sleep -Milliseconds 5;
    }

    $shortcutReleaseWaitMs =
      [Math]::Min(
        [Int32]$shortcutReleaseTimer.ElapsedMilliseconds,
        500
      );

    if (-not $shortcutReleased) {
      Write-ClarityResponse @{
        id = $requestId
        hwnd = $targetHwnd
        ok = $false
        reason = 'shortcut-trigger-still-held'
        clipboardChanged = $false
        focusWaitMs = [Int32]$focusWaitMs
        shortcutReleaseWaitMs = [Int32]$shortcutReleaseWaitMs
        shortcutReleased = $false
        shortcutKeyCount = [Int32]$shortcutKeyCodes.Count
        triggerKeyCount = [Int32]$shortcutTriggerKeyCodes.Count
        modifierKeyCount = [Int32]$shortcutModifierKeyCodes.Count
        heldModifierCount = 0
        modifierNeutralized = $false
        modifierRestoreOk = $true
        usedFallbackTarget = [bool]$usedFallbackTarget
        copyWaitMs = 0
        focusReady = [bool]$focusReady
        modifiersReleased = $false
      } | Out-Null;

      continue;
    }

    $heldModifierKeyCodes = @();

    foreach ($keyCode in $physicalModifierKeyCodes) {
      if (Test-ClarityKeyDown -KeyCode ([Int32]$keyCode)) {
        $heldModifierKeyCodes += [Int32]$keyCode;
      }
    }

    $leftCtrlHeld =
      ($heldModifierKeyCodes -contains 0xA2);
    $rightCtrlHeld =
      ($heldModifierKeyCodes -contains 0xA3);

    if (
      -not $leftCtrlHeld -and
      -not $rightCtrlHeld -and
      (Test-ClarityKeyDown -KeyCode 0x11)
    ) {
      $heldModifierKeyCodes += 0x11;
    }

    $leftAltHeld =
      ($heldModifierKeyCodes -contains 0xA4);
    $rightAltHeld =
      ($heldModifierKeyCodes -contains 0xA5);

    if (
      -not $leftAltHeld -and
      -not $rightAltHeld -and
      (Test-ClarityKeyDown -KeyCode 0x12)
    ) {
      $heldModifierKeyCodes += 0x12;
    }

    $leftShiftHeld =
      ($heldModifierKeyCodes -contains 0xA0);
    $rightShiftHeld =
      ($heldModifierKeyCodes -contains 0xA1);

    if (
      -not $leftShiftHeld -and
      -not $rightShiftHeld -and
      (Test-ClarityKeyDown -KeyCode 0x10)
    ) {
      $heldModifierKeyCodes += 0x10;
    }

    $modifierNeutralized = $true;
    $modifierRestoreOk = $true;

    foreach ($keyCode in $heldModifierKeyCodes) {
      $released =
        [ClarityPersistentCapture]::SendVirtualKey(
          [Int32]$keyCode,
          $true
        );

      if (-not $released) {
        $modifierNeutralized = $false;
        break;
      }
    }

    if (-not $modifierNeutralized) {
      foreach ($keyCode in $heldModifierKeyCodes) {
        [ClarityPersistentCapture]::SendVirtualKey(
          [Int32]$keyCode,
          $false
        ) | Out-Null;
      }

      Write-ClarityResponse @{
        id = $requestId
        hwnd = $targetHwnd
        ok = $false
        reason = 'modifier-neutralize-failed'
        clipboardChanged = $false
        focusWaitMs = [Int32]$focusWaitMs
        shortcutReleaseWaitMs = [Int32]$shortcutReleaseWaitMs
        shortcutReleased = $true
        shortcutKeyCount = [Int32]$shortcutKeyCodes.Count
        triggerKeyCount = [Int32]$shortcutTriggerKeyCodes.Count
        modifierKeyCount = [Int32]$shortcutModifierKeyCodes.Count
        heldModifierCount = [Int32]$heldModifierKeyCodes.Count
        modifierNeutralized = $false
        modifierRestoreOk = $true
        usedFallbackTarget = [bool]$usedFallbackTarget
        copyWaitMs = 0
        focusReady = [bool]$focusReady
        modifiersReleased = ($heldModifierKeyCodes.Count -eq 0)
      } | Out-Null;

      continue;
    }

    if ($heldModifierKeyCodes.Count -gt 0) {
      Start-Sleep -Milliseconds 8;
    }

    try {
      [System.Windows.Forms.SendKeys]::SendWait('^c');
    }
    finally {
      foreach ($keyCode in $heldModifierKeyCodes) {
        $restored =
          [ClarityPersistentCapture]::SendVirtualKey(
            [Int32]$keyCode,
            $false
          );

        if (-not $restored) {
          $modifierRestoreOk = $false;
        }
      }
    }

    $modifiersReleased =
      ($heldModifierKeyCodes.Count -eq 0);

    $copyTimer =
      [System.Diagnostics.Stopwatch]::StartNew();

    $sequenceAfter = $sequenceBefore;
    $clipboardChanged = $false;

    while ($copyTimer.ElapsedMilliseconds -lt 180) {
      $sequenceAfter =
        [ClarityPersistentCapture]::GetClipboardSequenceNumber();

      if ($sequenceAfter -ne $sequenceBefore) {
        $clipboardChanged = $true;
        break;
      }

      Start-Sleep -Milliseconds 5;
    }

    if (-not $clipboardChanged) {
      $sequenceAfter =
        [ClarityPersistentCapture]::GetClipboardSequenceNumber();

      $clipboardChanged =
        ($sequenceAfter -ne $sequenceBefore);
    }

    if ($clipboardChanged) {
      Start-Sleep -Milliseconds 5;
    }

    $copyWaitMs =
      [Math]::Min(
        [Int32]$copyTimer.ElapsedMilliseconds,
        180
      );

    Write-ClarityResponse @{
      id = $requestId
      hwnd = $targetHwnd
      ok = [bool]$clipboardChanged
      reason = $(if ($clipboardChanged) {
        'copy-signaled'
      } else {
        'no-selection'
      })
      clipboardChanged = [bool]$clipboardChanged
      focusWaitMs = [Int32]$focusWaitMs
      shortcutReleaseWaitMs = [Int32]$shortcutReleaseWaitMs
      shortcutReleased = [bool]$shortcutReleased
      shortcutKeyCount = [Int32]$shortcutKeyCodes.Count
      triggerKeyCount = [Int32]$shortcutTriggerKeyCodes.Count
      modifierKeyCount = [Int32]$shortcutModifierKeyCodes.Count
      heldModifierCount = [Int32]$heldModifierKeyCodes.Count
      modifierNeutralized = [bool]$modifierNeutralized
      modifierRestoreOk = [bool]$modifierRestoreOk
      usedFallbackTarget = [bool]$usedFallbackTarget
      copyWaitMs = [Int32]$copyWaitMs
      focusReady = [bool]$focusReady
      modifiersReleased = [bool]$modifiersReleased
    } | Out-Null;
  }
  catch {
    Write-ClarityResponse @{
      id = $requestId
      hwnd = 0
      ok = $false
      reason = 'helper-error'
      clipboardChanged = $false
    } | Out-Null;
  }
}
