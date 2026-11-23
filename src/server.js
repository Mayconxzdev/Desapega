import http from 'node:http';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appConfig } from './config.js';
import { Store } from './store.js';
import { TeachService } from './browser/teach-service.js';
import { workAll } from './worker.js';
import { platforms } from './platforms/registry.js';
import { SALES_POLICY } from './policy.js';
import { CAPABILITIES } from './automation/router.js';
import { uploadImage, getImagePath, resolvePhotoPaths } from './uploads.js';

const uiRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'ui');
const assets={
  '/': ['index.html','text/html; charset=utf-8'],
  '/lab': ['lab.html','text/html; charset=utf-8'],
  '/main.css':['main.css','text/css; charset=utf-8'],
  '/main.js':['main.js','text/javascript; charset=utf-8'],
  '/lab.js':['lab.js','text/javascript; charset=utf-8'],
};
class HttpError extends Error { constructor(message,status=400){super(message);this.status=status;} }
const json=(res,status,obj)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(obj));};
async function bodyOf(req) {
  const max=9*1024*1024;
  let size=0,buf=[];
  for await(const chunk of req) {
    size+=chunk.length;
    if(size>max) throw new HttpError('Solicitação maior que 9 MB',413);
    buf.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(buf).toString('utf8')); }
  catch { throw new HttpError('JSON inválido'); }
}
function ensureLocal(req,config) {
  const origin=req.headers.origin;
  if (origin && ![ `http://${config.host}:${config.port}`,`http://localhost:${config.port}`,`http://127.0.0.1:${config.port}`].includes(origin))
    throw new HttpError('Origem não autorizada',403);
  const host=req.headers.host;
  if(host && ![`${config.host}:${config.port}`,`localhost:${config.port}`,`127.0.0.1:${config.port}`].includes(host))
    throw new HttpError('Host não autorizado',403);
}
export function createApplication(config=appConfig()) {
  const sessionToken=randomBytes(32).toString('hex');
  const store=new Store(config.dataDir);
  const teach=new TeachService(store,config);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'");
    try {
      ensureLocal(req,config);
      const u=new URL(req.url,`http://${config.host}:${config.port}`);
      const route=u.pathname;
      if(route.startsWith('/api/')) {
        const cookies=String(req.headers.cookie || '').split(';').map(x=>x.trim());
        if(!cookies.includes(`desapega_session=${sessionToken}`)) throw new HttpError('Sessão local não autorizada',401);
      }
      if(req.method==='GET' && assets[route]) {
        if(route==='/' || route==='/lab') res.setHeader('set-cookie',`desapega_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict`);
        const [file,contentType]=assets[route];
        res.writeHead(200,{'content-type':contentType});
        fs.createReadStream(path.join(uiRoot,file)).pipe(res);
        return;
      }
      if(req.method==='GET' && route.startsWith('/api/media/')) {
        const id=route.slice('/api/media/'.length);
        const file=getImagePath(config.dataDir,id);
        const ext=path.extname(file).toLowerCase();
        res.writeHead(200,{'content-type':ext==='.png'?'image/png':ext==='.webp'?'image/webp':'image/jpeg',
          'cache-control':'private, max-age=600'});
        fs.createReadStream(file).pipe(res);
        return;
      }
      if(req.method==='GET' && route==='/api/health') return json(res,200,{ok:true,version:'0.1.0',mode:'draft-only',date:new Date().toISOString()});
      if(req.method==='GET' && route==='/api/overview') return json(res,200,{
        products:store.listProducts(),jobs:store.listJobs(),listings:store.listListings(),
        skills:store.listSkills(),audit:store.listAudit(25),teachSessions:teach.active(),
        platforms,capabilities:CAPABILITIES,policy:SALES_POLICY,livePublishingEnabled:false,
      });
      if(req.method==='GET' && route==='/api/products') return json(res,200,store.listProducts());
      if(req.method==='GET' && route==='/api/listings') return json(res,200,store.listListings());
      if(req.method==='GET' && route==='/api/jobs') return json(res,200,store.listJobs());
      if(req.method==='GET' && route==='/api/skills') return json(res,200,store.listSkills());
      if(req.method==='GET' && route==='/api/teach/active') return json(res,200,teach.active());
      if(req.method==='POST') {
        const b=await bodyOf(req);
        if(route==='/api/products') return json(res,201,store.addProduct(b));
        if(route==='/api/uploads') return json(res,201,uploadImage(config.dataDir,b));
        if(route==='/api/jobs/prepare') {
          const platformsRequested=Array.isArray(b.platforms)?b.platforms:['olx','facebook'];
          if(platformsRequested.length<1||platformsRequested.length>2||
            platformsRequested.some(p=>!['olx','facebook'].includes(p))) throw new Error('Plataformas inválidas');
          return json(res,201,[...new Set(platformsRequested)].map(p=>store.addPrepareJob(b.productId,p)));
        }
        if(route==='/api/jobs/run') return json(res,200,workAll(store));
        if(route==='/api/teach/start') return json(res,201,await teach.start(b.platform,b.operation));
        if(route==='/api/teach/stop') return json(res,200,await teach.stop(b.runId));
        const matched=route.match(/^\/api\/skills\/([0-9a-f-]{36})\/review$/);
        if(matched) return json(res,200,store.reviewSkill(matched[1]));
        if(route==='/api/lab/replay') {
          const skill=store.getSkill(b.skillId);
          if(!skill) throw new Error('Habilidade inexistente');
          const params={...b.params,photos:resolvePhotoPaths(config.dataDir,b.params?.photos)};
          return json(res,200,await teach.replayLab(skill,params));
        }
      }
      throw new HttpError('Rota não encontrada',404);
    } catch(e) {
      const status=e instanceof HttpError?e.status:400;
      console.error('[desapega]',e.message);
      if(!res.headersSent) json(res,status,{error:String(e.message)});
      else res.end();
    }
  });
  return {server,store,teach,config,listen(){return new Promise(resolve=>server.listen(config.port,config.host,()=>{config.port=server.address().port;resolve();}));},
    close(){return new Promise(resolve=>server.close(()=>{store.close();resolve();}));}};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const app=createApplication();
  await app.listen();
  console.log(`Desapega Hybrid iniciado: http://${app.config.host}:${app.config.port}`);
  console.log('Modo seguro: rascunhos locais. Nenhuma publicação externa é executada.');
  process.on('SIGINT',async()=>{await app.close();process.exit(0);});
}
