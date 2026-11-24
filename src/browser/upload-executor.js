const chooserName = /^(?:(?:adicionar|selecionar|escolher|carregar|anexar) (?:fotos?|imagens?|arquivos?)|(?:add|choose|select|upload) (?:photos?|images?|files?))$/iu;

export function safeChooserDescriptor(descriptor) {
  if (!descriptor || typeof descriptor!=='object') return null;
  const name=String(descriptor.name||descriptor.label||'').trim();
  if(!chooserName.test(name) || descriptor.role!=='button')return null;
  return {role:'button',name};
}

export function combineChooserSteps(steps) {
  const out=[];
  for(const step of steps){
    const previous=out.at(-1);
    const chooser=step.kind==='upload' && previous?.kind==='click' && !previous.critical && previous.url===step.url ? safeChooserDescriptor(previous.selector) : null;
    if(chooser){out.pop();out.push({...step,chooserSelector:chooser});}else out.push(step);
  }
  return out;
}

export async function findChooserTrigger(page, descriptor) {
  const target=safeChooserDescriptor(descriptor);
  if(!target || typeof page?.getByRole!=='function')return null;
  const locator=page.getByRole('button',{name:target.name,exact:true});
  if(await locator.count()!==1 || typeof locator.evaluate!=='function')return null;
  const valid=await locator.evaluate((el,expected)=>{
    const name=(el.getAttribute('aria-label')||el.innerText||el.value||'').trim();
    return name===expected && (el.tagName==='BUTTON'||el.getAttribute('role')==='button'||el.tagName==='INPUT'&&el.type==='button') && el.type!=='submit' && !el.disabled && el.getAttribute('aria-disabled')!=='true';
  },target.name);
  return valid===true?locator:null;
}

async function verifyFiles(element, photos) {
  if(typeof element?.evaluate!=='function')throw new Error('Upload sem confirmação independente.');
  const expected=photos.map(file=>String(file).split(/[\\/]/).pop()).sort();
  const actual=await element.evaluate(el=>Array.from(el.files||[],file=>file.name).sort());
  if(!Array.isArray(actual)||actual.length!==expected.length||actual.some((name,i)=>name!==expected[i]))throw new Error('Resultado do upload incerto; não repetir automaticamente.');
}

// The browser's filechooser protocol avoids generic desktop mouse/keyboard automation.
// Only an exact reviewed photo-picker button is allowed; no arbitrary clicks or file paths.
export async function uploadWithChooser(page, descriptor, photos,{dryRun=false,nativeFallback=null}={}) {
  if(!Array.isArray(photos)||!photos.length||photos.length>20)throw new Error('Fotos inválidas.');
  const trigger=await findChooserTrigger(page,descriptor);
  if(!trigger)throw new Error('Seletor do diálogo de fotos não confirmado.');
  if(dryRun)return {status:'dry_run_ok',executor:'browser-filechooser'};
  if(typeof page.waitForEvent!=='function')throw new Error('Diálogo de arquivos indisponível.');
  const [event,click]=await Promise.allSettled([page.waitForEvent('filechooser',{timeout:10000}),trigger.click({timeout:10000})]);
  if(click.status==='rejected')throw click.reason;
  if(event.status==='rejected'){
    if(event.reason?.name!=='TimeoutError'||typeof nativeFallback!=='function')throw event.reason;
    const native=await nativeFallback();
    if(!native)throw event.reason;
    const allowed=['windows-uia','win32-exact-controls','flaui','flaui-win32-exact-controls'];
    if(native!==true&&!allowed.includes(native.executor))throw new Error('Executor nativo não confirmado.');
    const input=page.locator('input[type="file"]');
    if(await input.count()!==1)throw new Error('Resultado do upload incerto; não repetir automaticamente.');
    await verifyFiles(input,photos);
    return {status:'verified',executor:native===true?'windows-native-file-dialog':native.executor,count:photos.length};
  }
  const chooser=event.value;
  if(photos.length>1 && !chooser.isMultiple())throw new Error('Diálogo não aceita múltiplas fotos.');
  await chooser.setFiles(photos,{timeout:10000});
  await verifyFiles(chooser.element(),photos);
  return {status:'verified',executor:'browser-filechooser',count:photos.length};
}
