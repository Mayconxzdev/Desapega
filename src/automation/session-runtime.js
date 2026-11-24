import path from 'node:path';

export class SessionLock {
 #held=new Set();
 acquire(id){
  if(this.#held.has(id))throw new Error('Sessão já está sendo controlada: '+id);
  this.#held.add(id);let released=false;
  return ()=>{if(!released){this.#held.delete(id);released=true;}};
 }
 busy(id){return this.#held.has(id);}
}

export async function acquireSessionPage(engine,platform,context,{owner='job',reuseExistingPage=true,releaseLock=null,releaseOnContextClose=true}={}){
 const unlock=releaseLock||engine.lock.acquire(platform);
 try{
  const pages=typeof context.pages==='function'?context.pages():[];
  const page=reuseExistingPage&&pages.length?pages[0]:await context.newPage();
  if(typeof page.bringToFront==='function')await page.bringToFront().catch(()=>{});
  const lease={platform,owner,page,acquiredAt:new Date().toISOString(),released:false,contextClosed:false};
  engine.activePageLeases.set(platform,lease);
  const onClose=()=>{
   lease.contextClosed=true;
   if(engine.openInteractiveSessions.get(platform)?.context===context)engine.openInteractiveSessions.delete(platform);
   if(releaseOnContextClose)release();
  };
  const release=()=>{
   if(lease.released)return;
   lease.released=true;
   if(typeof context.off==='function')context.off('close',onClose);
   if(engine.activePageLeases.get(platform)===lease)engine.activePageLeases.delete(platform);
   unlock();
  };
  if(typeof context.on==='function')context.on('close',onClose);
  return {page,lease,release};
 }catch(error){if(!releaseLock)unlock();throw error;}
}

export async function closeInteractiveSession(engine,platform){
 const unlock=engine.lock.acquire(platform);
 try{
  const entry=engine.openInteractiveSessions.get(platform);
  if(!entry)return false;
  // Retain ownership on close failure. Never make the profile available to another job.
  await entry.context.close();
  if(engine.openInteractiveSessions.get(platform)===entry)engine.openInteractiveSessions.delete(platform);
  engine.browserManager.releaseActive(platform);
  return true;
 }finally{unlock();}
}

export async function runOwnedSession(engine,platform,taskFn,options={},classifyFailure=()=>({recoverable:false})){
 // Acquire before any asynchronous launch/reuse; hold through task and cleanup.
 const unlock=engine.lock.acquire(platform);
 let context=options.context??null,channel=options.channel??null,owned=false,lease=null,release=unlock,page=null;
 let tracePath=null,screenshotPath=null,keepOpen=false,tracing=false;
 const privateSession=options.owner==='connectAccount'||options.privateSession===true||(platform!=='lab'&&options.allowSensitiveEvidence!==true);
 try{
  engine.ensureEvidenceDir();
  if(!context){
   const existing=engine.openInteractiveSessions.get(platform);
   if(existing){context=existing.context;channel=existing.channel;owned=true;}
   else{
    const launched=await engine.launchPersistentContext(platform,{...options,viewport:options.viewport??(engine.lowMemoryProfile?{width:1200,height:800}:undefined),onContextClosed:()=>{
     if(engine.openInteractiveSessions.get(platform)?.context===context)engine.openInteractiveSessions.delete(platform);
     options.onContextClosed?.();
    }});
    context=launched.context;channel=launched.channel;owned=true;
   }
  }
  ({page,lease,release}=await acquireSessionPage(engine,platform,context,{owner:options.owner??'session',releaseLock:unlock,releaseOnContextClose:false}));
  if(options.storageState?.cookies?.length&&typeof context.addCookies==='function')await context.addCookies(options.storageState.cookies).catch(()=>{});
  tracing=!privateSession&&Boolean(context.tracing&&typeof context.tracing.start==='function');
  if(tracing)await context.tracing.start({screenshots:true,snapshots:true,sources:false}).catch(()=>{});
  const result=await taskFn({context,page,channel,engine});
  if(options.keepOpenOnRecoverable&&result?.recoverable)keepOpen=true;
  if(!privateSession&&options.captureSuccessScreenshot)screenshotPath=await engine.captureScreenshot(page,platform+'-ok').catch(()=>null);
  if(tracing){
   if(options.saveTraceOnSuccess){tracePath=path.join(engine.evidenceDir,platform+'-ok-'+Date.now()+'.zip');await context.tracing.stop({path:tracePath}).catch(()=>{});}
   else await context.tracing.stop().catch(()=>{});
  }
  return {result,tracePath,screenshotPath,channel};
 }catch(cause){
  const error=cause instanceof Error?cause:new Error(String(cause));
  if(options.keepOpenOnRecoverable&&classifyFailure(error).recoverable)keepOpen=true;
  if(page&&!privateSession)screenshotPath=await engine.captureScreenshot(page,platform+'-error').catch(()=>null);
  if(tracing){tracePath=path.join(engine.evidenceDir,platform+'-error-'+Date.now()+'.zip');await context.tracing.stop({path:tracePath}).catch(()=>{});}
  error.evidence={tracePath,screenshotPath};throw error;
 }finally{
  try{
   if(owned&&context){
    if(lease?.contextClosed){if(engine.openInteractiveSessions.get(platform)?.context===context)engine.openInteractiveSessions.delete(platform);engine.browserManager.releaseActive(platform);}
    else if(keepOpen||options.closeOnFinish===false)engine.openInteractiveSessions.set(platform,{context,channel});
    else{
     try{await context.close();if(engine.openInteractiveSessions.get(platform)?.context===context)engine.openInteractiveSessions.delete(platform);engine.browserManager.releaseActive(platform);}
     catch{engine.openInteractiveSessions.set(platform,{context,channel});}
    }
   }
  }finally{release();}
 }
}
