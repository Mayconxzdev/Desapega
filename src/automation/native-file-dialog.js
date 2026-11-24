import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';

// Only managed browser file dialogs. No coordinates, keyboard injection or unrelated windows.
export const WINDOWS_DIALOG_SCRIPT=String.raw`
$ErrorActionPreference='Stop'
try {
  $req=[Console]::In.ReadToEnd() | ConvertFrom-Json
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DialogOwner {
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h,uint cmd);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("shell32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr CommandLineToArgvW(string cmd,out int count);
 [DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr h);
 public static string[] Args(string cmd) {int n;IntPtr p=CommandLineToArgvW(cmd,out n);if(p==IntPtr.Zero)return new string[0];try{string[] a=new string[n];for(int i=0;i<n;i++)a[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(p,i*IntPtr.Size));return a;}finally{LocalFree(p);}}
 public delegate bool EnumProc(IntPtr h,IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb,IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,System.Text.StringBuilder b,int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 public static IntPtr[] Dialogs(uint browserPid,uint dialogPid){var result=new System.Collections.Generic.List<IntPtr>();EnumWindows((h,l)=>{if(Owned(h,browserPid,dialogPid)&&IsWindowVisible(h)){var b=new System.Text.StringBuilder(64);GetClassName(h,b,64);if(b.ToString()=="#32770")result.Add(h);}return true;},IntPtr.Zero);return result.ToArray();}
 [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h,EnumProc cb,IntPtr l);
 [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent,IntPtr h);
 public static bool Control(IntPtr root,IntPtr h,uint pid,int id,string cls){uint actual;var b=new System.Text.StringBuilder(64);return h!=IntPtr.Zero&&IsChild(root,h)&&GetWindowThreadProcessId(h,out actual)!=0&&actual==pid&&GetDlgCtrlID(h)==id&&GetClassName(h,b,64)>0&&b.ToString()==cls&&IsWindowVisible(h)&&IsWindowEnabled(h);}
 public static IntPtr[] Controls(IntPtr root,uint pid,int id,string cls){var result=new System.Collections.Generic.List<IntPtr>();EnumChildWindows(root,(h,l)=>{if(Control(root,h,pid,id,cls))result.Add(h);return true;},IntPtr.Zero);return result.ToArray();}
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,string l,uint flags,uint timeout,out UIntPtr result);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,System.Text.StringBuilder l,uint flags,uint timeout,out UIntPtr result);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr result);
 public static bool SetExactText(IntPtr root,IntPtr h,uint browser,uint pid,string text){
  if(!Owned(root,browser,pid)||!Control(root,h,pid,1148,"Edit")||text.Length>32767)return false;
  UIntPtr r;
  if(SendMessageTimeout(h,0x000C,UIntPtr.Zero,text,3,2000,out r)==IntPtr.Zero||r==UIntPtr.Zero)return false;
  var b=new System.Text.StringBuilder(text.Length+2);
  return SendMessageTimeout(h,0x000D,(UIntPtr)(uint)b.Capacity,b,3,2000,out r)!=IntPtr.Zero&&b.ToString()==text;
 }
 public static bool OpenExact(IntPtr root,IntPtr h,uint browser,uint pid){
  if(!Owned(root,browser,pid)||!Control(root,h,pid,1,"Button"))return false;
  UIntPtr r;
  return SendMessageTimeout(h,0x00F5,UIntPtr.Zero,IntPtr.Zero,3,3000,out r)!=IntPtr.Zero;
 }
 public static bool Owned(IntPtr h,uint browserPid,uint dialogPid){uint p;if(h==IntPtr.Zero||GetWindowThreadProcessId(h,out p)==0||p!=dialogPid)return false;IntPtr owner=GetWindow(h,4);if(owner==IntPtr.Zero)return false;return GetWindowThreadProcessId(owner,out p)!=0&&p==browserPid;}
}
'@
  $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
  $profile=[IO.Path]::GetFullPath([string]$req.profile).TrimEnd('\')
  $cutoff=[DateTimeOffset]::FromUnixTimeMilliseconds([long]$req.startedAt).UtcDateTime.AddSeconds(-2)
  $browser=@(Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='chromium.exe' OR Name='msedge.exe'" | Where-Object {
    if($_.SessionId -ne $session -or -not $_.CommandLine -or $_.CreationDate.ToUniversalTime() -lt $cutoff){return $false}
    $argsList=[DialogOwner]::Args($_.CommandLine)
    if(@($argsList | Where-Object {$_ -like '--type=*'}).Count){return $false}
    $profileArgs=@($argsList | Where-Object {$_ -like '--user-data-dir=*'})
    if($profileArgs.Count -ne 1){return $false}
    try{return [IO.Path]::GetFullPath($profileArgs[0].Substring(16)).TrimEnd('\') -ieq $profile}catch{return $false}
  })
  if($browser.Count -ne 1){throw 'browser_not_unique'}
  $browserPid=[uint32]$browser[0].ProcessId
  $AE=[System.Windows.Automation.AutomationElement]
  $TS=[System.Windows.Automation.TreeScope]
  $PC=[System.Windows.Automation.PropertyCondition]
  $CT=[System.Windows.Automation.ControlType]
  # Chrome for Testing hosts the picker in a verified direct UtilWin child.
  # Never consider other processes or another browser profile.
  $browserPath=$browser[0].ExecutablePath;$browserCreated=$browser[0].CreationDate
  $deadline=[DateTimeOffset]::UtcNow.AddSeconds(5);$dialogs=@()
  do {
    $dialogPids=@($browserPid)
    if($browserPath){
      $children=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$browserPid" | Where-Object {
        if($_.SessionId -ne $session -or -not $_.ExecutablePath -or $_.ExecutablePath -ine $browserPath -or -not $_.CommandLine -or $_.CreationDate -lt $browserCreated){return $false}
        $childArgs=[DialogOwner]::Args($_.CommandLine)
        return ($childArgs -contains '--type=utility') -and ($childArgs -contains '--utility-sub-type=chrome.mojom.UtilWin')
      })
      $dialogPids+=@($children|ForEach-Object{[uint32]$_.ProcessId})
    }
    $dialogs=@(foreach($candidatePid in $dialogPids){
      foreach($handle in [DialogOwner]::Dialogs($browserPid,$candidatePid)){
        $candidate=$AE::FromHandle($handle)
        if($candidate -and $candidate.Current.NativeWindowHandle -eq $handle.ToInt64() -and $candidate.Current.ProcessId -eq $candidatePid -and $candidate.Current.ClassName -eq '#32770' -and $candidate.Current.Name -match '^(Abrir|Open|Selecionar arquivos?|Select files?)$' -and $candidate.Current.IsEnabled -and -not $candidate.Current.IsOffscreen -and [DialogOwner]::Owned($handle,$browserPid,$candidatePid)){$candidate}
      }
    })
    if($dialogs.Count -gt 1){throw 'file_dialog_not_unique'}
    if($dialogs.Count -eq 1){break}
    Start-Sleep -Milliseconds 100
  } while([DateTimeOffset]::UtcNow -lt $deadline)
  if($dialogs.Count -ne 1){throw 'file_dialog_not_unique'}
  $dialog=$dialogs[0]
  $hwnd=[IntPtr]$dialog.Current.NativeWindowHandle
  $dialogPid=[uint32]$dialog.Current.ProcessId
  # The shell UIA provider may omit the classic filename and open controls.
  # Resolve exact native IDs/classes inside the already authenticated dialog, then use UIA patterns.
  $editHandles=@([DialogOwner]::Controls($hwnd,$dialogPid,1148,'Edit'))
  $buttonHandles=@([DialogOwner]::Controls($hwnd,$dialogPid,1,'Button'))
  if($editHandles.Count -ne 1 -or $buttonHandles.Count -ne 1){throw 'file_controls_not_unique'}
  $editHwnd=$editHandles[0];$buttonHwnd=$buttonHandles[0]
  $edit=$AE::FromHandle($editHwnd);$button=$AE::FromHandle($buttonHwnd)
  if(-not $edit -or -not $button -or $edit.Current.ProcessId -ne $dialogPid -or $button.Current.ProcessId -ne $dialogPid -or $button.Current.Name -notmatch '^(&?Abrir|&?Open)$'){throw 'file_controls_not_unique'}
  $valuePattern=$null;$invokePattern=$null
  $uiaAvailable=($edit.Current.ControlType -eq $CT::Edit -and $button.Current.ControlType -eq $CT::Button -and $edit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$valuePattern) -and $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$invokePattern))
  if(-not [DialogOwner]::Owned($hwnd,$browserPid,$dialogPid)){throw 'dialog_changed'}
  $files=@($req.files)
  if($files.Count -lt 1 -or $files.Count -gt 20){throw 'invalid_files'}
  if($req.flauiHelper){
    $payload=@{pid=$browserPid;dialogPid=$dialogPid;hwnd=$hwnd.ToInt64();editHwnd=$editHwnd.ToInt64();buttonHwnd=$buttonHwnd.ToInt64();startedAt=$req.startedAt;files=$files} | ConvertTo-Json -Compress
    $info=New-Object Diagnostics.ProcessStartInfo
    $info.FileName=[string]$req.flauiHelper;$info.UseShellExecute=$false;$info.CreateNoWindow=$true
    $info.RedirectStandardInput=$true;$info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
    $info.StandardOutputEncoding=[Text.Encoding]::UTF8
    $helper=[Diagnostics.Process]::Start($info)
    try{
      $output=$helper.StandardOutput.ReadToEndAsync();$stderr=$helper.StandardError.ReadToEndAsync()
      $helper.StandardInput.Write($payload);$helper.StandardInput.Close()
      if(-not $helper.WaitForExit(7000)){try{$helper.Kill()}catch{};throw 'flaui_uncertain'}
      $exitCode=$helper.ExitCode
      $result=$output.GetAwaiter().GetResult() | ConvertFrom-Json
    }finally{$helper.Dispose()}
    if($exitCode -ne 0){$stage=[string]$result.reason; if(@('request','browser','files','uia-init','uia-dialog','controls','uia-controls','quote','uia-patterns','uia-write','uia-invoke','native-write','native-invoke') -contains $stage){throw ('flaui_'+$stage)};throw 'flaui_uncertain'}
    if($result.state -ne 'invoked' -or @('flaui','flaui-win32-exact-controls') -notcontains $result.executor){throw 'flaui_blocked'}
    @{state='invoked';executor=$result.executor} | ConvertTo-Json -Compress
    return
  }
  $quoted=($files | ForEach-Object { '"'+[string]$_+'"' }) -join ' '
  if(-not $uiaAvailable){
    if(-not [DialogOwner]::SetExactText($hwnd,$editHwnd,$browserPid,$dialogPid,$quoted)){throw 'dialog_changed'}
    if(-not [DialogOwner]::Control($hwnd,$editHwnd,$dialogPid,1148,'Edit') -or -not [DialogOwner]::OpenExact($hwnd,$buttonHwnd,$browserPid,$dialogPid)){throw 'dialog_changed'}
    @{state='invoked';executor='win32-exact-controls'} | ConvertTo-Json -Compress
    return
  }
  if($valuePattern.Current.IsReadOnly){throw 'dialog_changed'}
  $valuePattern.SetValue($quoted)
  if($valuePattern.Current.Value -cne $quoted -or -not [DialogOwner]::Owned($hwnd,$browserPid,$dialogPid) -or -not [DialogOwner]::Control($hwnd,$editHwnd,$dialogPid,1148,'Edit') -or -not [DialogOwner]::Control($hwnd,$buttonHwnd,$dialogPid,1,'Button')){throw 'dialog_changed'}
  $invokePattern.Invoke()
  @{state='invoked';executor='windows-uia'} | ConvertTo-Json -Compress
} catch {
  $known=@('browser_not_unique','file_dialog_not_unique','file_controls_not_unique','uia_patterns_unavailable','dialog_changed','invalid_files','flaui_uncertain','flaui_blocked','flaui_request','flaui_browser','flaui_files','flaui_uia-init','flaui_uia-dialog','flaui_controls','flaui_uia-controls','flaui_quote','flaui_uia-patterns','flaui_uia-write','flaui_uia-invoke','flaui_native-write','flaui_native-invoke')
  $reason=[string]$_.Exception.Message
  if($known -notcontains $reason){$reason='windows_dialog_error'}
  @{state='blocked';reason=$reason} | ConvertTo-Json -Compress
}
`;

function runWindowsDialog(request){
 return new Promise((resolve,reject)=>{
  const executable=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const encoded=Buffer.from(WINDOWS_DIALOG_SCRIPT,'utf16le').toString('base64');
  const child=execFile(executable,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded],{windowsHide:true,timeout:15000,maxBuffer:65536},(error,stdout)=>{
   if(error)return reject(Error('Resultado do diálogo nativo incerto; não repetir.'));
   try{resolve(JSON.parse(stdout.trim()));}catch{reject(Error('Resposta do diálogo nativo inválida.'));}
  });
  child.stdin?.on('error',()=>{});child.stdin?.end(JSON.stringify(request));
 });
}

export function validateNativePhotos(photos,uploadsDir){
 if(!Array.isArray(photos)||photos.length<1||photos.length>20)return null;
 try{
  const root=fs.realpathSync(uploadsDir);const checked=[];
  for(const file of photos){
   if(typeof file!=='string'||!path.isAbsolute(file)||/["\r\n]/.test(file)||!/^[-a-f0-9]{36}\.(jpg|png|webp)$/i.test(path.basename(file)))return null;
   if(!fs.lstatSync(file).isFile()||path.dirname(fs.realpathSync(file))!==root)return null;
   checked.push(fs.realpathSync(file));
  }
  return new Set(checked).size===checked.length?checked:null;
 }catch{return null;}
}

export function verifiedFlaUiHelper(dataDir){
 try{const root=path.join(dataDir,'external-flaui'),exe=path.join(root,'Desapega.FlaUI.exe');const manifest=JSON.parse(fs.readFileSync(path.join(root,'verified.json'),'utf8'));if(manifest.version!=='5.0.0'||manifest.protocol!==2||!fs.lstatSync(exe).isFile()||createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==manifest.sha256)return null;return exe;}catch{return null;}
}

export class NativeFileDialog {
 constructor({dataDir,platform=process.platform,runner=runWindowsDialog}={}){this.dataDir=dataDir;this.platform=platform;this.runner=runner;this.busy=false;this.lastDiagnostic=null;this.lastExecutor=null;}
 supported(){return this.platform==='win32';}
 async select({browser,photos,useFlaUi=false}){
  if(this.busy)return false;
  this.lastDiagnostic=null;this.lastExecutor=null;
  if(!this.supported()||!browser||browser.headless!==false||!['chrome','msedge','chromium'].includes(browser.channel)){this.lastDiagnostic='unsupported_browser_or_os';return false;}
  const startedAt=Number(browser.launchStartedAt);if(!Number.isSafeInteger(startedAt)||startedAt<=0||startedAt>Date.now()){this.lastDiagnostic='invalid_launch_identity';return false;}
  const root=path.resolve(this.dataDir,'profiles'),profile=path.resolve(browser.launchDir||'');
  if(!profile.startsWith(root+path.sep)||!browser.fencingToken){this.lastDiagnostic='invalid_profile_identity';return false;}
  const files=validateNativePhotos(photos,path.join(this.dataDir,'uploads'));if(!files){this.lastDiagnostic='invalid_files';return false;}
  const flauiHelper=useFlaUi?verifiedFlaUiHelper(this.dataDir):null;if(useFlaUi&&!flauiHelper){this.lastDiagnostic='unverified_flaui';return false;}
  this.busy=true;
  try{
   const out=await this.runner({profile,startedAt,files,...(flauiHelper?{flauiHelper}:{})});
   if(out?.state==='invoked'){this.lastDiagnostic='invoked';this.lastExecutor=['flaui','flaui-win32-exact-controls','win32-exact-controls','windows-uia'].includes(out.executor)?out.executor:null;return true;}
   const reasons=['browser_not_unique','file_dialog_not_unique','file_controls_not_unique','uia_patterns_unavailable','dialog_changed','invalid_files','flaui_uncertain','flaui_blocked','flaui_request','flaui_browser','flaui_files','flaui_uia-init','flaui_uia-dialog','flaui_controls','flaui_uia-controls','flaui_quote','flaui_uia-patterns','flaui_uia-write','flaui_uia-invoke','flaui_native-write','flaui_native-invoke','windows_dialog_error'];
   this.lastDiagnostic=reasons.includes(out?.reason)?out.reason:'blocked';
   return false;
  }catch(error){this.lastDiagnostic='native_result_uncertain';throw error;}
  finally{this.busy=false;}
 }
}
