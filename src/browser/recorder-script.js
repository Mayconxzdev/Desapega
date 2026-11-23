/** Browser-injected recorder. Does NOT collect field contents, cookies or passwords. */
export const RECORDER_SCRIPT = String.raw`(() => {
  if (window.__desapegaRecorderInstalled) return;
  Object.defineProperty(window, '__desapegaRecorderInstalled', {value: true});
  const scrub = (s) => String(s || '').replace(/\s+/g,' ').trim().slice(0,80);
  const pii = /(@|\+?\d[\d ()-]{7,}|senha|password|token|c[oó]digo|otp|verification)/i;
  const attr = (s) => String(s || '').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60);
  const cssSelector = (el) => {
    if (el.id && /^[a-zA-Z][\w-]{0,50}$/.test(el.id)) return '#' + CSS.escape(el.id);
    const tid = el.getAttribute('data-testid');
    if (tid && /^[\w-]{1,60}$/.test(tid)) return '[data-testid="' + tid + '"]';
    const name = el.getAttribute('name');
    if (name && /^[\w-]{1,60}$/.test(name)) return el.tagName.toLowerCase() + '[name="' + name + '"]';
    let node = el, parts=[];
    while (node && node.nodeType===1 && parts.length<5 && node !== document.body) {
      const tag=node.tagName.toLowerCase();
      const siblings=[...(node.parentElement?.children || [])].filter(e=>e.tagName===node.tagName);
      const pos = siblings.indexOf(node) + 1;
      parts.unshift(tag + (siblings.length>1?':nth-of-type('+pos+')':''));
      node=node.parentElement;
    }
    return parts.join(' > ');
  };
  const descriptor = (el) => {
    const tag=el.tagName.toLowerCase();
    const label=scrub(el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '');
    const visible=scrub(el.getAttribute('aria-label') || el.textContent || '');
    const role=el.getAttribute('role') || ({button:'button',a:'link',select:'combobox',textarea:'textbox',input:'textbox'}[tag] || '');
    return {css:cssSelector(el),role:role || undefined,
      name:!pii.test(visible) ? visible : '',
      label:!pii.test(label) ? label : '',tag};
  };
  const paramName=(desc) => {
    const txt=(desc.label+' '+desc.name+' '+desc.css).toLowerCase();
    if(/t[ií]tulo|title|nome do produto/.test(txt)) return 'title';
    if(/pre[cç]o|price|valor/.test(txt)) return 'price';
    if(/descri[cç][aã]o|description/.test(txt)) return 'description';
    if(/localiza[cç][aã]o|bairro|location/.test(txt)) return 'location';
    if(/estado|condi[cç][aã]o|condition/.test(txt)) return 'condition';
    if(/foto|image|arquivo|file/.test(txt)) return 'photos';
    return null;
  };
  const notify=(kind, el) => {
    if (!el || !el.tagName || !window.__desapegaRecord) return;
    const type=(el.getAttribute('type') || '').toLowerCase();
    if (['password','hidden','email','tel','search'].includes(type)) return;
    const d=descriptor(el);
    if (pii.test(d.label+' '+d.name)) return;
    const p=paramName(d);
    const critical = /publicar|anunciar|enviar|confirmar|finalizar|comprar|pagar|delete|excluir|remover|submit|publish|post|save/i.test(d.name+' '+d.label);
    const msg={ kind, selector:d, input:p, critical,
      url:location.href, at:new Date().toISOString() };
    try { window.__desapegaRecord(msg); } catch (_) {}
  };
  document.addEventListener('click', (event) => {
    const el=event.target?.closest?.('button,a,[role="button"],input[type="submit"],input[type="button"]');
    if(el) notify('click',el);
  }, true);
  document.addEventListener('change',(event)=>{
    const el=event.target;
    if(!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if(el.tagName==='INPUT' && el.type==='file') notify('upload',el);
    else notify(el.tagName==='SELECT'?'select':'fill',el);
  },true);
})();`;
