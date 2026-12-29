param([Int64]$WindowHandle)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

// The managed UIA tree stops at WhatsApp's XAML bridge. Native raw view
// exposes the WebView2 renderer HWND below it. Stop before page content.
// Unused IUnknown interface slots preserve the Windows UIA method order.
[ComImport,Guid("30CBE57D-D9D0-452A-AB13-7AC5AC4825EE"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IUIAutomation {
void CompareElements();void CompareRuntimeIds();void GetRootElement();
IUIAutomationElement ElementFromHandle(IntPtr hwnd);
void ElementFromPoint();
IUIAutomationElement GetFocusedElement();
void GetRootElementBuildCache();void ElementFromHandleBuildCache();
void ElementFromPointBuildCache();void GetFocusedElementBuildCache();void CreateTreeWalker();
IUIAutomationTreeWalker get_ControlViewWalker();
IUIAutomationTreeWalker get_ContentViewWalker();
IUIAutomationTreeWalker get_RawViewWalker();
}
[ComImport,Guid("D22108AA-8AC5-49A5-837B-37BBB3D7591E"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IUIAutomationElement {
void SetFocus();void GetRuntimeId();void FindFirst();void FindAll();
void FindFirstBuildCache();void FindAllBuildCache();void BuildUpdatedCache();
[return:MarshalAs(UnmanagedType.Struct)]object GetCurrentPropertyValue(int id);
}
[ComImport,Guid("4042C624-389C-4AFC-A630-9DF854A541FC"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IUIAutomationTreeWalker {
IUIAutomationElement parent(IUIAutomationElement e); IUIAutomationElement first(IUIAutomationElement e); IUIAutomationElement last(IUIAutomationElement e); IUIAutomationElement next(IUIAutomationElement e);
}

public static class WhatsAppView {
    private static readonly IUIAutomation ui = (IUIAutomation)Activator.CreateInstance(
        Type.GetTypeFromCLSID(new Guid("E22AD333-B25F-460C-83D0-0581107395C9")));
    public static IntPtr Renderer(IntPtr window) {
        int budget = 64;
        return Find(ui.ElementFromHandle(window), ui.get_RawViewWalker(), 0, ref budget);
    }
    private static IntPtr Find(IUIAutomationElement e, IUIAutomationTreeWalker walker, int depth, ref int budget) {
        if (e == null || depth > 12 || --budget < 0) return IntPtr.Zero;
        if (Object.Equals(e.GetCurrentPropertyValue(30012), "Chrome_RenderWidgetHostHWND"))
            return new IntPtr((int)e.GetCurrentPropertyValue(30020));
        if (Object.Equals(e.GetCurrentPropertyValue(30003), 50030)) return IntPtr.Zero;
        for (var child = walker.first(e); child != null && budget > 0; child = walker.next(child)) {
            var result = Find(child, walker, depth + 1, ref budget);
            if (result != IntPtr.Zero) return result;
        }
        return IntPtr.Zero;
    }
}
'@
[WhatsAppView]::Renderer([IntPtr]$WindowHandle).ToInt64()
