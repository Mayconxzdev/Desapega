(() => {
  if (window.top !== window) return;

  const api = globalThis.browser || globalThis.chrome;
  const REQUEST_EVENT = 'desapega-companion-request-v1';
  const RESPONSE_EVENT = 'desapega-companion-response-v1';

  const RESTRICTION_PATTERNS = [
    /captcha/i,
    /recaptcha/i,
    /hcaptcha/i,
    /turnstile/i,
    /verifique que voc[eê] [eé] humano/i,
    /verify you are human/i,
    /autentica[cç][aã]o em duas etapas/i,
    /two-factor/i,
    /checkpoint/i,
    /attention required!?\s*\|\s*cloudflare/i,
    /sorry,\s*you have been blocked/i,
  ];

  function detectPlatform(urlStr) {
    try {
      const u = new URL(urlStr);
      if (u.hostname === 'www.olx.com.br' || u.hostname === 'chat.olx.com.br') return 'olx';
      if (u.hostname === 'www.facebook.com' && u.pathname.startsWith('/marketplace')) return 'facebook';
      if (['127.0.0.1', 'localhost'].includes(u.hostname)) return 'lab';
      return null;
    } catch {
      return null;
    }
  }

  function detectExternalRestriction() {
    const title = String(document.title || '');
    const sample = String(document.body?.innerText || '').slice(0, 4000);
    const combined = `${title}\n${sample}`;
    for (const rx of RESTRICTION_PATTERNS) {
      if (rx.test(combined)) {
        return { restricted: true, matchedPattern: rx.source };
      }
    }
    return { restricted: false, matchedPattern: null };
  }

  function collectSemanticFields() {
    const fields = [];
    const roots = [document];
    let inspected = 0;
    let complete = true;

    while (roots.length) {
      const root = roots.shift();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
      let el;
      while ((el = walker.nextNode())) {
        if (++inspected > 10000 || fields.length >= 250 || roots.length >= 60) {
          complete = false;
          break;
        }
        if (el.shadowRoot) roots.push(el.shadowRoot);
        if (!el.matches('input,textarea,select,[contenteditable="true"],[role="combobox"],[role="menuitem"]')) continue;
        const type = String(el.getAttribute('type') || '').toLowerCase();
        if (type === 'password' || type === 'hidden') continue;

        const id = el.id || null;
        let labelText = '';
        if (id) {
          const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
          if (lbl) labelText = String(lbl.textContent || '').trim().slice(0, 120);
        }
        if (!labelText) {
          labelText = String(el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 120);
        }

        fields.push({
          tag: el.tagName.toLowerCase(),
          type: type || null,
          role: el.getAttribute('role') || null,
          id,
          name: el.getAttribute('name') || null,
          label: labelText || null,
          css: id ? `#${CSS.escape(id)}` : null,
          disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        });
      }
      if (!complete) break;
    }

    return { complete, count: fields.length, fields };
  }

  function findFieldByHint(hint) {
    if (!hint) return null;
    const token = String(hint).toLowerCase().trim();
    const candidates = [...document.querySelectorAll('input,textarea,select,[contenteditable="true"]')];
    for (const el of candidates) {
      const type = String(el.getAttribute('type') || '').toLowerCase();
      if (type === 'password' || type === 'hidden' || type === 'file') continue;
      const lbl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : '';
      const parentLbl = el.closest('label')?.textContent || '';
      const haystack = [
        lbl,
        parentLbl,
        el.getAttribute('aria-label'),
        el.getAttribute('placeholder'),
        el.getAttribute('name'),
        el.id,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (haystack.includes(token)) return el;
    }
    return null;
  }

  function tryExpandDetailsAccordion() {
    const btn = [...document.querySelectorAll('div[role="button"],button')].find((el) =>
      /mais\s+detalhes/i.test(String(el.innerText || el.textContent || '')),
    );
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  }

  function writeElementWithReadback(el, rawValue) {
    const type = String(el.getAttribute('type') || '').toLowerCase();
    if (type === 'password') return { ok: false, reason: 'sensitive_field_blocked' };
    const value = String(rawValue ?? '');
    el.focus();
    if (el.getAttribute('contenteditable') === 'true') {
      el.textContent = value;
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const readback = el.getAttribute('contenteditable') === 'true' ? el.textContent : el.value;
    return { ok: readback === value, verified: readback === value, readback };
  }

  function executeSafeCommand(command) {
    if (!command || typeof command !== 'object') {
      return { ok: false, reason: 'invalid_command' };
    }
    const restriction = detectExternalRestriction();
    if (restriction.restricted) {
      return { ok: false, reason: 'external_restriction', detail: restriction.matchedPattern };
    }
    if (command.kind === 'observe_fields') {
      return { ok: true, observation: collectSemanticFields() };
    }
    if (command.kind === 'fill_field' && command.css && typeof command.value === 'string') {
      const el = document.querySelector(command.css);
      if (!el) return { ok: false, reason: 'element_not_found' };
      return writeElementWithReadback(el, command.value);
    }
    if (command.kind === 'fill_publish_form' && command.fields && typeof command.fields === 'object') {
      const mapping = [
        { key: 'title', hints: ['título', 'titulo', 'title'] },
        { key: 'price', hints: ['preço', 'preco', 'price', 'valor'] },
        { key: 'description', hints: ['descrição', 'descricao', 'description'] },
      ];
      const results = {};
      let filledCount = 0;
      for (const item of mapping) {
        const val =
          command.fields[item.key] ??
          (item.key === 'price' && Number.isFinite(Number(command.fields.priceCents))
            ? String(Math.round(Number(command.fields.priceCents) / 100))
            : null);
        if (val === null || val === undefined || val === '') continue;
        let el = null;
        for (const hint of item.hints) {
          el = findFieldByHint(hint);
          if (el) break;
        }
        if (!el && item.key === 'description') {
          tryExpandDetailsAccordion();
          for (const hint of item.hints) {
            el = findFieldByHint(hint);
            if (el) break;
          }
        }
        if (!el) {
          results[item.key] = { ok: false, reason: 'field_not_found' };
          continue;
        }
        const written = writeElementWithReadback(el, val);
        results[item.key] = { ok: written.ok, verified: written.verified };
        if (written.verified) filledCount += 1;
      }
      return {
        ok: filledCount > 0,
        verified: filledCount > 0,
        filledCount,
        results,
      };
    }
    if (command.kind === 'read_inbox') {
      const rows = [...document.querySelectorAll('[data-thread-id],[data-conversation-id],[role="listitem"],[data-testid*="thread"],[data-testid*="conversation"]')].slice(0, 30);
      const threads = rows
        .map((row, idx) => {
          const text = String(row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
          if (!text) return null;
          return {
            conversationExternalId:
              row.getAttribute('data-thread-id') ||
              row.getAttribute('data-conversation-id') ||
              row.getAttribute('id') ||
              `dom-thread-${idx + 1}`,
            preview: text,
            href: row.querySelector('a[href]')?.getAttribute('href') || null,
          };
        })
        .filter(Boolean);
      // Previews cannot establish buyer-message identity, direction or listing binding.
      return { ok: true, verified: false, identityVerified: false, count: threads.length, threads };
    }
    if (command.kind === 'send_message') {
      const text = String(command.text || '').trim();
      if (!text || /https?:\/\/|\b(?:cpf|imei|senha)\b/i.test(text)) {
        return { ok: false, reason: 'invalid_or_blocked_message_text' };
      }
      const box =
        findFieldByHint('mensagem') ||
        findFieldByHint('message') ||
        document.querySelector('textarea,[contenteditable="true"],input[type="text"]');
      if (!box) return { ok: false, reason: 'message_input_not_found' };
      const written = writeElementWithReadback(box, text);
      if (!written.verified) return { ok: false, reason: 'message_readback_failed' };
      let submitted = false;
      if (command.commitApproved === true) {
        const sendBtn = [...document.querySelectorAll('button,[role="button"],input[type="submit"]')].find((b) =>
          /enviar|send|responder/i.test(String(b.textContent || b.getAttribute('aria-label') || b.value || '')),
        );
        if (sendBtn) {
          sendBtn.click();
          submitted = true;
        }
      }
      return { ok: true, verified: written.verified, submitted };
    }
    if (command.kind === 'verify_listing') {
      return {
        ok: true,
        verified: true,
        url: location.href,
        title: String(document.title || '').slice(0, 200),
        h1: String(document.querySelector('h1')?.textContent || '').trim().slice(0, 200) || null,
      };
    }
    return { ok: false, reason: 'unsupported_or_gated_command' };
  }

  const platform = detectPlatform(location.href);
  if (!platform) return;

  // Report page readiness or external restriction to the background service worker.
  const restriction = detectExternalRestriction();
  if (api?.runtime?.sendMessage) {
    api.runtime.sendMessage({
      type: 'desapega_page_event',
      payload: {
        platform,
        eventType: restriction.restricted ? 'ExternalRestrictionDetected' : 'MarketplacePageObserved',
        url: location.origin + location.pathname,
        restricted: restriction.restricted,
        matchedPattern: restriction.matchedPattern,
        fieldCount: restriction.restricted ? 0 : collectSemanticFields().count,
      },
    }).catch?.(() => {});
  }

  // A page can forge DOM events. Allow side effects only in the local fixture.
  document.addEventListener(REQUEST_EVENT, (event) => {
    let req;
    try {
      req = JSON.parse(String(event.detail || '{}'));
    } catch {
      return;
    }
    if (!req?.nonce) return;
    if(platform!=='lab'&&req.command?.kind!=='observe_fields')return;
    const result = executeSafeCommand(req.command || { kind: 'observe_fields' });
    document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
      detail: JSON.stringify({ nonce: req.nonce, platform, ...result }),
    }));
  });

  // A DOM mutation is only a wake-up hint. Never transmit message text or identity.
  const inboxRoot=()=>location.protocol==='https:'&&location.hostname==='chat.olx.com.br'&&location.pathname==='/'?'https://chat.olx.com.br/':
    location.protocol==='https:'&&location.hostname==='www.facebook.com'&&/^\/marketplace\/inbox\/?$/.test(location.pathname)?'https://www.facebook.com/marketplace/inbox':null;
  if(api?.runtime?.sendMessage&&typeof MutationObserver==='function'&&inboxRoot()){
    let timer=null,lastSent=0;
    const selector='[data-thread-id],[data-conversation-id],[data-message-id],[data-testid*="thread"],[data-testid*="conversation"],[data-testid*="message"]';
    const matches=node=>node?.nodeType===1&&(node.matches?.(selector)||node.closest?.(selector)||node.querySelector?.(selector));
    const observer=new MutationObserver(records=>{
      if(!inboxRoot()||!records.some(r=>matches(r.target?.nodeType===3?r.target.parentElement:r.target)||Array.from(r.addedNodes||[]).some(matches)))return;
      if(timer!==null)return;
      timer=setTimeout(()=>{
        timer=null;
        const url=inboxRoot();
        if(!url||Date.now()-lastSent<10000||detectExternalRestriction().restricted)return;
        lastSent=Date.now();
        Promise.resolve(api.runtime.sendMessage({type:'desapega_page_event',payload:{eventType:'InboxChangedHint',platform,url,restricted:false}})).catch(()=>{});
      },500);
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true});
    window.addEventListener('pagehide',()=>{observer.disconnect();if(timer!==null)clearTimeout(timer);},{once:true});
  }

  if (api?.runtime?.onMessage) {
    api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === 'desapega_execute_command') {
        sendResponse(executeSafeCommand(message.command));
        return false;
      }
      return false;
    });
  }
})();
