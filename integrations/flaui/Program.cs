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
    private static bool Owned(IntPtr h, uint pid)
    {
        if (h == IntPtr.Zero || GetWindowThreadProcessId(h, out var actual) == 0 || actual != pid) return false;
        var owner = GetWindow(h, 4);
        return owner != IntPtr.Zero && GetWindowThreadProcessId(owner, out actual) != 0 && actual == pid;
    }
    [STAThread]
    private static int Main()
    {
        try
        {
            var input = Console.In.ReadToEnd();
            if (input.Length > 65536) throw new InvalidOperationException();
            using var doc = JsonDocument.Parse(input);
            var req = doc.RootElement;
            var pid = req.GetProperty("pid").GetUInt32();
            var hwnd = new IntPtr(req.GetProperty("hwnd").GetInt64());
            using var process = Process.GetProcessById((int)pid);
            if (!new[] {"chrome","chromium","msedge"}.Contains(process.ProcessName.ToLowerInvariant())
                || process.SessionId != Process.GetCurrentProcess().SessionId
                || process.StartTime.ToUniversalTime() < DateTimeOffset.FromUnixTimeMilliseconds(req.GetProperty("startedAt").GetInt64()).UtcDateTime.AddSeconds(-2)
                || !Owned(hwnd,pid)) throw new InvalidOperationException();
            var files = req.GetProperty("files").EnumerateArray().Select(x => x.GetString() ?? "").ToArray();
            if(files.Length < 1 || files.Length > 20 || files.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=files.Length
                || files.Any(x => !Path.IsPathFullyQualified(x) || x.IndexOfAny(new[]{'"','\r','\n'})>=0 || !File.Exists(x)
                || !Regex.IsMatch(Path.GetFileName(x), @"^[-a-f0-9]{36}\.(jpg|png|webp)$",RegexOptions.IgnoreCase)
                || (File.GetAttributes(x)&FileAttributes.ReparsePoint)!=0)) throw new InvalidOperationException();
            using var automation = new UIA3Automation();
            var dialog = automation.FromHandle(hwnd);
            if(dialog.ClassName != "#32770" || !Regex.IsMatch(dialog.Name,@"^(Abrir|Open|Selecionar arquivos?|Select files?)$") || !dialog.IsEnabled || dialog.IsOffscreen) throw new InvalidOperationException();
            var edits = dialog.FindAllDescendants(cf=>cf.ByControlType(ControlType.Edit)).Where(e=>e.IsEnabled&&!e.IsOffscreen&&(e.AutomationId=="1148"||Regex.IsMatch(e.Name,@"^(File name|Nome do arquivo):?$")||e.Parent?.AutomationId=="1148")).ToArray();
            var buttons = dialog.FindAllDescendants(cf=>cf.ByControlType(ControlType.Button)).Where(e=>e.IsEnabled&&!e.IsOffscreen&&e.AutomationId=="1"&&Regex.IsMatch(e.Name,@"^(&?Abrir|&?Open)$")).ToArray();
            if(edits.Length!=1||buttons.Length!=1||!Owned(hwnd,pid)) throw new InvalidOperationException();
            var value=edits[0].Patterns.Value.Pattern;
            var invoke=buttons[0].Patterns.Invoke.Pattern;
            if(value.IsReadOnly.Value) throw new InvalidOperationException();
            var quoted=string.Join(" ",files.Select(x=>"\""+x+"\""));
            value.SetValue(quoted);
            if(value.Value.Value!=quoted||!Owned(hwnd,pid)||!buttons[0].IsEnabled)throw new InvalidOperationException();
            invoke.Invoke();
            Console.WriteLine("{\"state\":\"invoked\"}");
            return 0;
        }
        catch { Console.WriteLine("{\"state\":\"blocked\"}"); return 1; }
    }
}
