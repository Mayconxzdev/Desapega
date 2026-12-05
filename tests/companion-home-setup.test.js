import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const script=path.join(root,'releases','Desapega-Ativar-Companion.ps1');
const code=fs.readFileSync(script,'utf8');
const ps=(args)=>spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',script,...args],{
  cwd:root,encoding:'utf8',timeout:30000,maxBuffer:1024*1024
});

test('Companion host only writes HKCU after owner-supplied valid extension ID, supports WhatIf and safe unregister',()=>{
  assert.match(code,/\^\[a-p\]\{32\}\$/);
  assert.match(code,/SupportsShouldProcess=\$true/);
  assert.match(code,/\$PSCmdlet\.ShouldProcess/);
  assert.match(code,/HKCU:\\Software/);
  assert.match(code,/allowed_origins/);
  assert.match(code,/already|existente|diferente/i);
  assert.doesNotMatch(code,/(?:HKLM:|Set-ExecutionPolicy|reset --hard|DisableRealtimeMonitoring)/i);
});

test('inspect and WhatIf use isolated files without registry writes, reject invented extension IDs',t=>{
  if(process.platform!=='win32'){
    assert.match(code,/\$Action -eq 'inspect'/);
    return;
  }
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-companion-optin-'));
  const app=path.join(dir,'installed','desapega.exe'),sidecar=path.join(dir,'installed','sidecar');
  const data=path.join(dir,'local-data');
  try{
    fs.mkdirSync(path.join(sidecar,'extensions','desapega-companion'),{recursive:true});
    for(const rel of ['node.exe','native-messaging-host.mjs','extensions/desapega-companion/manifest.json']){
      fs.writeFileSync(path.join(sidecar,rel),'fixture only');
    }
    fs.writeFileSync(app,'fixture executable not installed or launched');
    const insp=ps(['-Action','inspect','-Browser','Chrome','-AppExe',app,'-DataDir',data]);
    assert.equal(insp.status,0,insp.stderr||insp.stdout);
    const report=JSON.parse(insp.stdout.trim());
    assert.equal(report.installedApp,true);
    assert.equal(report.sidecarIncluded,true);
    // A máquina pode ter um registro HKCU antigo mesmo com DataDir de teste isolado.
    // Inspeção nunca deve interpretar o registro como confirmação de conexão real.
    assert.equal(typeof report.registered,'boolean');
    assert.equal(report.nativeHost==='registered_not_verified'||report.nativeHost==='not_verified'||report.nativeHost==='stale_registry_missing_manifest',true);
    assert.equal(report.commercialProof,false);
    const dry=ps(['-Action','register','-Browser','Chrome','-ExtensionId','abcdefghijklmnopabcdefghijklmnop','-AppExe',app,'-DataDir',data,'-WhatIf']);
    if(report.registered){
      // Registro real existente de outra instalação não pode ser substituído nem em QA.
      assert.notEqual(dry.status,0,'Inscrição externa não deve ser aceita pelo DataDir isolado.');
      assert.match(dry.stderr+dry.stdout,/registro|existing|outro|sobrescrever/i);
    }else{
      assert.equal(dry.status,0,dry.stderr||dry.stdout);
      assert.match(dry.stdout,/"mode":"register"/);
    }
    assert.equal(fs.existsSync(data),false,'-WhatIf must not materialize host or registry files');
    const invalid=ps(['-Action','register','-Browser','Chrome','-ExtensionId','bad','-AppExe',app,'-DataDir',data]);
    assert.notEqual(invalid.status,0);
    assert.match(invalid.stderr+invalid.stdout,/ID inv/i);
    assert.equal(fs.existsSync(data),false);
  }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
});
