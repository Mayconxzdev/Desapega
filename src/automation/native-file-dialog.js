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
 public static bool Owned(IntPtr h,uint pid){uint p;GetWindowThreadProcessId(h,out p);if(p!=pid)return false;IntPtr owner=GetWindow(h,4);if(owner==IntPtr.Zero)return false;GetWindowThreadProcessId(owner,out p);return p==pid;}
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
  $root=$AE::RootElement
  $condition=[System.Windows.Automation.PropertyCondition]::new($AE::ProcessIdProperty,[int]$browserPid)
  $dialogs=@($root.FindAll($TS::Children,$condition) | Where-Object {
    $_.Current.ClassName -eq '#32770' -and $_.Current.Name -match '^(Abrir|Open|Selecionar arquivos?|Select files?)$' -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen -and [DialogOwner]::Owned([IntPtr]$_.Current.NativeWindowHandle,$browserPid)
  })
  if($dialogs.Count -ne 1){throw 'file_dialog_not_unique'}
  $dialog=$dialogs[0]
  $hwnd=[IntPtr]$dialog.Current.NativeWindowHandle
  $walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
  $editCondition=[System.Windows.Automation.PropertyCondition]::new($AE::ControlTypeProperty,$CT::Edit)
  $edits=@($dialog.FindAll($TS::Descendants,$editCondition) | Where-Object {
    $parent=$walker.GetParent($_)
    $_.Current.IsEnabled -and -not $_.Current.IsOffscreen -and ($_.Current.AutomationId -eq '1148' -or $_.Current.Name -match '^(File name|Nome do arquivo):?$' -or ($parent -and $parent.Current.AutomationId -eq '1148'))
  })
  $buttonCondition=[System.Windows.Automation.PropertyCondition]::new($AE::ControlTypeProperty,$CT::Button)
  $buttons=@($dialog.FindAll($TS::Descendants,$buttonCondition) | Where-Object {
    $_.Current.AutomationId -eq '1' -and $_.Current.Name -match '^(&?Abrir|&?Open)$' -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen
  })
  if($edits.Count -ne 1 -or $buttons.Count -ne 1){throw 'file_controls_not_unique'}
  $valuePattern=$edits[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $invokePattern=$buttons[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  if($valuePattern.Current.IsReadOnly -or -not [DialogOwner]::Owned($hwnd,$browserPid)){throw 'dialog_changed'}
  $files=@($req.files)
  if($files.Count -lt 1 -or $files.Count -gt 20){throw 'invalid_files'}
  if($req.flauiHelper){
    $payload=@{pid=$browserPid;hwnd=$hwnd.ToInt64();startedAt=$req.startedAt;files=$files} | ConvertTo-Json -Compress
    $response=$payload | & ([string]$req.flauiHelper)
    if($LASTEXITCODE -ne 0){throw 'flaui_uncertain'}
    if(($response | ConvertFrom-Json).state -ne 'invoked'){throw 'flaui_blocked'}
    @{state='invoked';executor='flaui'} | ConvertTo-Json -Compress
    return
  }
  $quoted=($files | ForEach-Object { '"'+[string]$_+'"' }) -join ' '
  $valuePattern.SetValue($quoted)
  if($valuePattern.Current.Value -cne $quoted -or -not [DialogOwner]::Owned($hwnd,$browserPid) -or -not $buttons[0].Current.IsEnabled){throw 'dialog_changed'}
  $invokePattern.Invoke()
  @{state='invoked'} | ConvertTo-Json -Compress
} catch {
  $known=@('browser_not_unique','file_dialog_not_unique','file_controls_not_unique','dialog_changed','invalid_files','flaui_uncertain','flaui_blocked')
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
 try{const root=path.join(dataDir,'external-flaui'),exe=path.join(root,'Desapega.FlaUI.exe');const manifest=JSON.parse(fs.readFileSync(path.join(root,'verified.json'),'utf8'));if(manifest.version!=='5.0.0'||!fs.lstatSync(exe).isFile()||createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==manifest.sha256)return null;return exe;}catch{return null;}
}

export class NativeFileDialog {
 constructor({dataDir,platform=process.platform,runner=runWindowsDialog}={}){this.dataDir=dataDir;this.platform=platform;this.runner=runner;this.busy=false;this.lastDiagnostic=null;}
 supported(){return this.platform==='win32';}
 async select({browser,photos,useFlaUi=false}){
  if(this.busy)return false;
  this.lastDiagnostic=null;
  if(!this.supported()||!browser||browser.headless!==false||!['chrome','msedge','chromium'].includes(browser.channel)){this.lastDiagnostic='unsupported_browser_or_os';return false;}
  const startedAt=Number(browser.launchStartedAt);if(!Number.isSafeInteger(startedAt)||startedAt<=0||startedAt>Date.now()){this.lastDiagnostic='invalid_launch_identity';return false;}
  const root=path.resolve(this.dataDir,'profiles'),profile=path.resolve(browser.launchDir||'');
  if(!profile.startsWith(root+path.sep)||!browser.fencingToken){this.lastDiagnostic='invalid_profile_identity';return false;}
  const files=validateNativePhotos(photos,path.join(this.dataDir,'uploads'));if(!files){this.lastDiagnostic='invalid_files';return false;}
  const flauiHelper=useFlaUi?verifiedFlaUiHelper(this.dataDir):null;if(useFlaUi&&!flauiHelper){this.lastDiagnostic='unverified_flaui';return false;}
  this.busy=true;
  try{
   const out=await this.runner({profile,startedAt,files,...(flauiHelper?{flauiHelper}:{})});
   if(out?.state==='invoked'){this.lastDiagnostic='invoked';return true;}
   const reasons=['browser_not_unique','file_dialog_not_unique','file_controls_not_unique','dialog_changed','invalid_files','flaui_uncertain','flaui_blocked','windows_dialog_error'];
   this.lastDiagnostic=reasons.includes(out?.reason)?out.reason:'blocked';
   return false;
  }catch(error){this.lastDiagnostic='native_result_uncertain';throw error;}
  finally{this.busy=false;}
 }
}
