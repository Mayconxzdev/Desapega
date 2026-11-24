// Independent Chromium accessibility protocol executor. Read-only: never issues a click.
const normalize = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sensitive = /\b(senha|password|token|cpf|cartao|card|pix|payment|pagamento|email|telefone|phone)\b/i;
const aliases = Object.freeze({title:['titulo','title','nome do produto','nome do aparelho'],price:['preco','price','valor do anuncio'],description:['descricao','description','detalhes do produto'],condition:['condicao','condition','estado do aparelho'],photos:['fotos','photos','imagens','adicionar fotos'],location:['localizacao','location','cidade','bairro']});
const roles = Object.freeze({fill:['textbox','spinbutton','searchbox'],select:['combobox','listbox'],upload:['button']});

export function chooseAccessibilityNode(nodes, step) {
  if (!Array.isArray(nodes) || step?.critical || !roles[step?.kind]) return null;
  const hints = [step.selector?.label,step.selector?.name,step.selector?.placeholder,...(aliases[step.input] || [])].map(normalize).filter(s=>s && !sensitive.test(s));
  if (!hints.length) return null;
  const candidates = nodes.filter(node=>!node.ignored && Number.isInteger(node.backendDOMNodeId) && roles[step.kind].includes(String(node.role?.value||'').toLowerCase()) && hints.includes(normalize(node.name?.value)) && !(node.properties || []).some(p=>['disabled','readonly'].includes(p.name) && p.value?.value===true));
  const distinct = [...new Map(candidates.map(n=>[n.backendDOMNodeId,n])).values()];
  return distinct.length===1 ? distinct[0] : null;
}

const inspectField = function(kind) {
  const el=this;
  if (!el || el.nodeType!==1 || el.ownerDocument.defaultView!==el.ownerDocument.defaultView.top || el.disabled || el.readOnly || el.closest('[hidden],[aria-hidden="true"], [inert]')) return null;
  const tag=el.tagName.toLowerCase(), type=String(el.type||'').toLowerCase();
  if (kind==='fill' && !(tag==='textarea' || tag==='input' && ['text','number','search',''].includes(type) || el.isContentEditable)) return null;
  if (kind==='select' && tag!=='select') return null;
  if (kind==='upload' && !(tag==='input' && type==='file')) return null;
  const hint=[el.name,el.id,el.getAttribute('aria-label'),el.getAttribute('autocomplete'),el.getAttribute('placeholder'),...(Array.from(el.labels||[]).map(l=>l.textContent))].join(' ');
  if (/senha|password|token|cpf|cart[aã]o|credit.card|pix|payment|pagamento|email|telefone|phone/i.test(hint)) return null;
  const doc=el.ownerDocument;
  const selectors=[];
  if (el.id) selectors.push('#'+CSS.escape(el.id));
  if (el.getAttribute('data-testid')) selectors.push('[data-testid='+JSON.stringify(el.getAttribute('data-testid'))+']');
  if (el.name) selectors.push(tag+'[name='+JSON.stringify(el.name)+']');
  for (const selector of selectors) {
    try {if(doc.querySelectorAll(selector).length===1 && doc.querySelector(selector)===el)return selector;} catch {}
  }
  return null;
};

export async function locateWithCdp(page, step) {
  if (step?.critical || !roles[step?.kind] || typeof page?.context!=='function') return null;
  let session, objectId;
  try {
    session=await page.context().newCDPSession(page);
    const tree=await session.send('Accessibility.getFullAXTree');
    const node=chooseAccessibilityNode(tree.nodes,step);
    if (!node) return null;
    const resolved=await session.send('DOM.resolveNode',{backendNodeId:node.backendDOMNodeId});
    objectId=resolved.object?.objectId;
    if (!objectId) return null;
    const result=await session.send('Runtime.callFunctionOn',{objectId,functionDeclaration:inspectField.toString(),arguments:[{value:step.kind}],returnByValue:true});
    const css=result.result?.value;
    if (typeof css!=='string' || !css) return null;
    const locator=page.locator(css);
    return await locator.count()===1 ? {locator,descriptor:{css},source:'chromium_cdp_accessibility'} : null;
  } catch { return null; }
  finally {
    if (session && objectId) await session.send('Runtime.releaseObject',{objectId}).catch(()=>{});
    if (session) await session.detach().catch(()=>{});
  }
}
