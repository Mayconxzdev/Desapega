import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {companionExtensionIdentity} from '../src/integrations/companion-identity.js';

const dir=path.resolve('extensions/desapega-companion');
const expected=companionExtensionIdentity(dir).id;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-companion-chromium-'));
let context;
try{
  context=await chromium.launchPersistentContext(profile,{
    channel:'chromium',headless:true,
    args:['--disable-extensions-except='+dir,'--load-extension='+dir],
  });
  let sw=context.serviceWorkers()[0];
  if(!sw)sw=await context.waitForEvent('serviceworker',{timeout:15000});
  const actual=new URL(sw.url()).host;
  if(actual!==expected)throw new Error('Real Chromium extension ID mismatch: '+actual+' expected '+expected);
  console.log(JSON.stringify({chromiumExtensionLoaded:true,idMatches:true,id:actual,isolatedProfile:true}));
}finally{
 await context?.close().catch(()=>{});
 fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});
}
