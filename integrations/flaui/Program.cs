using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;

internal static class Program
{
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct ProcessEntry {
        public uint size, usage, processId;
        public IntPtr defaultHeapId;
        public uint moduleId, threads, parentProcessId;
        public int priority;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string exe;
    }
    [DllImport("kernel32.dll", SetLastError=true)] private static extern IntPtr CreateToolhelp32Snapshot(uint flags,uint pid);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool Process32FirstW(IntPtr snap,ref ProcessEntry e);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool Process32NextW(IntPtr snap,ref ProcessEntry e);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent,IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h,System.Text.StringBuilder b,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h,System.Text.StringBuilder b,int n);
    private static string WindowText(IntPtr h){var b=new System.Text.StringBuilder(256);GetWindowText(h,b,b.Capacity);return b.ToString();}
    private static bool Dialog(IntPtr h,uint pid,uint dialogPid){
        var b=new System.Text.StringBuilder(64);
        return Owned(h,pid,dialogPid)&&GetClassName(h,b,b.Capacity)>0&&b.ToString()=="#32770"&&IsWindowVisible(h)&&IsWindowEnabled(h)
            &&Regex.IsMatch(WindowText(h),@"^(Abrir|Open|Selecionar arquivos?|Select files?)$");
    }
    private static bool Control(IntPtr root,IntPtr h,uint pid,int id,string cls) {
        var b=new System.Text.StringBuilder(64);
        return h!=IntPtr.Zero&&IsChild(root,h)&&GetWindowThreadProcessId(h,out var actual)!=0&&actual==pid
            &&GetDlgCtrlID(h)==id&&GetClassName(h,b,64)>0&&b.ToString()==cls&&IsWindowVisible(h)&&IsWindowEnabled(h);
    }
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,string l,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,System.Text.StringBuilder l,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr result);
    private static bool ReadExact(IntPtr h,string text) {
        var b=new System.Text.StringBuilder(text.Length+2);
        return SendMessageTimeout(h,0x000D,(UIntPtr)(uint)b.Capacity,b,3,2000,out _)!=IntPtr.Zero&&b.ToString()==text;
    }
    [DllImport("kernel32.dll",SetLastError=true)] private static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern bool QueryFullProcessImageName(IntPtr h,uint flags,System.Text.StringBuilder name,ref uint size);
    private static string? Image(uint pid) {
        var h=OpenProcess(0x1000,false,pid);if(h==IntPtr.Zero)return null;
        try {var b=new System.Text.StringBuilder(32768);uint size=(uint)b.Capacity;return QueryFullProcessImageName(h,0,b,ref size)?b.ToString():null;}
        finally{CloseHandle(h);}
    }
    private static bool DirectChild(uint child,uint parent) {
        var snap=CreateToolhelp32Snapshot(2,0);
        if(snap==new IntPtr(-1))return false;
        try {
            var e=new ProcessEntry{size=(uint)Marshal.SizeOf<ProcessEntry>(),exe=""};
            if(!Process32FirstW(snap,ref e))return false;
            do {if(e.processId==child)return e.parentProcessId==parent;}while(Process32NextW(snap,ref e));
            return false;
        } finally {CloseHandle(snap);}
    }
    private static bool Owned(IntPtr h,uint pid,uint dialogPid)
    {
        if(h==IntPtr.Zero||GetWindowThreadProcessId(h,out var actual)==0||actual!=dialogPid)return false;
        var owner=GetWindow(h,4);
        if(owner==IntPtr.Zero||GetWindowThreadProcessId(owner,out actual)==0||actual!=pid)return false;
        if(dialogPid==pid)return true;
        // The PowerShell caller also verifies the exact Chromium UtilWin argument.
        using var browser=Process.GetProcessById((int)pid);
        using var child=Process.GetProcessById((int)dialogPid);
        return DirectChild(dialogPid,pid)&&child.SessionId==browser.SessionId
            &&child.StartTime>=browser.StartTime
            &&Image(pid) is string image
            &&string.Equals(image,Image(dialogPid),StringComparison.OrdinalIgnoreCase);
    }
    [STAThread]
    private static int Main()
    {
        string stage="request";
        try
        {
            var input = Console.In.ReadToEnd();
            if (input.Length > 65536) throw new InvalidOperationException();
            using var doc = JsonDocument.Parse(input);
            var req = doc.RootElement;
            var pid = req.GetProperty("pid").GetUInt32();
            var dialogPid = req.GetProperty("dialogPid").GetUInt32();
            var hwnd = new IntPtr(req.GetProperty("hwnd").GetInt64());
            stage="browser";
            using var process = Process.GetProcessById((int)pid);
            if (!new[] {"chrome","chromium","msedge"}.Contains(process.ProcessName.ToLowerInvariant())
                || process.SessionId != Process.GetCurrentProcess().SessionId
                || process.StartTime.ToUniversalTime() < DateTimeOffset.FromUnixTimeMilliseconds(req.GetProperty("startedAt").GetInt64()).UtcDateTime.AddSeconds(-2)
                || !Owned(hwnd,pid,dialogPid)) throw new InvalidOperationException();
            stage="files";
            var files = req.GetProperty("files").EnumerateArray().Select(x => x.GetString() ?? "").ToArray();
            if(files.Length < 1 || files.Length > 20 || files.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=files.Length
                || files.Any(x => !Path.IsPathFullyQualified(x) || x.IndexOfAny(new[]{'"','\r','\n'})>=0 || !File.Exists(x)
                || !Regex.IsMatch(Path.GetFileName(x), @"^[-a-f0-9]{36}\.(jpg|png|webp)$",RegexOptions.IgnoreCase)
                || (File.GetAttributes(x)&FileAttributes.ReparsePoint)!=0)) throw new InvalidOperationException();
            stage="uia-init";
            using var automation = new UIA3Automation();
            stage="uia-dialog";
            if(!Dialog(hwnd,pid,dialogPid))throw new InvalidOperationException();
            // UIA3 can expose Chromium's Win32 picker as a generic pane with incomplete properties.
            // Use native class/title/ownership checks independently, then verify UIA HWND when available.
            var dialog = automation.FromHandle(hwnd);
            if(dialog.Properties.NativeWindowHandle.ValueOrDefault!=hwnd)throw new InvalidOperationException();
            stage="controls";
            var editHwnd=new IntPtr(req.GetProperty("editHwnd").GetInt64());
            var buttonHwnd=new IntPtr(req.GetProperty("buttonHwnd").GetInt64());
            if(!Owned(hwnd,pid,dialogPid)||!Control(hwnd,editHwnd,dialogPid,1148,"Edit")||!Control(hwnd,buttonHwnd,dialogPid,1,"Button"))throw new InvalidOperationException();
            stage="uia-controls";
            var edit=automation.FromHandle(editHwnd);
            var button=automation.FromHandle(buttonHwnd);
            if(edit.Properties.NativeWindowHandle.ValueOrDefault!=editHwnd||button.Properties.NativeWindowHandle.ValueOrDefault!=buttonHwnd
                ||!Regex.IsMatch(WindowText(buttonHwnd),@"^(&?Abrir|&?Open)$"))throw new InvalidOperationException();
            stage="quote";
            var quoted=string.Join(" ",files.Select(x=>"\""+x+"\""));
            if(quoted.Length>32767)throw new InvalidOperationException();
            bool verified()=>Dialog(hwnd,pid,dialogPid)&&Control(hwnd,editHwnd,dialogPid,1148,"Edit")&&Control(hwnd,buttonHwnd,dialogPid,1,"Button");
            // Choose before any mutation. Never change executor after an uncertain action.
            stage="uia-patterns";
            if(edit.ControlType==ControlType.Edit&&button.ControlType==ControlType.Button&&edit.Patterns.Value.IsSupported&&button.Patterns.Invoke.IsSupported){
                var value=edit.Patterns.Value.Pattern;
                var invoke=button.Patterns.Invoke.Pattern;
                if(value.IsReadOnly.Value||!verified())throw new InvalidOperationException();
            stage="uia-write";
                value.SetValue(quoted);
                if(value.Value.Value!=quoted||!verified())throw new InvalidOperationException();
            stage="uia-invoke";
                invoke.Invoke();
                Console.WriteLine("{\"state\":\"invoked\",\"executor\":\"flaui\"}");
            } else {
                // FlaUI validated the exact dialog and button identity; Win32 is the bounded executor
                // for Chromium UtilWin controls exposed by the accessibility provider as Pane.
            stage="native-write";
                if(!verified()||SendMessageTimeout(editHwnd,0x000C,UIntPtr.Zero,quoted,3,2000,out var r)==IntPtr.Zero||r==UIntPtr.Zero)throw new InvalidOperationException();
            stage="native-invoke";
                if(!verified()||!ReadExact(editHwnd,quoted)||SendMessageTimeout(buttonHwnd,0x00F5,UIntPtr.Zero,IntPtr.Zero,3,3000,out _)==IntPtr.Zero)throw new InvalidOperationException();
                Console.WriteLine("{\"state\":\"invoked\",\"executor\":\"flaui-win32-exact-controls\"}");
            }
            return 0;
        }
        catch { Console.WriteLine(JsonSerializer.Serialize(new {state="blocked",reason=stage})); return 1; }
    }
}
