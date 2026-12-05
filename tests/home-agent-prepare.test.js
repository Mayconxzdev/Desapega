import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const target=path.join(root,'scripts','home-agent-prepare.ps1');
const code=readFileSync(target,'utf8');
const powershell=(args=[])=>spawnSync('powershell.exe',[
  '-NoProfile','-ExecutionPolicy','Bypass','-File',target,...args,
],{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});

test('home agent installer never auto-overwrites worktrees and selects only green exact-SHA artifacts',()=>{
  assert.match(code,/ValidateSet\('status','sync','download','install'\)/);
  assert.match(code,/merge --ff-only/);
  assert.match(code,/headSha -eq \$sha/);
  assert.match(code,/conclusion -eq 'success'/);
  assert.match(code,/manifest\.gitCommit -cne \$sha/);
  assert.match(code,/Mode='install'/);
  assert.doesNotMatch(code,/(?:reset\s+--hard|clean\s+-fd|push\s+--force|Set-ExecutionPolicy)/i);
});

test('home agent status is non-mutating and reports checked-out branch',()=>{
  if(process.platform!=='win32') {
    // The script is Windows-specific; Linux runs the cross-platform contract above.
    assert.match(code,/\$Action -eq 'status'/);
    return;
  }
  const head=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
  const before=spawnSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).stdout;
  const r=powershell(['-Action','status','-RepoDir',root]);
  assert.equal(r.status,0,r.stderr||r.stdout);
  const output=JSON.parse(r.stdout.trim());
  assert.equal(output.headLocal,head);
  assert.equal(output.repo,'Mayconxzdev/Desapega');
  assert.ok(['desapega-nuvem','main',''].includes(output.branchAtual)); // GitHub Actions runs on detached HEAD
  assert.equal(spawnSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).stdout,before);
});

test('home agent install refuses absent package and invalid branch before any side effect',()=>{
  if(process.platform!=='win32'){
    assert.match(code,/if\(-not \$PackageDir\)/);
    return;
  }
  const missing=powershell(['-Action','install','-RepoDir',root]);
  assert.notEqual(missing.status,0);
  assert.match((missing.stderr||'')+(missing.stdout||''),/PackageDir/i);
  const invalid=powershell(['-Action','status','-RepoDir',root,'-Branch','unreviewed-code']);
  assert.notEqual(invalid.status,0);
  assert.match((invalid.stderr||'')+(invalid.stdout||''),/Somente branches aprovadas/i);
});

test('PR-only artifacts bind the owner branch SHA and independently record the virtual merge build SHA',()=>{
  const ci=readFileSync(path.join(root,'.github','workflows','ci.yml'),'utf8');
  assert.match(ci,/github\.event\.pull_request\.head\.sha/);
  assert.match(ci,/\$buildSha=\(git rev-parse HEAD\)/);
  assert.match(ci,/gitCommit=\$sourceSha/);
  assert.match(ci,/buildSha=\$buildSha/);
  assert.match(ci,/HOME_KIT_SOURCE_SHA/);
  assert.match(ci,/HOME_KIT_BUILD_SHA/);
  assert.match(code,/gh pr view \$Branch/);
  assert.match(code,/\$pr\.headRefOid -cne \$sha/);
  assert.match(code,/gh pr checks \$pr\.number/);
  assert.match(code,/\$run\.conclusion -ne 'success'/);
  assert.match(code,/\$manifest\.ci\.sha -cne \$sha/);
  assert.match(code,/\$manifest\.ci\.runId -cne \$runId/);
});
test('status supports detached HEAD in Github Actions without modifying checkout',t=>{
  if(process.platform!=='win32') return;
  const dir=mkdtempSync(path.join(os.tmpdir(),'desapega-detached-qa-'));
  const git=(args)=>spawnSync('git',['-C',dir,...args],{encoding:'utf8',timeout:8000});
  try{
    assert.equal(spawnSync('git',['init','-q',dir],{encoding:'utf8'}).status,0);
    writeFileSync(path.join(dir,'README.md'),'synthetic checkout fixture\n');
    assert.equal(git(['add','README.md']).status,0);
    assert.equal(git(['-c','user.name=Desapega QA','-c','user.email=qa@example.invalid','commit','-qm','fixture']).status,0);
    assert.equal(git(['remote','add','origin','https://github.com/Mayconxzdev/Desapega.git']).status,0);
    assert.equal(git(['switch','-q','--detach','HEAD']).status,0);
    const before=git(['rev-parse','HEAD']).stdout.trim();
    const r=powershell(['-Action','status','-RepoDir',dir]);
    assert.equal(r.status,0,r.stderr||r.stdout);
    const result=JSON.parse(r.stdout.trim());
    assert.equal(result.headLocal,before);
    assert.equal(result.branchAtual,'');
    assert.equal(git(['rev-parse','HEAD']).stdout.trim(),before);
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:150})}
});