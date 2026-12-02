import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.js';
import { QuotaLedger } from '../src/ai/quota-ledger.js';
import { selectDegradation } from '../src/ai/degrade.js';
import { FreeGateway } from '../src/ai/free-gateway.js';

test('v7 backs up and upgrades an existing v6 database, preserving data', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-v7-'));
  let store;
  try {
    store=new Store(dir);
    store.setSetting('test.v6','preserved');
    store.db.exec('DROP TABLE sale_signal; DROP TABLE quota_reservation; DROP TABLE quota; DELETE FROM schema_migrations WHERE version>=7');
    store.close();
    store=new Store(dir);
    assert.equal(store.getSchemaVersion(),8);
    assert.equal(store.getSetting('test.v6'),'preserved');
    const backups=fs.readdirSync(path.join(dir,'migration-backups')).filter(name=>name.startsWith('before-v7-'));
    assert.equal(backups.length,1);
    const original=new DatabaseSync(path.join(dir,'migration-backups',backups[0]),{readOnly:true});
    try {
      assert.equal(original.prepare('SELECT MAX(version) v FROM schema_migrations').get().v,6);
      assert.equal(original.prepare("SELECT value FROM settings WHERE key='test.v6'").get().value,'preserved');
    } finally { original.close(); }
  } finally {try{store?.close()}finally{fs.rmSync(dir,{recursive:true,force:true});}}
});

test('quota rejects paid/duplicate calls, charges uncertain attempts, and shares caps across models', () => {
  const store=new Store(null,{memory:true});
  try {
    const ledger=new QuotaLedger({store,clock:()=>Date.UTC(2026,11,2)});
    const policy={costModel:'free',dailyRequests:10,dailyTokens:1000};
    const make=(id,model='m')=>({id,provider:'p',model,tokensIn:50,maxTokensOut:50,policy});
    assert.equal(ledger.reserve({...make('paid'),policy:{...policy,costModel:'paid'}}).allowed,false);
    assert.equal(ledger.reserve(make('r1')).allowed,true);
    assert.equal(ledger.reserve(make('r1')).reason,'already_reserved');
    assert.equal(ledger.settle('r1',{tokensIn:10,tokensOut:10}),true);
    assert.equal(ledger.settle('r1',{tokensIn:1,tokensOut:1}),false);
    for(let i=2;i<=8;i++)assert.equal(ledger.reserve(make('r'+i,'m'+i)).allowed,true);
    assert.equal(ledger.usage('p').requests,8);
    assert.equal(ledger.reserve(make('r9')).reason,'last_resort_only');
    assert.equal(ledger.reserve({...make('r9'),lastResort:true}).allowed,true);
    assert.equal(ledger.reserve({...make('r10'),lastResort:true}).reason,'quota_cutoff');
  } finally {store.close();}
});

test('gateway is opt-in, rejects private input, and counts requests before I/O', async () => {
  const store=new Store(null,{memory:true});
  let calls=0;
  try {
    const gateway=new FreeGateway({store,env:{DESAPEGA_GATEWAY_PROVIDER:'test',DESAPEGA_GATEWAY_MODEL:'test-model',DESAPEGA_GATEWAY_COST_MODEL:'free',DESAPEGA_GATEWAY_DAILY_REQUESTS:'20',DESAPEGA_GATEWAY_DAILY_TOKENS:'10000'},fetcher:async(url)=>{
      calls++;assert.equal(url,'http://127.0.0.1:20128/v1/chat/completions');assert.equal(gateway.ledger.usage('test').requests,calls);
      return {ok:true,json:async()=>({model:'test-model',choices:[{message:{content:'Galaxy S22'}}],usage:{prompt_tokens:20,completion_tokens:5}})};
    }});
    const msg=[{role:'user',content:'Modelo Galaxy S22'}];
    assert.equal(await gateway.chat(msg,{publicData:true}),null);
    assert.equal(await gateway.chat(msg,{consent:true}),null);
    assert.equal(await gateway.chat([{role:'user',content:'CPF 12345678901'}],{consent:true,publicData:true}),null);
    assert.equal(calls,0);
    assert.equal((await gateway.chat(msg,{consent:true,publicData:true})).text,'Galaxy S22');
    assert.equal(gateway.ledger.usage('test').tokensOut,5);
    assert.equal(gateway.status(true).qualification,'not_homologated');
    assert.equal(selectDegradation({configured:true,consent:true,quotaState:'cutoff'}),'L3');
  } finally {store.close();}
});
