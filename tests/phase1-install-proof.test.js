import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {hasInstallProof,writeInstallProof,invalidateInstallProof} from '../src/integrations/install-proof.js';
import {OptionalObservers} from '../src/automation/optional-observers.js';
test('an SDK package left by a failed installation is unavailable until audited; lock changes invalidate approval',t=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-audit-proof-'));t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
 const root=path.join(dataDir,'external-observers','stagehand'),pkg=path.join(root,'node_modules','@browserbasehq','stagehand');fs.mkdirSync(pkg,{recursive:true});
 fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({version:'4.4.0'}));
 fs.writeFileSync(path.join(root,'package.json'),'{}');fs.writeFileSync(path.join(root,'package-lock.json'),'{}');
 const observers=new OptionalObservers({dataDir,enabled:true});
 assert.equal(observers.installed('stagehand'),false);writeInstallProof(root,'node-observers:stagehand');
 assert.equal(observers.installed('stagehand'),true);assert.equal(hasInstallProof(root,'wrong-scope'),false);
 fs.writeFileSync(path.join(root,'package-lock.json'),'changed');assert.equal(observers.installed('stagehand'),false);
 invalidateInstallProof(root);assert.equal(hasInstallProof(root,'node-observers:stagehand'),false);
});
