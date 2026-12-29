# One process per explicitly requested session. Probe fields without reading
# their value. A change of focus alone never authorizes a new target.
param([int]$OwnerPid = 0)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ClarityFocus {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int x, y; }
    [DllImport("user32.dll")]
    private static extern bool GetPhysicalCursorPos(out Point point);
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")]
    private static extern IntPtr WindowFromPhysicalPoint(Point point);
    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    private static bool down;
    private static Point point;
    private static IntPtr clicked;
    private static int tick;
    private static uint lastIn, lastAct;
    private static Point lastPos;
    private static int btns = -1;
    private static bool Held() {
        foreach (int k in new [] { 1, 2, 4, 9, 16, 17, 18, 91, 92 })
            if (GetAsyncKeyState(k) < 0) return true;
        return false;
    }
    public static void SampleInput() {
        var i = new LastInput { size = (uint)Marshal.SizeOf(typeof(LastInput)) };
        bool ok = GetLastInputInfo(ref i);
        Point p; bool hp = GetPhysicalCursorPos(out p);
        int b = (GetAsyncKeyState(1) < 0 ? 1 : 0) | (GetAsyncKeyState(2) < 0 ? 2 : 0) | (GetAsyncKeyState(4) < 0 ? 4 : 0);
        if (btns < 0) { if (ok) { lastIn = lastAct = i.time; btns = b; } if (hp) lastPos = p; return; }
        bool mv = hp && (p.x != lastPos.x || p.y != lastPos.y);
        if (b != btns || Held()) lastAct = unchecked((uint)Environment.TickCount);
        else if (ok && i.time != lastIn && !mv) lastAct = i.time;
        if (ok) lastIn = i.time;
        if (hp) lastPos = p;
        btns = b;
    }
    // Sample only the primary mouse button between active polls. Keep one
    // short-lived click in this process, never a cursor path or input log.
    public static string ReadCommand(bool follow, bool watch) {
        if (!follow) { ForgetClick(); down = false; }
        if (!follow && !watch) { SampleInput(); return Console.ReadLine(); }
        int button = GetSystemMetrics(23) == 0 ? 1 : 2; // SM_SWAPBUTTON
        var line = System.Threading.Tasks.Task.Factory.StartNew(() => Console.ReadLine());
        int start = Environment.TickCount;
        while (!line.Wait(15) && unchecked((uint)(Environment.TickCount - start)) < 1000) {
            SampleInput();
            if (!follow) continue;
            bool pressed = GetAsyncKeyState(button) < 0;
            if (clicked != IntPtr.Zero && !HasClick()) ForgetClick();
            if (pressed && !down) {
                clicked = GetPhysicalCursorPos(out point)
                    ? GetAncestor(WindowFromPhysicalPoint(point), 2) : IntPtr.Zero; // GA_ROOT
                tick = Environment.TickCount;
            }
            down = pressed;
        }
        return line.Result;
    }

    public static bool HasClick() {
        return clicked != IntPtr.Zero && unchecked((uint)(Environment.TickCount - tick)) < 800;
    }
    public static void ForgetClick() { clicked = IntPtr.Zero; point = new Point(); }
    public static bool TakeClick(IntPtr hwnd, double x, double y, double width, double height, int maxAge) {
        var match = clicked != IntPtr.Zero && clicked == hwnd &&
            unchecked((uint)(Environment.TickCount - tick)) < maxAge &&
            point.x >= x && point.x < x + width && point.y >= y && point.y < y + height;
        ForgetClick();
        return match;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct LastInput { public uint size; public uint time; }
    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LastInput input);
    public static bool IsQuiet() {
        SampleInput();
        return btns >= 0 && !Held() && unchecked((uint)Environment.TickCount - lastAct) >= 350;
    }
    // Windows x64 INPUT with KEYBDINPUT in its union.
    [StructLayout(LayoutKind.Explicit, Size=40)]
    private struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(10)] public ushort unicode;
        [FieldOffset(12)] public uint flags;
    }
    [DllImport("user32.dll")]
    private static extern uint SendInput(uint count, Input[] inputs, int size);
    public static bool ReplaceSelection(IntPtr window, string text) {
        if (IntPtr.Size != 8 || String.IsNullOrEmpty(text) || text.Length > 2000) return false;
        var events = new Input[text.Length * 2];
        for (int i = 0; i < text.Length; i++) {
            char c = text[i];
            if (Char.IsControl(c) || c == 0x2028 || c == 0x2029 || c == 0xfffc) return false;
            events[i*2] = new Input { type=1, unicode=c, flags=4 };
            events[i*2+1] = new Input { type=1, unicode=c, flags=6 };
        }
        foreach (int key in new [] { 9, 16, 17, 18, 91, 92 }) {
            if (GetAsyncKeyState(key) < 0) return false;
        }
        if (!IsQuiet() || GetForegroundWindow() != window) return false;
        return SendInput((uint)events.Length, events, Marshal.SizeOf(typeof(Input))) == events.Length;
    }
}
'@

function Test-OwnWindow($WindowHandle, $Info) {
    if ($OwnerPid -le 0) { return $false }
    try {
        if ($Info -and $Info.ProcessId -eq $OwnerPid) { return $true }
        if ($WindowHandle -ne [IntPtr]::Zero -and
            [System.Windows.Automation.AutomationElement]::FromHandle($WindowHandle).Current.ProcessId -eq $OwnerPid) {
            return $true
        }
    } catch { return $false }
    return $false
}

function Test-NotepadEditor($Info, $ProcessName) {
    return $ProcessName -eq 'Notepad' -and (
        $Info.ClassName -eq 'RichEditD2DPT' -or
        ($Info.ClassName -eq 'Edit' -and $Info.AutomationId -eq '15'))
}

function Test-Composer($Info, $ProcessName) {
    # Only use accessibility metadata from the field, never the draft or page.
    $semantic = "$($Info.AutomationId) $($Info.Name) $($Info.HelpText)"
    $className = [string]$Info.ClassName
    if ($semantic -match 'search|address|omnibox|\burl\b|urlbar|login|log[-_ ]?in|sign[-_ ]?in|sign[-_ ]?up|payment|billing|bank|password|passcode|passphrase|token|secret|api[-_ ]?key|verification|one[-_ ]?time|security[-_ ]?code|card[-_ ]?number|credit[-_ ]?card|captcha|^find\b|\bfind in\b|\b(?:post|postal|zip|pin|otp|verification|security|confirmation|auth|promo|coupon|invite|referral|access|recovery|backup)\s+code\b|\b(pin|otp|cvv|cvc|ssn|phone|tel|mobile|username|zip|postal|postcode)\b') { return $false }
    if ($className -match 'omnibox|urlbar|searchbox|search[-_]?input|password|passcode|credit[-_]?card|card[-_]?number') { return $false }

    $emailBody = '^(?:(?:compose|write|draft) (?:(?:a|an|your|new) )?e-?mail|e-?mail (?:body|editor|composer|message))\b'
    if ($semantic -match 'e-?mail') {
        $isEmailBody = $false
        foreach ($label in @($Info.Name, $Info.HelpText)) {
            if (([string]$label).Trim() -replace '\s+', ' ' -match $emailBody) { $isEmailBody = $true; break }
        }
        if (!$isEmailBody) { return $false }
    }

    return $true
}

function Test-RichTextTarget($Info) {
    if ($Info.ControlType -eq [System.Windows.Automation.ControlType]::ComboBox) { return $true }
    if ($Info.FrameworkId -match 'Chrome|Edge|Web') {
        return ($Info.ClassName -match 'ProseMirror|lexical|slate|ql-editor|tiptap|cm-content|public-DraftEditor|cke_editable|tox-edit-area' -or
            $Info.AutomationId -eq 'prompt-textarea')
    }
    return $false
}

function Get-WhatsAppRenderer($WindowHandle, $OwnerId) {
    if ($script:waWindow -eq $WindowHandle -and $script:waOwner -eq $OwnerId -and
        $script:waView -and $script:waView.Current.ClassName -eq 'Chrome_RenderWidgetHostHWND') {
        return $script:waView
    }
    # Loading managed UIA hides the native WebView subtree in the same
    # process. Resolve only its HWND in a separate, short-lived client.
    $helper = Join-Path $PSScriptRoot 'whatsapp-renderer.ps1'
    if (!(Test-Path -LiteralPath $helper)) { return }
    $id = & "$PSHOME\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $helper -WindowHandle $WindowHandle.ToInt64() 2>$null
    if (!$id -or [long]$id -eq 0) { return }
    $view = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$id)
    if ($view.Current.ClassName -ne 'Chrome_RenderWidgetHostHWND' -or
        (Get-Process -Id $view.Current.ProcessId).ProcessName -ne 'msedgewebview2') { return }
    $script:waWindow = $WindowHandle
    $script:waOwner = $OwnerId
    $script:waRendererId = $view.Current.ProcessId
    $script:waView = $view
    return $view
}

function Get-FocusedField {
    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (!$focused -or $focused.Current.ControlType -notin @(
        [System.Windows.Automation.ControlType]::Pane, [System.Windows.Automation.ControlType]::Window) -or
        (Get-Process -Id $focused.Current.ProcessId).ProcessName -ne 'WhatsApp.Root') { return $focused }

    # WebView2 runs in another process. Resolve it under this WhatsApp
    # window only, and accept only the focused message editor, never search.
    try {
        $hostWindow = [System.Windows.Automation.AutomationElement]::FromHandle($window)
        if ($hostWindow.Current.ProcessId -ne $focused.Current.ProcessId) { return }
        $view = Get-WhatsAppRenderer $window $focused.Current.ProcessId
        if (!$view) { return }
        $condition = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::HasKeyboardFocusProperty, $true)
        $editor = $view.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
        if ($editor -and $editor.Current.ControlType -in @(
            [System.Windows.Automation.ControlType]::Edit,
            [System.Windows.Automation.ControlType]::ComboBox,
            [System.Windows.Automation.ControlType]::Group) -and
            (Test-Composer $editor.Current 'WhatsApp') -and [ClarityFocus]::GetForegroundWindow() -eq $window) {
            return $editor
        }
    } catch { $script:waView = $null; return }
}

function Get-EditablePattern {
    if (!$target -or $window -eq [IntPtr]::Zero -or [ClarityFocus]::GetForegroundWindow() -ne $window) { throw 'changed' }
    $current = Get-FocusedField
    if (!$current -or ![System.Windows.Automation.Automation]::Compare($target, $current) -or
        [ClarityFocus]::GetForegroundWindow() -ne $window) { throw 'changed' }
    $info = $current.Current
    if (Test-OwnWindow $window $info) { throw 'changed' }
    $password = $current.GetCurrentPropertyValue(
        [System.Windows.Automation.AutomationElement]::IsPasswordProperty, $true)
    if (!$info.HasKeyboardFocus -or $info.IsOffscreen) { throw 'changed' }
    if ($password -isnot [bool] -or $password -or
        "$($info.AutomationId) $($info.Name)" -match 'password|passcode|passphrase|secret|token|one.time|verification.code|security.code|card.number|credit.card|\b(pin|otp|cvv|cvc|ssn)\b') {
        throw 'sensitive'
    }
    # Chromium can expose a contenteditable without role=textbox as a Group.
    # Only accept identified composers with a writable caret range below.
    $group = $info.ControlType -eq [System.Windows.Automation.ControlType]::Group
    $custom = $info.ControlType -eq [System.Windows.Automation.ControlType]::Custom
    $combo = $info.ControlType -eq [System.Windows.Automation.ControlType]::ComboBox
    if ($group -or $custom) {
        $owner = (Get-Process -Id $info.ProcessId).ProcessName
        if (($custom -and $owner -notin @('WhatsApp','WhatsAppBeta')) -or
            !(Test-Composer $info $owner)) { throw 'unsupported' }
    }
    if (!$info.IsEnabled -or
        $info.ControlType -notin @([System.Windows.Automation.ControlType]::Edit,
            [System.Windows.Automation.ControlType]::ComboBox,
            [System.Windows.Automation.ControlType]::Group, [System.Windows.Automation.ControlType]::Custom,
            [System.Windows.Automation.ControlType]::Document)) {
        throw 'unsupported'
    }
    if ($combo) {
        $tp = $null
        if (!$current.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$tp)) {
            throw 'unsupported'
        }
    }
    $pattern = $null
    if (($info.ControlType -eq [System.Windows.Automation.ControlType]::Edit -or $combo) -and
        $current.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
        if (!$pattern.Current.IsReadOnly) { return $pattern }
        # A rich composer may only allow editing via its text range.
        if (!$combo -and $info.ClassName -notmatch '^RichEdit' -and
            (Get-Process -Id $info.ProcessId).ProcessName -notin @('WhatsApp','WhatsAppBeta')) { throw 'unsupported' }
    }
    # Rich editors may expose only a text range. Never take the whole
    # document, which can include a conversation or unrelated page content.
    $text = $current.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
    $ranges = $text.GetSelection()
    if ($ranges.Length -ne 1) { throw 'selection' }
    $range = $ranges[0]
    $start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
    $end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End
    if ($range.CompareEndpoints($start, $range, $end) -ne 0) { throw 'selection' }
    # A browser may return the same page-wide selection for every editor.
    # Check the caret first and clip paragraph expansion to this field.
    $bounds = $text.DocumentRange
    if ($range.CompareEndpoints($start, $bounds, $start) -lt 0 -or
        $range.CompareEndpoints($end, $bounds, $end) -gt 0) {
        # Chromium sometimes places the final caret past the end marker.
        # Only allow that when the caret's node belongs to this control.
        $node = $range.GetEnclosingElement()
        for ($depth = 0; $node -and $depth -lt 8; $depth++) {
            if ([System.Windows.Automation.Automation]::Compare($current, $node)) { break }
            $node = [System.Windows.Automation.TreeWalker]::RawViewWalker.GetParent($node)
        }
        if (!$node -or $depth -eq 8) { throw 'selection' }
    }
    $range.ExpandToEnclosingUnit([System.Windows.Automation.Text.TextUnit]::Paragraph)
    if ($range.CompareEndpoints($start, $bounds, $start) -lt 0) {
        $range.MoveEndpointByRange($start, $bounds, $start)
    }
    if ($range.CompareEndpoints($end, $bounds, $end) -gt 0) {
        $range.MoveEndpointByRange($end, $bounds, $end)
    }
    $readOnly = $range.GetAttributeValue([System.Windows.Automation.TextPattern]::IsReadOnlyAttribute)
    if ($readOnly -isnot [bool] -or $readOnly) { throw 'unsupported' }
    return $range
}

function ConvertTo-FieldData([string]$Text) {
    return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Text))
}

function Test-MessengerEditor($Editor) {
    $info = $Editor.Current
    if ($info.FrameworkId -ne 'Chrome' -or
        $info.ControlType -ne [System.Windows.Automation.ControlType]::Edit -or
        $info.Name -notmatch '^(?:(?:type|write|enter|send|compose) (?:a |your )?)?message\b' -or
        !(Test-Composer $info 'Chrome')) { return $false }
    # Only check the containing page's origin locally. Never use its title,
    # send its URL to the panel, or read a document's text.
    $node = $Editor
    for ($depth = 0; $node -and $depth -lt 48; $depth++) {
        $node = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($node)
        if (!$node -or $node.Current.ControlType -ne [System.Windows.Automation.ControlType]::Document) { continue }
        if ($node.Current.AutomationId -ne 'RootWebArea') { return $false }
        $page = $null
        if (!$node.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$page)) { return $false }
        $uri = $page.Current.Value -as [uri]
        return $uri -and $uri.IsAbsoluteUri -and $uri.Scheme -eq 'https' -and
            $uri.Host -match '^(?:www\.|m\.)?(?:facebook|messenger)\.com$'
    }
    return $false
}

function Get-FieldApp($Info) {
    if ($script:waView -and $script:waWindow -eq $window -and
        $Info.ProcessId -eq $script:waRendererId) { return 'WhatsApp' }
    if (Test-MessengerEditor $target) { return 'Messenger' }
    return (Get-Process -Id $Info.ProcessId).ProcessName
}

function Get-ClickedComposer {
    # Local bindings keep a rejected candidate from replacing the approved field.
    $window = [ClarityFocus]::GetForegroundWindow()
    $target = Get-FocusedField
    if (!$target -or $window -eq [IntPtr]::Zero) { return }
    $info = $target.Current
    if (Test-OwnWindow $window $info) { return }
    $box = $info.BoundingRectangle
    # An expanding composer may briefly focus a button or the page itself.
    # Leave the short-lived click available until the editor is ready.
    $name = Get-FieldApp $info
    # Some native multiline message inputs are Documents. Never follow a
    # browser document or let a page title serve as its composer label.
    if ($info.ControlType -eq [System.Windows.Automation.ControlType]::Document) {
        if ($info.FrameworkId -match 'Chrome|Edge|Web|Gecko' -or $info.AutomationId -eq 'RootWebArea') { return }
    } elseif ($info.ControlType -eq [System.Windows.Automation.ControlType]::Custom) {
        if ($name -notin @('WhatsApp','WhatsAppBeta')) { return }
    } elseif ($info.ControlType -notin @([System.Windows.Automation.ControlType]::Edit,
        [System.Windows.Automation.ControlType]::ComboBox,
        [System.Windows.Automation.ControlType]::Group)) { return }
    if (!(Test-Composer $info $name)) { return }
    $null = Get-EditablePattern
    # HasClick checked freshness before the first WebView lookup. Allow
    # time for startup while still requiring the same focused field and hit.
    $maxAge = if ($name -eq 'WhatsApp' -and $script:waWindow -eq $window) { 2400 } else { 800 }
    if (![ClarityFocus]::TakeClick($window, $box.Left, $box.Top, $box.Width, $box.Height, $maxAge)) { return }
    return @{ window = $window; target = $target; app = (ConvertTo-FieldData $name) }
}

function Normalize-Breaks([string]$Value) {
    return $Value -replace '\r\n?|\u2028|\u2029', [string][char]10
}

function Set-RangeEnd($Range, [string]$Exact, $Bounds) {
    # UIA character units can differ from UTF-16 offsets (CRLF, emoji).
    # Chromium FindText can count virtual paragraph breaks incorrectly.
    $start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
    $end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End
    $Range.MoveEndpointByRange($end, $Range, $start)
    $actual = ''
    for ($n = 0; $n -lt 8; $n++) {
        if ([string]::Equals($actual, $Exact)) { return }
        $delta = $Exact.Length - $actual.Length
        if (!$delta) { break }
        $null = $Range.MoveEndpointByUnit($end, [System.Windows.Automation.Text.TextUnit]::Character, $delta)
        if ($Range.CompareEndpoints($end, $Bounds, $end) -gt 0) {
            $Range.MoveEndpointByRange($end, $Bounds, $end)
        }
        $actual = Normalize-Breaks $Range.GetText(4002)
    }
    throw 'range'
}

function Set-ChatDraft($Expected, $Offset, $Before, $After) {
    $text = $target.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
    $bounds = $text.DocumentRange
    $visible = Normalize-Breaks $bounds.GetText(4002)
    $snapshot = Normalize-Breaks $Expected
    if (![string]::Equals($visible.TrimEnd([char]10), $snapshot.TrimEnd([char]10))) { throw 'range' }
    $range = $bounds.Clone()
    $start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
    $end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End
    $prefix = Normalize-Breaks $Expected.Substring(0, $Offset)
    Set-RangeEnd $range $prefix $bounds
    $range.MoveEndpointByRange($start, $range, $end)
    try { Set-RangeEnd $range $Before $bounds }
    catch {
        # At an empty HTML block the end of the prefix can be anchored
        # on the previous line. Approach the start from inside the text.
        if (!$prefix.EndsWith([char]10) -or $range.GetText(1) -notmatch '[\r\n]') { throw }
        $range = $bounds.Clone()
        Set-RangeEnd $range ($prefix + $Before) $bounds
        $range.MoveEndpointByRange($start, $range, $end)
        $null = $range.MoveEndpointByUnit($start, [System.Windows.Automation.Text.TextUnit]::Character, -$Before.Length)
        if (![string]::Equals($range.GetText(2001), $Before)) { throw 'range' }
    }
    if (!$target.Current.HasKeyboardFocus -or [ClarityFocus]::GetForegroundWindow() -ne $window) { throw 'changed' }
    $range.Select()
    # Chromium publishes the selection asynchronously. Wait for the exact
    # range, then recheck focus and value before issuing one replacement.
    for ($attempt = 0; $attempt -lt 12; $attempt++) {
        $ranges = $text.GetSelection()
        if ($ranges.Length -eq 1 -and
            [string]::Equals($ranges[0].GetText(2001), $Before)) { break }
        Start-Sleep -Milliseconds 25
    }
    $pattern = Get-EditablePattern
    $selected = $text.GetSelection()
    if ($selected.Length -ne 1 -or
        ![string]::Equals($selected[0].GetText(2001), $Before)) { throw 'changed' }
    # A selection can be re-anchored at the same visual position after
    # Select(). Verify its actual text offset, including repeated lines.
    $left = $bounds.Clone()
    $left.MoveEndpointByRange($end, $selected[0], $start)
    if (![string]::Equals((Normalize-Breaks $left.GetText(4002)), $prefix) -or
        ![string]::Equals($pattern.Current.Value, $Expected) -or !$target.Current.HasKeyboardFocus -or
        ![ClarityFocus]::ReplaceSelection($window, $after)) { throw 'changed' }
}

function Connect-Field {
    $window = [ClarityFocus]::GetForegroundWindow()
    $target = Get-FocusedField
    if (!$target -or $window -eq [IntPtr]::Zero) { throw 'no-field' }
    $null = Get-EditablePattern
    $processName = Get-FieldApp $target.Current
    [Console]::WriteLine((@{
        status = 'ready'; app = (ConvertTo-FieldData $processName)
    } | ConvertTo-Json -Compress))
}

try {
    # Dot-source to keep the validated target in this session's scope.
    try {
        . Connect-Field
    } catch {
        $msg = $_.Exception.Message
        $base = $_.Exception.GetBaseException()
        if ($msg -in @('no-field', 'unsupported', 'selection', 'changed', 'sensitive') -or
            $base -is [System.InvalidOperationException] -or
            $base -is [System.Windows.Automation.ElementNotAvailableException] -or
            $base -is [System.Runtime.InteropServices.COMException] -or
            $base -is [System.NotSupportedException] -or
            $base -is [System.ArgumentException]) {
            $window = [IntPtr]::Zero
            $target = $null
            [Console]::WriteLine('{"status":"standby"}')
        } else {
            throw
        }
    }
    $follow = $false
    $watch = $false
    while ($null -ne ($line = [ClarityFocus]::ReadCommand($follow, $watch))) {
        $command = $line | ConvertFrom-Json
        $follow = $command.follow -eq $true
        $watch = $command.review -eq $true
        if ($command.action -eq 'suspend') { continue }
        if ($command.action -eq 'switch') {
            $previousWindow = $window
            $previousTarget = $target
            try {
                if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -gt $command.expires) { throw 'expired' }
                . Connect-Field
            } catch {
                $window = $previousWindow
                $target = $previousTarget
                [Console]::WriteLine('{"status":"waiting"}')
            }
            continue
        }
        if ($command.action -eq 'probe' -and $null -eq $target) {
            [Console]::WriteLine('{"status":"standby"}')
            continue
        }
        try {
            $pattern = Get-EditablePattern
        } catch {
            $reason = $_.Exception.Message
            # Chat apps can destroy the previous editor when a conversation closes.
            if ($_.Exception.GetBaseException() -is [System.Windows.Automation.ElementNotAvailableException]) {
                $reason = 'changed'
            }
            if ($follow -and $command.action -eq 'read' -and $reason -eq 'changed' -and
                [ClarityFocus]::HasClick()) {
                $candidate = $null
                try { $candidate = Get-ClickedComposer } catch { $candidate = $null }
                if ($candidate) {
                    $window = $candidate.window
                    $target = $candidate.target
                    [Console]::WriteLine((@{status='followed'; app=$candidate.app} | ConvertTo-Json -Compress))
                    continue
                }
            }
            if ($reason -in @('changed', 'selection')) {
                [Console]::WriteLine('{"status":"waiting"}')
                continue
            }
            throw
        }
        [ClarityFocus]::ForgetClick()
        if ($command.action -eq 'probe') {
            [Console]::WriteLine('{"status":"ready"}')
            continue
        }
        if ($command.action -eq 'accept') {
            # Never replace an entire draft from a paragraph-only snapshot.
            $rangeEdit = $false
            try {
                if ($pattern -isnot [System.Windows.Automation.ValuePattern]) { throw 'readonly' }
                $expected = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($command.expected))
                $offset = [int]$command.offset
                $length = [int]$command.length
                $before = $expected.Substring($offset, $length)
                $after = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($command.replacement))
                if (!$before.Trim() -or !$after.Trim() -or $expected.Length -gt 2000 -or
                    $expected.Length - $length + $after.Length -gt 2000 -or
                    ($before + $after) -match '[\p{Cc}\u2028\u2029\ufffc]') { throw 'invalid' }
                if (![string]::Equals($pattern.Current.Value, $expected)) { throw 'changed' }
                $pattern = Get-EditablePattern
                if ($pattern -isnot [System.Windows.Automation.ValuePattern] -or
                    ![string]::Equals($pattern.Current.Value, $expected) -or
                    [ClarityFocus]::GetForegroundWindow() -ne $window -or
                    ![ClarityFocus]::IsQuiet()) { throw 'changed' }
                if ($expected -match '[\r\n\u2028\u2029]' -or
                    ($script:waWindow -eq $window -and $script:waRendererId -eq $target.Current.ProcessId) -or
                    (Test-MessengerEditor $target) -or
                    (Test-RichTextTarget $target.Current)) {
                    $rangeEdit = $true
                    Set-ChatDraft $expected $offset $before $after
                } else {
                    $pattern.SetValue($expected.Remove($offset, $length).Insert($offset, $after))
                }
                [Console]::WriteLine('{"status":"verify"}')
            } catch {
                [Console]::WriteLine((@{status='blocked'; copyOnly=($rangeEdit -and $_.Exception.Message -ne 'changed')} | ConvertTo-Json -Compress))
            }
            continue
        }
        if ($command.action -ne 'read') { throw 'unsupported' }
        if ($pattern -is [System.Windows.Automation.ValuePattern]) {
            $value = $pattern.Current.Value
        } else {
            $value = $pattern.GetText(2001).TrimEnd([char[]]"`r`n")
        }
        if ($null -eq $value) { throw 'unsupported' }
        if ($value.Length -gt 2000) {
            [Console]::WriteLine('{"status":"limit"}')
            continue
        }
        [Console]::WriteLine((@{
            status='value'; data=(ConvertTo-FieldData $value)
            writable=($pattern -is [System.Windows.Automation.ValuePattern])
            quiet=($command.review -and [ClarityFocus]::IsQuiet())
        } | ConvertTo-Json -Compress))
    }
} catch {
    [Console]::WriteLine('{"status":"stopped"}')
}
