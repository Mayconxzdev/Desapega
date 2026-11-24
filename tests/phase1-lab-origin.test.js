import test from 'node:test';
import assert from 'node:assert/strict';
import {isAllowedUrl} from '../src/platforms/registry.js';
test('laboratory origin is restricted to the configured port and no URL credentials',()=>{
 const previous=process.env.DESAPEGA_PORT;process.env.DESAPEGA_PORT='4177';
 try{
  assert.equal(isAllowedUrl('lab','http://127.0.0.1:4177/lab'),true);
  for(const url of ['http://127.0.0.1/lab','http://127.0.0.1:4180/lab','http://user:secret@127.0.0.1:4177/lab','http://localhost.evil.example:4177/lab','https://127.0.0.1:4177/lab'])assert.equal(isAllowedUrl('lab',url),false,url);
 }finally{if(previous===undefined)delete process.env.DESAPEGA_PORT;else process.env.DESAPEGA_PORT=previous;}
});
