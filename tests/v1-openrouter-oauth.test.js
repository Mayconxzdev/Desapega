import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {OpenRouterOAuth} from '../src/ai/openrouter-oauth.js';
const wait=async(o)=>{for(let i=0;i<100;i++){if(!['awaiting','exchanging','starting'].includes(o.status().state))return o.status();await new Promise(r=>setTimeout(r,10));}throw Error('authorization timeout');};
const callback=(auth,overrides={})=>{const u=new URL(auth),c=new URL(u.searchParams.get('callback_url'));for(const [key,value] of Object.entries({state:u.searchParams.get('state'),code:'synthetic-code',...overrides}))c.searchParams.append(key,value);return c;};
test('PKCE loopback exchanges once, validates state and never exposes secret',async t=>{
 let exchanges=0,connects=0,verifier;
 const o=new OpenRouterOAuth({connect:async(key)=>{connects++;assert.equal(key,'test-secret');return {state:'eligible'}},fetcher:async(url,req)=>{exchanges++;assert.equal(url,'https://openrouter.ai/api/v1/auth/keys');const body=JSON.parse(req.body);verifier=body.code_verifier;assert.equal(body.code,'synthetic-code');assert.equal(body.code_challenge_method,'S256');return {ok:true,json:async()=>({key:'test-secret'})}}});t.after(()=>o.cancel());
 const {authorizationUrl}=await o.start();const auth=new URL(authorizationUrl);
 assert.equal(auth.origin,'https://openrouter.ai');assert.equal(auth.searchParams.get('code_challenge_method'),'S256');assert.equal(new URL(auth.searchParams.get('callback_url')).hostname,'127.0.0.1');
 assert.equal((await fetch(callback(authorizationUrl,{state:'wrong'}))).status,400);assert.equal(exchanges,0);
 assert.equal((await fetch(callback(authorizationUrl))).status,200);assert.deepEqual(await wait(o),{state:'eligible'});assert.equal(exchanges,1);assert.equal(connects,1);
 assert.equal(createHash('sha256').update(verifier).digest('base64url'),auth.searchParams.get('code_challenge'));assert.ok(!authorizationUrl.includes(verifier));assert.ok(!JSON.stringify(o.status()).includes('test-secret'));
});
test('cancel and provider rejection never activate a connection',async t=>{
 let calls=0;const o=new OpenRouterOAuth({connect:async()=>{calls++;return {state:'ineligible_account'}},fetcher:async()=>({ok:true,json:async()=>({key:'test-secret'})})});t.after(()=>o.cancel());
 const first=await o.start();assert.equal(o.cancel().state,'cancelled');await assert.rejects(fetch(callback(first.authorizationUrl)));assert.equal(calls,0);
 const next=await o.start();assert.equal((await fetch(callback(next.authorizationUrl))).status,200);assert.equal((await wait(o)).state,'ineligible_account');assert.equal(calls,1);
});
test('duplicate callback while exchange pending cannot mint a second key',async t=>{
 let release,exchanges=0,connected=0;const gate=new Promise(r=>release=r);const o=new OpenRouterOAuth({connect:async()=>{connected++;return {state:'eligible'}},fetcher:async()=>{exchanges++;await gate;return {ok:true,json:async()=>({key:'test-secret'})}}});t.after(()=>{release();o.cancel()});
 const first=await o.start();assert.equal((await fetch(callback(first.authorizationUrl))).status,200);assert.equal((await fetch(callback(first.authorizationUrl))).status,404);o.cancel();release();await new Promise(r=>setTimeout(r,20));assert.equal(exchanges,1);assert.equal(connected,0);
});
test('OpenRouter can replace the callback query with only its documented code and state',async t=>{
 const o=new OpenRouterOAuth({connect:async()=>({state:'eligible'}),fetcher:async()=>({ok:true,json:async()=>({key:'fixture-key'})})});
 t.after(()=>o.cancel());
 const auth=new URL((await o.start()).authorizationUrl);
 const cb=new URL(auth.searchParams.get('callback_url'));
 cb.search=new URLSearchParams({code:'fixture-code',state:auth.searchParams.get('state')}).toString();
 assert.equal((await fetch(cb)).status,200);
 assert.equal((await wait(o)).state,'eligible');
});
test('an OAuth denial without state is valid only on the active private path',async t=>{
 const o=new OpenRouterOAuth({connect:async()=>assert.fail('external denial cannot create a connection'),fetcher:async()=>assert.fail('denial cannot exchange a code')});
 t.after(()=>o.cancel());
 const auth=new URL((await o.start()).authorizationUrl);
 const cb=new URL(auth.searchParams.get('callback_url'));
 cb.searchParams.set('error','access_denied');
 const invalid=new URL(cb);
 invalid.pathname='/api/ai/oauth/callback/another-attempt';
 assert.equal((await fetch(invalid)).status,404);
 const mixed=callback(auth.href,{error:'access_denied'});
 assert.equal((await fetch(mixed)).status,400);
 assert.equal(o.status().state,'awaiting');
 assert.equal((await fetch(cb)).status,200);
 assert.equal(o.status().state,'denied');
});
