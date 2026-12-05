import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApplication } from '../../src/server.js';
import { appConfig } from '../../src/config.js';
import { verifyBackupFile } from '../../src/backup.js';
import { Store } from '../../src/store.js';
import { WhatsAppChannel } from '../../src/channels/whatsapp.js';

test('badSession snapshots every encrypted WhatsApp auth row without decrypting credentials into settings', t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(),'desapega-wa-creds-snapshot-'));
  const store = new Store(dataDir);
  t.after(() => { store.close();fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3}); });
  store.setWhatsappAuth('creds','credential-secret-fixture');
  store.setWhatsappAuth('signal-key-1','signal-secret-fixture');
  const encryptedRows = store.db.prepare('SELECT key,encrypted_value,updated_at FROM whatsapp_auth ORDER BY key').all().map(row=>({...row}));
  const channel = new WhatsAppChannel({store,security:{},dataDir});
  assert.equal(channel.preserveAuthForRepair(),true);
  const snapshot = Object.entries(store.listSettings()).find(([key])=>key.startsWith('whatsapp_auth_encrypted_snapshot_'));
  const payload = JSON.parse(snapshot?.[1] || '{}');
  assert.deepEqual(payload.rows,encryptedRows);
  assert.equal(JSON.stringify(payload).includes('credential-secret-fixture'),false);
  assert.equal(JSON.stringify(payload).includes('signal-secret-fixture'),false);
  assert.equal(store.listAudit(5).some(item=>item.action==='whatsapp.credentials_snapshot_saved'),true);
});

test('WhatsApp recovery supports a saved stale disconnected session with unknown error after verified backup and confirmation', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(),'desapega-wa-repair-'));
  const order = [];
  const whatsapp = {
    status:'error',
    onMessage:()=>()=>{},
    getStatus:()=>({status:whatsapp.status,disconnectReason:'unknown',lastError:'Conexão interrompida'}),
    hasSavedSession:()=>true,
    preserveAuthForRepair:()=>{order.push('preserve-auth');return true;},
    disconnect:async options=>{assert.equal(options.clearAuth,true);order.push('clear-auth');whatsapp.status='disconnected';return whatsapp.getStatus();},
    connect:async options=>{assert.equal(options.mode,'qr');order.push('new-qr');whatsapp.status='qr_ready';return {...whatsapp.getStatus(),status:'qr_ready',qrCodeDataUrl:'data:image/png;base64,c2FtcGxl'};},
    sendMessage:async()=>({messageId:'sample-message-id'}),
    stop:async()=>{},
  };
  const app=createApplication(appConfig({port:0,dataDir,disableBackgroundWorker:true,disableAutoRestore:true}),{whatsapp});
  t.after(async()=>{await app.close();fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3});});
  await app.listen();
  const base='http://127.0.0.1:'+app.server.address().port;
  const first=await fetch(base+'/');
  const cookie=first.headers.get('set-cookie').split(';')[0];
  const rejected=await fetch(base+'/api/whatsapp/repair-session',{
    method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({confirm:false}),
  });
  assert.equal(rejected.status,400);
  assert.deepEqual(order,[]);
  const response=await fetch(base+'/api/whatsapp/repair-session',{
    method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({confirm:true}),
  });
  assert.equal(response.status,200);
  const result=await response.json();
  assert.deepEqual(order,['preserve-auth','clear-auth','new-qr']);
  assert.equal(result.status.status,'qr_ready');
  assert.equal(result.credentialSnapshot,true);
  const backupFile=path.join(dataDir,'backups',result.backup.fileName);
  const verified=verifyBackupFile(backupFile,result.backup.sha256);
  assert.equal(verified.bundle.includesSessions,false);
  assert.equal(verified.bundle.counts.products,0);
});
