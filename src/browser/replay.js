import { isAllowedUrl } from '../platforms/registry.js';

/** Convert a demonstration descriptor to Playwright locator candidates. */
export async function resolveLocator(page, step) {
  const d=step.selector ?? {};
  const candidates=[];
  if(d.role && d.name) candidates.push(page.getByRole(d.role,{name:d.name,exact:true}));
  if(d.label) candidates.push(page.getByLabel(d.label,{exact:true}));
  if(d.css) candidates.push(page.locator(d.css));
  for (const locator of candidates) {
    if(await locator.count() === 1) return locator;
  }
  throw new Error(`Elemento não localizado com segurança: ${d.label||d.name||d.css||'desconhecido'}`);
}
function inputValue(step, params) {
  if(!step.input || !Object.hasOwn(params,step.input)) {
    throw new Error(`Mapeamento ausente para ${step.input || 'campo não identificado'}`);
  }
  if(step.input==='price') {
    const p=Number(params.price);
    if(!Number.isFinite(p)||p<=0) throw new Error('Preço inválido');
    return String(p);
  }
  return String(params[step.input]);
}
/**
 * Guarded replay. Live platforms are INSPECT-ONLY in this release.
 * The method stops at a critical action before touching the control.
 */
export async function replaySteps(page,{platform,steps,params={},onStep=()=>{}}) {
  if(!Array.isArray(steps)||!steps.length) throw new Error('Procedimento vazio');
  for (let index=0;index<steps.length;index++) {
    const step=steps[index];
    if(!isAllowedUrl(platform,page.url())) throw new Error('Navegação fora do domínio permitido');
    if(!['click','fill','select','upload'].includes(step.kind)) throw new Error('Ação desconhecida no procedimento');
    if(step.critical && platform!=='lab') {
      return {status:'needs_human_approval',stoppedAt:index,reason:'Ação sensível na plataforma real'};
    }
    const locator=await resolveLocator(page,step);
    if(step.kind==='click') await locator.click({timeout:10000});
    if(step.kind==='fill') await locator.fill(inputValue(step,params),{timeout:10000});
    if(step.kind==='select') await locator.selectOption({label:inputValue(step,params)},{timeout:10000});
    if(step.kind==='upload') {
      if(!Array.isArray(params.photos)||!params.photos.length) throw new Error('Fotos não informadas');
      if(platform!=='lab') return {status:'needs_human_approval',stoppedAt:index,reason:'Upload real precisa validação'};
      await locator.setInputFiles(params.photos,{timeout:10000});
    }
    onStep({index,kind:step.kind});
  }
  return {status:'replayed',steps:steps.length,verification:'pending'};
}
