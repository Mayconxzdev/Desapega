import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildSupportReport, createSupportReport } from '../src/support-report.js';

function fixture() {
  return buildSupportReport({
    reportId: '2dbe8aa9-4487-4286-823f-a6eb6c7eaf9d',
    generatedAt: '2026-12-05T00:00:00.000Z',
    diagnostics: {
      system: { platform:'win32', arch:'x64', nodeVersion:'v22', memory:{ totalGb:32, freeGb:12 }, disk:{ freeGb:100, path:'C:\Users\private' } },
      checks:[{id:'database',name:'SQLite',status:'pronto',detail:'C:\Users\private\data'}],
      selfTest:{permissionsOk:true,sqliteOk:true,queueRecoveryOk:true,dpapiRoundtripOk:true,schemaVersion:9,error:'bearer secret'},
      network:{classification:'online',online:true,failedDomains:[],dnsServers:['192.168.1.1']},
      browsers:{chrome:{path:'C:\Users\private\chrome.exe'},brave:{path:'C:\Users\private\brave.exe'}},
      webview2:{available:true},
      browserLaunch:{skipped:true},
    },
    accounts:[{platform:'olx',status:'connected',hasSession:true,accountLabel:'private@example.com',phone:'5511999999999'}],
    whatsapp:{status:'error',disconnectReason:'badSession',phone:'5511999999999',lastError:'badSession Authorization: very-secret'},
    telegram:{enabled:true,running:true,allowedChatIds:['123456'],botToken:'123456:secret'},
    ai:{freeCloud:{provider:'cloudflare',health:{state:'eligible'},dailyRequests:4,dailyLimit:45,connectedProviders:['cloudflare'],pendingProviders:['groq'],apiKey:'secret'},commercialGateway:{provider:'free-cloud',degradation:'L3',freeCloud:{provider:'openrouter',health:{state:'eligible'},dailyRequests:3,dailyLimit:45,connectedProviders:['openrouter'],apiKey:'secret'}}},
    extension:{connectedClients:1,activeClients:1,pendingCommands:2,clientId:'private-client',marketplaceTabs:[{url:'https://private.example/'}],
      nativeMessagingRegistrations:[{browser:'Brave',status:'registered_stale',supported:true,registered:true,manifestExists:false,manifestValid:false,managed:true,manifestPath:'private-path'}]},
    worker:{paused:false,running:true,jobs:[{id:'secret-job'}]},
    supervisor:{recoveryRequired:false},
    jobCounts:{queued:1,running:0},
    recentJobs:[{platform:'olx',kind:'publish-listing',status:'needs_attention',error:'badSession account=private@example.com'}],
    recentAudit:[{action:'whatsapp.disconnected',status:'error',createdAt:'2026-12-05T00:00:00.000Z',details:{platform:'whatsapp',code:'badSession',phone:'5511999999999'}}],
    livePublishingEnabled:false,
    setup:{completed:true,rulesConfirmed:true,phone:'5511999999999'},
  });
}

test('support report keeps diagnostic codes and session health while excluding private values', () => {
  const report = fixture();
  const serialized = JSON.stringify(report);
  assert.equal(report.channels.whatsapp.sessionProblem, true);
  assert.deepEqual(report.errorCodes, ['whatsapp_session_invalid']);
  assert.equal(report.accounts[0].sessionSaved, true);
  assert.equal(report.runtime.network.online, true);
  assert.equal(report.companion.activeClients, 1);
  assert.equal(report.intelligence.freeCloudProvider,'cloudflare');
  assert.deepEqual(report.intelligence.pendingFreeCloudProviders,['groq']);
  assert.equal(report.recentFailures[0].errorCode,'whatsapp_session_invalid');
  assert.equal(report.recentEvents[0].errorCode,'whatsapp_session_invalid');
  assert.deepEqual(report.companion.registrations,[{browser:'Brave',status:'registered_stale',supported:true,registered:true,manifestExists:false,manifestValid:false,managed:true}]);
  assert.doesNotMatch(serialized, /private@example|5511999999999|123456|very-secret|private-client|private-path|marketplace\/|C:\\Users\\private|apiKey/i);
});

if (process.platform === 'win32') {
  test('authenticated local route creates and serves the verified support ZIP', async t => {
    const { createApplication } = await import('../src/server.js');
    const { appConfig } = await import('../src/config.js');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-support-route-'));
    const app = createApplication(appConfig({port:0,dataDir,disableBackgroundWorker:true,disableAutoRestore:true}));
    t.after(async () => {
      await app.close();
      fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3});
    });
    await app.listen();
    const base = 'http://127.0.0.1:' + app.server.address().port;
    assert.equal((await fetch(base + '/api/diagnostics/support-report')).status,401);
    const session = await fetch(base + '/');
    const cookie = session.headers.get('set-cookie').split(';')[0];
    const response = await fetch(base + '/api/diagnostics/support-report',{
      method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({skipNetwork:true}),
    });
    assert.equal(response.status,201);
    const result = await response.json();
    assert.equal(result.includesCredentials,false);
    assert.equal(result.includesConversations,false);
    const download = await fetch(base + result.downloadUrl,{headers:{cookie}});
    assert.equal(download.status,200);
    assert.equal(download.headers.get('content-type'),'application/zip');
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0,4).toString('hex'),'504b0304');
  });

  test('support package is a downloadable ZIP with only the safe report and readme', t => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-support-test-'));
    t.after(() => fs.rmSync(dataDir,{recursive:true,force:true}));
    const reportId = '2dbe8aa9-4487-4286-823f-a6eb6c7eaf9d';
    const result = createSupportReport({
      dataDir,
      report:fixture(),
      id:()=>reportId,
      now:()=>new Date('2026-12-05T00:00:00.000Z'),
    });
    assert.equal(result.reportId,reportId);
    assert.equal(result.includesCredentials,false);
    assert.equal(result.includesConversations,false);
    assert.equal(fs.readFileSync(path.join(dataDir,'support-reports',result.fileName)).subarray(0,4).toString('hex'),'504b0304');
    const entries=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[System.IO.Compression.ZipFile]::OpenRead($env:DESAPEGA_REPORT_PATH); try {$zip.Entries | ForEach-Object FullName} finally {$zip.Dispose()}'],
    {encoding:'utf8',windowsHide:true,env:{...process.env,DESAPEGA_REPORT_PATH:path.join(dataDir,'support-reports',result.fileName)}});
    assert.deepEqual(entries.trim().split(/\r?\n/).sort(),['LEIA-ME.txt','relatorio.json']);
  });
}
