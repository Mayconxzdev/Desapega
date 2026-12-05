import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { getImagePath, uploadImage } from '../uploads.js';

const scanWindowsReceipt = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$storage = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$decoderType = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$engineType = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$resultType = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$language = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
} | Select-Object -First 1
function Await-Result($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  return $task.GetAwaiter().GetResult()
}
$filename = ConvertFrom-Json ([Console]::In.ReadToEnd())
$file = Await-Result ($storage::GetFileFromPathAsync($filename)) $storage
$stream = Await-Result ($file.OpenReadAsync()) $streamType
try {
  $decoder = Await-Result ($decoderType::CreateAsync($stream)) $decoderType
  $engine = $engineType::TryCreateFromLanguage($language::new('pt-BR'))
  if (-not $engine) { $engine = $engineType::TryCreateFromUserProfileLanguages() }
  if (-not $engine) { throw 'no_ocr_language' }
  if ($decoder.PixelWidth -gt $engineType::MaxImageDimension -or $decoder.PixelHeight -gt $engineType::MaxImageDimension) { throw 'image_dimensions' }
  $bitmap = Await-Result ($decoder.GetSoftwareBitmapAsync()) $bitmapType
  try { $text = (Await-Result ($engine.RecognizeAsync($bitmap)) $resultType).Text }
  finally { $bitmap.Dispose() }
  @{ text = $text } | ConvertTo-Json -Compress
} finally { $stream.Dispose() }
`;

export function parsePixReceipt(text) {
  const normalized = String(text??'').normalize('NFC').replace(/\s+/g,' ').slice(0,10000);
  if (!/\bpix\b/i.test(normalized)||!/\b(?:comprovante|transfer[eê]ncia|pagamento|recebimento)\b/i.test(normalized)||
      /\b(?:agendad[oa]|estornad[oa]|cancelad[oa]|pendente|simula[çc][aã]o)\b/i.test(normalized)) return null;
  const amounts = [...normalized.matchAll(/\bR\$\s*([\d.]+),([0-9]{2})(?!\d)/gi)]
    .map(match=>Number(match[1].replaceAll('.',''))*100+Number(match[2]));
  const unique = [...new Set(amounts.filter(amount=>Number.isSafeInteger(amount)&&amount>0))];
  return unique.length===1?{amountCents:unique[0]}:null;
}

export async function scanPixReceipt(dataDir, imageId) {
  if (process.platform!=='win32') throw Error('OCR de comprovante indisponível neste sistema.');
  const file=getImagePath(dataDir,imageId);
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.size>5*1024*1024||!/\.(?:jpg|png)$/i.test(file))throw Error('Envie um comprovante JPG ou PNG de até 5 MB.');
  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const command=Buffer.from(scanWindowsReceipt,'utf16le').toString('base64');
  const output=await new Promise((resolve,reject)=>{
    const child=execFile(powershell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',command],
      {windowsHide:true,timeout:20000,maxBuffer:65536,encoding:'utf8'},(error,stdout)=>{
        if(error)reject(Error('Não foi possível ler o comprovante neste computador.'));
        else resolve(stdout);
      });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(file));
  });
  const proof=parsePixReceipt(JSON.parse(output).text);
  if(!proof)throw Error('Comprovante Pix sem valor inequívoco.');
  return proof;
}

export async function scanUploadedPixReceipt({ mime, base64 }) {
  if(!['image/jpeg','image/png'].includes(mime))throw Error('Envie um comprovante JPG ou PNG.');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-receipt-ocr-'));
  try {
    const image=uploadImage(dir,{mime,base64});
    return await scanPixReceipt(dir,image.id);
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
