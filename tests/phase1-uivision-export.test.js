import test from 'node:test';
import assert from 'node:assert/strict';
import {exportUiVisionLabMacro} from '../src/integrations/uivision.js';
const step={kind:'fill',input:'title',selector:{css:'#lab-title'},url:'http://127.0.0.1:4177/lab',value:'PRIVATE_SECRET',template:'{{title}}'};
const skill={platform:'lab',status:'reviewed',steps:[step]};
test('UI.Vision macro uses standard commands and synthetic values, not captured data',()=>{const macro=exportUiVisionLabMacro(skill);assert.deepEqual(macro.Commands.map(c=>c.Command),['open','type','assertValue']);assert.equal(macro.Commands[1].Target,'id=lab-title');assert.ok(!JSON.stringify(macro).includes('PRIVATE_SECRET'));});
test('UI.Vision export rejects foreign URLs, critical actions, uploads and arbitrary selectors',()=>{for(const patch of [{url:'https://facebook.com'},{kind:'click'},{critical:true},{kind:'upload'},{selector:{css:'#password'}},{input:'password'},{input:'__proto__'}])assert.throws(()=>exportUiVisionLabMacro({...skill,steps:[{...step,...patch}]}),/permitido/);assert.throws(()=>exportUiVisionLabMacro({...skill,platform:'facebook'}),/laboratório/);assert.throws(()=>exportUiVisionLabMacro({...skill,status:'draft'}),/laboratório/);assert.throws(()=>exportUiVisionLabMacro({...skill,steps:[step,step]}),/duplicado/);});
