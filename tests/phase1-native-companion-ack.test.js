import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../extensions/desapega-companion/background.js', import.meta.url), 'utf8');
function setup() {
  const requests = [], frames = [], listeners = {};
  const add = () => {};
  const api = {
    storage: { local: { get: async () => ({clientId:'test-client'}), set: async () => {} } },
    runtime: {
      connectNative: () => ({
        onMessage: { addListener: f => { listeners.message = f; } },
        onDisconnect: { addListener: add },
        postMessage: msg => frames.push(msg), disconnect: () => {},
      }),
      onInstalled: { addListener: add }, onMessage: { addListener: add },
    },
    alarms: { create: add, onAlarm: { addListener: add } },
    tabs: { query: async () => [{id:1,url:'https://www.olx.com.br/anunciar'}],
      sendMessage: async (id, msg) => { requests.push({id,msg}); return {ok:true}; } },
  };
  const ctx = vm.createContext({ chrome:api, URL, Date, setInterval: add });
  vm.runInContext(source, ctx);
  return {ctx,requests,frames};
}
test('native heartbeat ACK actually dispatches queued commands and returns correlated results', async () => {
  const {ctx,requests,frames} = setup();
  await ctx.handleHostMessage({type:'heartbeat_ack',ok:true,server:{pendingCommands:[
    {id:'native-1',kind:'observe_fields',platform:'olx',expiresAtMs:Date.now()+10000},
  ]}});
  assert.equal(requests.length,1);
  assert.equal(requests[0].msg.command.id,'native-1');
  assert.equal(frames[0].type,'command_result');
  assert.equal(frames[0].payload.commandId,'native-1');
  assert.equal(frames[0].payload.platform,'olx');
});
test('expired native command does not reach the tab', async () => {
  const {ctx,requests,frames} = setup();
  await ctx.handleHostMessage({type:'heartbeat_ack',ok:true,server:{pendingCommands:[
    {id:'expired',kind:'observe_fields',platform:'olx',expiresAtMs:Date.now()-1000},
  ]}});
  assert.equal(requests.length,0);
  assert.equal(frames[0].payload.response.reason,'command_expired');
});
