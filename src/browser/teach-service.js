import path from 'node:path';
import fs from 'node:fs';
import { RECORDER_SCRIPT } from './recorder-script.js';
import { getPlatform, isAllowedUrl } from '../platforms/registry.js';
import { replaySteps } from './replay.js';
import { SessionLock } from '../automation/router.js';

export class TeachService {
  constructor(store,config) {
    this.store=store;
    this.config=config;
    this.sessions=new Map();
    this.lock=new SessionLock();
  }
  async browserModule() {
    try { return await import('playwright'); }
    catch { throw new Error('Playwright ainda não instalado. Execute: npm install playwright && npx playwright install chromium'); }
  }
  async launch(platform) {
    const {chromium}=await this.browserModule();
    const profile=path.join(this.config.dataDir,'profiles',platform);
    fs.mkdirSync(profile,{recursive:true,mode:0o700});
    return chromium.launchPersistentContext(profile,{headless:false,viewport:{width:1200,height:850},
      acceptDownloads:false});
  }
  async start(platform,operation='publish') {
    const info=getPlatform(platform);
    const release=this.lock.acquire(platform);
    let context;
    try {
      context=await this.launch(platform);
      const run=this.store.createTeachRun(platform,operation);
      const steps=[];
      await context.exposeBinding('__desapegaRecord',(source,msg)=>{
        if(!msg || !isAllowedUrl(platform,msg.url) || !isAllowedUrl(platform,source.frame.url())) return;
        if(!['click','fill','select','upload'].includes(msg.kind)) return;
        if(!msg.selector || steps.length>=500) return;
        steps.push({kind:msg.kind,selector:msg.selector,input:msg.input,
          critical:!!msg.critical,url:msg.url,at:msg.at});
      });
      await context.addInitScript({content:RECORDER_SCRIPT});
      const page=context.pages()[0] ?? await context.newPage();
      const url=platform==='lab'?`http://127.0.0.1:${this.config.port}/lab`:info.homepage;
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
      this.sessions.set(run.id,{context,steps,release,platform});
      return {runId:run.id,platform,operation,url};
    } catch(e) {
      if(context) await context.close().catch(()=>{});
      release();
      throw e;
    }
  }
  async stop(runId) {
    const s=this.sessions.get(runId);
    if(!s) throw new Error('Sessão de ensino não está ativa neste processo.');
    try {
      const steps=[...s.steps];
      const skill=this.store.finishTeachRun(runId,steps);
      return {skill,stepsRecorded:steps.length};
    } finally {
      this.sessions.delete(runId);
      await s.context.close().catch(()=>{});
      s.release();
    }
  }
  active() {
    return [...this.sessions.entries()].map(([runId,s])=>({runId,platform:s.platform,stepsRecorded:s.steps.length}));
  }
  async replayLab(skill,params={}) {
    if(skill.platform!=='lab' || skill.status!=='reviewed') {
      throw new Error('A reprodução desta versão só está habilitada para habilidades revisadas do laboratório.');
    }
    const release=this.lock.acquire('lab');
    let context;
    try {
      context=await this.launch('lab');
      const page=context.pages()[0] ?? await context.newPage();
      await page.goto(`http://127.0.0.1:${this.config.port}/lab`,{waitUntil:'domcontentloaded'});
      const result=await replaySteps(page,{platform:'lab',steps:skill.steps,params});
      const count=await page.locator('#published-result').count();
      const evidence=count?await page.locator('#published-result').innerText():null;
      const verified=Boolean(evidence && evidence.startsWith('ANÚNCIO SIMULADO CRIADO:'));
      return {...result,status:verified?'verified':'pending_verification',
        labEvidence:evidence,verification:verified?'confirmed':'missing'};
    } finally {
      if(context) await context.close().catch(()=>{});
      release();
    }
  }
}
