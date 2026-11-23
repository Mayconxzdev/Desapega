import test from 'node:test';
import assert from 'node:assert/strict';
import {isAllowedUrl} from '../src/platforms/registry.js';
import {chooseExecutor,SessionLock} from '../src/automation/router.js';
import {replaySteps} from '../src/browser/replay.js';
import {RECORDER_SCRIPT} from '../src/browser/recorder-script.js';

test('valida domínios e não aceita URLs similares de phishing',()=>{
  assert.equal(isAllowedUrl('olx','https://www.olx.com.br/anuncios'),true);
  assert.equal(isAllowedUrl('olx','https://olx.com.br.evil.example/'),false);
  assert.equal(isAllowedUrl('facebook','https://www.facebook.com/marketplace/'),true);
  assert.equal(isAllowedUrl('facebook','http://facebook.com/'),false);
  assert.equal(isAllowedUrl('lab','http://127.0.0.1:4177/lab'),true);
  assert.equal(isAllowedUrl('lab','http://127.0.0.1:8080/lab'),false);
});
test('mutex garante apenas um executor por sessão',()=>{
  const lock=new SessionLock();const release=lock.acquire('facebook');
  assert.equal(lock.busy('facebook'),true);
  assert.throws(()=>lock.acquire('facebook'));
  const releaseOlx=lock.acquire('olx');releaseOlx();release();release();
  assert.equal(lock.busy('facebook'),false);
});
test('roteador prefere semântico e pede humano em verificação de segurança',()=>{
  assert.equal(chooseExecutor({domMatches:1}).executor,'semantic');
  assert.equal(chooseExecutor({domMatches:0}).executor,'visual');
  assert.equal(chooseExecutor({domMatches:1,securityChallenge:true}).executor,'human');
});
test('replay real interrompe antes de clique de publicação',async()=>{
  let clicked=0;
  const locator={count:async()=>1,click:async()=>clicked++};
  const page={url:()=> 'https://www.facebook.com/marketplace/',getByRole:()=>locator,getByLabel:()=>locator,locator:()=>locator};
  const out=await replaySteps(page,{platform:'facebook',steps:[{kind:'click',selector:{css:'button'},critical:true}]});
  assert.equal(out.status,'needs_human_approval');
  assert.equal(clicked,0);
});
test('replay de laboratório usa parâmetros e executa passos',async()=>{
  const actions=[];
  const locator={count:async()=>1,fill:async(v)=>actions.push(['fill',v]),click:async()=>actions.push(['click'])};
  const page={url:()=> 'http://127.0.0.1:4177/lab',getByRole:()=>locator,getByLabel:()=>locator,locator:()=>locator};
  const steps=[{kind:'fill',selector:{css:'#lab-title'},input:'title'},
    {kind:'click',selector:{css:'#lab-publish'},critical:true}];
  const out=await replaySteps(page,{platform:'lab',steps,params:{title:'iPhone 13 128 GB'}});
  assert.equal(out.status,'replayed');
  assert.deepEqual(actions,[['fill','iPhone 13 128 GB'],['click']]);
});
test('script de gravação omite conteúdo digitado e campos de senha',()=>{
  assert.match(RECORDER_SCRIPT,/password/);
  assert.doesNotMatch(RECORDER_SCRIPT,/\.value[;,\)]/);
  assert.match(RECORDER_SCRIPT,/__desapegaRecord/);
});
