import React, { useState } from 'react';
import { ExternalLink, Search, Smartphone } from 'lucide-react';
import { api, formatBRL } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { MARKETPLACES, marketplaceLink, verifiedListing } from '../sales-state.js';

const DISCOVERY_MESSAGES = {
  login_required: 'Conecte e verifique a conta em Configurações.',
  authorization_required: 'A conta ainda precisa de autorização para consultar anúncios.',
  unauthorized: 'A conta ainda precisa de autorização para consultar anúncios.',
  blocked: 'A plataforma bloqueou a consulta. Confira o acesso antes de tentar novamente.',
  blocked_external: 'A plataforma bloqueou a consulta. Confira o acesso antes de tentar novamente.',
  session_expired: 'A sessão expirou. Verifique a conta em Configurações.',
  failed: 'A consulta não terminou. Tente novamente quando a conta estiver disponível.',
};

function listingBadge(listing, queue) {
  if (listing.status === 'sold') return { status: 'sold', label: 'Encerrado na plataforma' };
  if (listing.confirmedSold) return { status: 'warning', label: 'Baixa aguardando confirmação' };
  if (verifiedListing(listing)) return { status: 'published', label: 'Ativo verificado' };
  if (listing.status === 'paused') return { status: 'paused', label: 'Pausado' };
  if (['blocked', 'failed', 'error', 'assisted_required', 'rejected'].includes(listing.status)) {
    return { status: 'warning', label: 'Precisa de atenção' };
  }
  if (['published', 'active', 'awaiting_verification', 'under_review', 'pending_review'].includes(listing.status)) {
    return { status: 'awaiting_verification', label: 'Aguardando confirmação' };
  }
  if (queue === 'running' || queue === 'queued') return { status: queue, label: 'Publicação na fila' };
  return { status: 'draft', label: 'Rascunho local' };
}

function formatDiscovery(result) {
  const count = Number.isSafeInteger(result.imported) && result.imported > 0 ? result.imported : 0;
  if (DISCOVERY_MESSAGES[result.status]) return DISCOVERY_MESSAGES[result.status];
  if (DISCOVERY_MESSAGES[result.reason]) return DISCOVERY_MESSAGES[result.reason];
  if (count > 0) return count === 1 ? '1 novo anúncio localizado.' : count + ' novos anúncios localizados.';
  if (['ok', 'done', 'verified', 'imported', 'no_listings'].includes(result.status)) return 'Nenhum novo anúncio ativo encontrado.';
  return 'A consulta terminou sem importar anúncios.';
}

function groupListings(products, listings) {
  const byProduct = new Map(products.map(product => [product.id, { product, listings: [] }]));
  for (const listing of listings) {
    const productId = listing.productId;
    if (!byProduct.has(productId)) {
      byProduct.set(productId, { product: { id: productId, title: listing.data?.title }, listings: [] });
    }
    byProduct.get(productId).listings.push(listing);
  }
  return [...byProduct.values()];
}

function AssistedPackage({ listing, onClose }) {
  const [copied, setCopied] = useState('');
  const listingData = listing.data || {};
  const market = MARKETPLACES.find(item => item.id === listing.platform);
  const price = Number.isSafeInteger(listingData.priceCents)
    ? (listingData.priceCents / 100).toFixed(2).replace('.', ',') : '';
  const fields = [['Título', listingData.title], ['Preço (R$)', price], ['Descrição', listingData.description]];
  return <section className="card stack" aria-label="Pacote de publicação assistida">
    <div className="section-heading">
      <h2 className="card-title">Publicação assistida · {market.name}</h2>
      <button type="button" className="btn btn-sm" onClick={onClose}>Fechar pacote</button>
    </div>
    <p className="muted">Copie os dados para concluir no site da plataforma. Para o Desapega acompanhar o anúncio, busque os anúncios ativos depois.</p>
    {fields.map(([label, value]) => <div className="stack" key={label}>
      <label>
        {label}
        <textarea className="input" readOnly value={value ?? ''} rows={label === 'Descrição' ? 4 : 1} />
      </label>
      <button type="button" className="btn btn-sm" onClick={async () => {
        try {
          await navigator.clipboard.writeText(value ?? '');
          setCopied(label + ' copiado.');
        } catch {
          setCopied('Selecione o texto e copie manualmente.');
        }
      }}>Copiar {label.toLowerCase()}</button>
    </div>)}
    {copied && <span role="status">{copied}</span>}
    <div className="row">
      {(listingData.photos || []).filter(url => typeof url === 'string' && /^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(url))
        .map((url, index) => <a key={url} href={url} download className="btn btn-sm">Salvar foto {index + 1}</a>)}
    </div>
    <label>URL oficial da plataforma<textarea readOnly className="input" rows={1}
      value={market.id === 'olx' ? 'https://www.olx.com.br/anunciar' : 'https://www.facebook.com/marketplace/create/item'} />
    </label>
  </section>;
}

export function ListingsView({ listings = [], products = [], jobs = [], onRefresh }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [discovery, setDiscovery] = useState(null);
  const [assisted, setAssisted] = useState(null);
  const [editing, setEditing] = useState(null);
  const groups = groupListings(products, listings);

  async function perform(label, task) {
    if (busy) return;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await task();
      await onRefresh();
    } catch (err) {
      setError(err.message || 'Não foi possível concluir esta ação.');
    } finally {
      setBusy('');
    }
  }

  function discover() {
    setDiscovery(null);
    return perform('discover', async () => {
      const result = await api.discoverListings();
      if (!Array.isArray(result?.platforms)) throw Error('A consulta não retornou os resultados das plataformas.');
      setDiscovery(result.platforms);
    });
  }

  function openEditor(listing, product) {
    const original = {
      title: listing.data?.title || product.title || '',
      description: listing.data?.description || product.description || '',
      priceCents: listing.data?.priceCents ?? product.priceCents ?? 0,
    };
    setEditing({
      id: listing.id, original, title: original.title, description: original.description,
      price: (original.priceCents / 100).toFixed(2).replace('.', ','),
    });
  }

  function saveEdit(event) {
    event.preventDefault();
    return perform(editing.id, async () => {
      const cents = Math.round(Number(editing.price.replace(',', '.')) * 100);
      if (!Number.isSafeInteger(cents) || cents <= 0) throw Error('Informe um preço válido.');
      const draft = { title: editing.title, description: editing.description, priceCents: cents };
      const patch = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== editing.original[key]));
      if (!Object.keys(patch).length) throw Error('Nenhuma alteração informada.');
      const result = await api.editListing(editing.id, patch);
      setNotice(result.job ? 'Alteração solicitada. Aguardando confirmação externa.' : 'Rascunho atualizado.');
      setEditing(null);
    });
  }

  function confirmSold(listing) {
    if (!window.confirm('A venda foi concluída? O Desapega vai solicitar a baixa dos anúncios vinculados.')) return;
    return perform(listing.id, async () => {
      const result = await api.markListingSold(listing.id);
      if (result?.blocked) throw Error('A venda ainda não foi registrada. Aguarde a operação pendente e tente novamente.');
      setNotice('Venda registrada. A baixa vai aparecer após confirmação de cada plataforma.');
    });
  }

  return (
    <div className="stack listings-view">
      <section className="card home-state" aria-labelledby="listings-title">
        <div>
          <h2 id="listings-title">Seus celulares à venda</h2>
          <p className="muted">Para cadastrar um celular, envie as fotos e o preço pelo WhatsApp ou Telegram.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={discover} disabled={Boolean(busy)}>
          <Search size={16} aria-hidden="true" /> {busy === 'discover' ? 'Buscando anúncios…' : 'Buscar anúncios ativos'}
        </button>
      </section>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-info" role="status">{notice}</div>}
      {discovery && <section className="card stack" role="status">
        <h2 className="card-title">Resultado da busca</h2>
        {discovery.length === 0 ? <p className="muted">Nenhuma conta foi consultada.</p> : <ul className="detail-list">
          {discovery.map(result => {
            const market = MARKETPLACES.find(item => item.id === result.platform);
            return <li className="detail-row" key={result.platform}>
              <strong>{market?.name ?? result.platform}</strong><span>{formatDiscovery(result)}</span>
            </li>;
          })}
        </ul>}
      </section>}
      {editing && <form className="card stack" onSubmit={saveEdit}>
        <h2 className="card-title">Editar anúncio</h2>
        <label>Título<input className="input" required maxLength={90} value={editing.title}
          onChange={e => setEditing({ ...editing, title: e.target.value })} /></label>
        <label>Descrição<textarea className="input" required rows={4} maxLength={6000} value={editing.description}
          onChange={e => setEditing({ ...editing, description: e.target.value })} /></label>
        <label>Preço (R$)<input className="input" required inputMode="decimal" value={editing.price}
          onChange={e => setEditing({ ...editing, price: e.target.value })} /></label>
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>Solicitar alteração</button>
          <button type="button" className="btn" onClick={() => setEditing(null)}>Cancelar</button>
        </div>
      </form>}
      {assisted && <AssistedPackage key={assisted.id} listing={assisted} onClose={() => setAssisted(null)} />}
      {groups.length === 0
        ? <div className="empty-state"><Smartphone size={22} aria-hidden="true" /><p>Nenhum celular cadastrado.</p></div>
        : <section className="card" aria-label="Celulares e anúncios por plataforma">
          {groups.map(({ product, listings: items }) => <article className="listing-group" key={product.id}>
            <h2 className="card-title">{product.title || 'Celular cadastrado'}</h2>
            {items.length === 0 ? <p className="muted">Cadastro recebido. Ainda sem anúncio confirmado.</p> :
              <ul className="detail-list">
                {items.map(listing => {
                  const market = MARKETPLACES.find(item => item.id === listing.platform);
                  const link = marketplaceLink(listing.platform, listing.externalUrl);
                  const queue = jobs.find(job => job.productId === product.id && job.platform === listing.platform &&
                    ['publish-listing', 'prepare-listing'].includes(job.kind) && ['queued', 'running'].includes(job.status))?.status;
                  const state = listingBadge(listing, queue);
                  const cents = listing.data?.priceCents ?? product.priceCents;
                  const canChange = market && !listing.confirmedSold && listing.status !== 'sold';
                  return <li className="listing-platform" key={listing.id}>
                    <div>
                      <strong>{market?.name || listing.platform}</strong>
                      {Number.isSafeInteger(cents) && cents > 0 && <div className="muted amount">{formatBRL(cents / 100)}</div>}
                    </div>
                    <div className="listing-status">
                      <StatusBadge {...state} />
                      {listing.availabilityRequest && listing.availabilityRequest.availability !== (listing.status === 'published' ? 'active' : listing.status)
                        && <small className="muted">Alteração de disponibilidade pendente</small>}
                      {listing.editRequest?.jobId && Object.entries(listing.editRequest.patch || {}).some(([key, value]) => listing.data?.[key] !== value)
                        && <small className="muted">Edição pendente</small>}
                    </div>
                    <div className="listing-actions">
                      {link && <a href={link} target="_blank" rel="noreferrer">
                        Abrir na plataforma <ExternalLink size={14} aria-hidden="true" />
                      </a>}
                      {canChange && <details className="listing-menu">
                        <summary>Opções <span className="sr-only">de {market.name}</span></summary>
                        <div className="row">
                          {!link && listing.data?.title && <button type="button" className="btn btn-sm" onClick={() => setAssisted(listing)}>Preparar publicação</button>}
                          <button type="button" className="btn btn-sm" onClick={() => openEditor(listing, product)} disabled={Boolean(busy)}>Editar</button>
                          <button type="button" className="btn btn-sm" disabled={Boolean(busy)} onClick={() =>
                            perform(listing.id, () => listing.status === 'paused' ? api.resumeListing(listing.id) : api.pauseListing(listing.id))
                          }>{listing.status === 'paused' ? 'Retomar' : 'Pausar'}</button>
                          <button type="button" className="btn btn-sm" disabled={Boolean(busy)} onClick={() => confirmSold(listing)}>Confirmar venda</button>
                        </div>
                      </details>}
                    </div>
                  </li>;
                })}
              </ul>}
          </article>)}
        </section>}
    </div>
  );
}
