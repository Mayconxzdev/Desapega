import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {uploadImage,getImagePath,resolvePhotoPaths} from '../src/uploads.js';
const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4l8AAAAASUVORK5CYII=';
test('upload de PNG válido gera ID aleatório e não permite path traversal',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-upload-'));
  try {
    const image=uploadImage(dir,{name:'teste.png',mime:'image/png',base64:pixel});
    const file=getImagePath(dir,image.id);
    assert.ok(existsSync(file));
    assert.equal(resolvePhotoPaths(dir,[image.url])[0],file);
    assert.throws(()=>getImagePath(dir,'../../etc/passwd'));
    assert.throws(()=>uploadImage(dir,{mime:'image/png',base64:Buffer.from('olá').toString('base64')}));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
