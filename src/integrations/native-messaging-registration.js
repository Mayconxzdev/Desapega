import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const COMPANION_BROWSER_REGISTRY_KEYS = Object.freeze({
  Chrome: 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\br.com.desapega.companion',
  Edge: 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\br.com.desapega.companion',
  Brave: 'HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\br.com.desapega.companion',
});
const placeholderId='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function runReg(args, exec = execFileSync) {
  return exec('reg.exe', args, { encoding:'utf8', windowsHide:true, timeout:5000, stdio:['ignore','pipe','pipe'] });
}

function readDefaultValue(browser, exec = execFileSync) {
  const key = COMPANION_BROWSER_REGISTRY_KEYS[browser];
  try {
    const output = runReg(['query',key,'/ve'],exec);
    const match = output.match(/\bREG_SZ\s+(.+)\s*$/im);
    if (!match) throw new Error('Valor Native Messaging não foi reconhecido.');
    return match[1].trim();
  } catch (error) {
    const details = String(error?.stderr || error?.message || '');
    if (/system was unable to find|registry key or value was not found|não foi possível localizar|nao foi possivel localizar|não pôde localizar|nao pode localizar|não encontrou a chave|nao encontrou a chave/i.test(details)) return null;
    if (error?.code === 'ENOENT') throw new Error('reg.exe não está disponível.');
    throw new Error('Não foi possível verificar o registro Native Messaging.');
  }
}

function managedPath(dataDir, candidate) {
  if (!candidate) return false;
  const root = path.resolve(dataDir,'native-messaging');
  const relative = path.relative(root,path.resolve(candidate));
  return relative !== '' && relative !== '..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
}

export function inspectNativeMessagingRegistration({dataDir,browser,exec=execFileSync,platform=process.platform}) {
  if (!Object.hasOwn(COMPANION_BROWSER_REGISTRY_KEYS,browser)) throw new Error('Navegador incompatível.');
  if (platform !== 'win32') return {browser,supported:false,status:'unsupported',registered:false,manifestExists:false,manifestValid:false,managed:false,hostFilesPrepared:false};
  const manifestPath=readDefaultValue(browser,exec);
  const launcherPath=path.join(dataDir,'native-messaging','desapega-native-host.cmd');
  let manifestValid=false;
  let allowedExtensionIds=[];
  if(manifestPath&&fs.existsSync(manifestPath)){
    try{
      const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
      manifestValid=manifest.name==='br.com.desapega.companion'&&manifest.type==='stdio'&&
        Array.isArray(manifest.allowed_origins)&&manifest.allowed_origins.length>0&&
        manifest.allowed_origins.every(origin=>new RegExp('^chrome-extension://[a-p]{32}/$').test(origin)&&
          origin!=='chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/')&&
        typeof manifest.path==='string'&&path.isAbsolute(manifest.path)&&fs.existsSync(manifest.path);
      if(manifestValid)allowedExtensionIds=manifest.allowed_origins.map(origin=>origin.slice('chrome-extension://'.length,-1));
    }catch{}
  }
  return {
    browser,
    supported:true,
    registered:Boolean(manifestPath),
    manifestExists:Boolean(manifestPath&&fs.existsSync(manifestPath)),
    manifestValid,
    allowedExtensionIds,
    status:!manifestPath?'not_registered':manifestValid?'registered_valid':'registered_stale',
    managed:managedPath(dataDir,manifestPath),
    hostFilesPrepared:fs.existsSync(launcherPath),
  };
}

export function inspectAllNativeMessagingRegistrations({dataDir,exec=execFileSync,platform=process.platform}) {
  return Object.keys(COMPANION_BROWSER_REGISTRY_KEYS).map(browser => {
    try{return inspectNativeMessagingRegistration({dataDir,browser,exec,platform});}
    catch{return {browser,supported:platform==='win32',status:'inspection_failed',registered:null,manifestExists:false,manifestValid:false,managed:false,hostFilesPrepared:false};}
  });
}

export function registerNativeMessagingHost({
  browser,
  extensionId,
  confirmed=false,
  dataDir,
  extensionDir,
  materialize,
  exec=execFileSync,
  platform=process.platform,
}) {
  if (platform !== 'win32') throw new Error('Registro Native Messaging está disponível somente no Windows.');
  if (!Object.hasOwn(COMPANION_BROWSER_REGISTRY_KEYS,browser)) throw new Error('Escolha Brave, Chrome ou Edge.');
  if (!confirmed) throw new Error('Confirme o registro do host nativo.');
  if (!/^[a-p]{32}$/.test(String(extensionId || '')) || extensionId===placeholderId) throw new Error('ID da extensão inválido.');
  if (!path.isAbsolute(dataDir)) throw new Error('Diretório local do Desapega inválido.');
  for (const file of ['manifest.json','background.js','content.js','popup.html','popup.js']) {
    if (!fs.existsSync(path.join(extensionDir,file))) throw new Error('A extensão Companion está incompleta.');
  }

  const registrations = inspectAllNativeMessagingRegistrations({dataDir,exec,platform});
  if(registrations.some(item=>item.status==='inspection_failed'))throw new Error('Não foi possível verificar todos os registros Native Messaging.');
  const current = readDefaultValue(browser,exec);
  if (current && !managedPath(dataDir,current)) throw new Error('Já existe um host de terceiros nesse registro. Ele foi preservado.');
  const allowedIds = new Set([extensionId]);
  for (const registration of registrations) {
    if (!registration.manifestValid || !registration.managed) continue;
    const manifestPath = readDefaultValue(registration.browser,exec);
    try {
      const existing = JSON.parse(fs.readFileSync(manifestPath,'utf8'));
      if (existing.name=== 'br.com.desapega.companion' && Array.isArray(existing.allowed_origins)) {
        for (const origin of existing.allowed_origins) {
          const match = new RegExp('^chrome-extension://([a-p]{32})/$').exec(origin);
          if (match && match[1] !== placeholderId) allowedIds.add(match[1]);
        }
      }
    } catch {}
  }
  const materialized=materialize({chromeExtensionIds:[...allowedIds]});
  const manifest=JSON.parse(fs.readFileSync(materialized.chromiumManifestPath,'utf8'));
  const origin='chrome-extension://'+extensionId+'/';
  if (manifest.name!=='br.com.desapega.companion'||manifest.type!=='stdio'||
      !Array.isArray(manifest.allowed_origins)||!manifest.allowed_origins.includes(origin)||
      !manifest.allowed_origins.every(value=>/^chrome-extension:\/\/[a-p]{32}\/$/.test(value)&&
        value!=='chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/')||
      !path.resolve(manifest.path).startsWith(path.resolve(dataDir,'native-messaging')+path.sep)) {
    throw new Error('Manifesto Native Messaging não corresponde à extensão autorizada.');
  }
  runReg(['add',COMPANION_BROWSER_REGISTRY_KEYS[browser],'/ve','/t','REG_SZ','/d',materialized.chromiumManifestPath,'/f'],exec);
  const verified=readDefaultValue(browser,exec);
  if (path.resolve(verified || '')!==path.resolve(materialized.chromiumManifestPath)) {
    throw new Error('O registro do host nativo não pôde ser verificado.');
  }
  return {browser,registered:true,manifestExists:true,hostFilesPrepared:true,extensionIdSupplied:true,connection:'registered_not_verified'};
}
