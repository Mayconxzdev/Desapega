import React, { useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { MARKETPLACES, accountPresentation, channelConnections, verifiedListing, verifiedSession } from '../sales-state.js';

function nextCheck(item) {
  if (item?.status === 'running') return 'Consultando mensagens';
  if (item?.status === 'scheduled' && item.nextAt) {
    const time = formatDateTime(item.nextAt);
    if (time !== '—') return 'Próxima consulta ' + time;
  }
  if (item?.status === 'waiting') return 'Aguardando a próxima consulta';
  return '';
}

function nextSetupStep(data, channels) {
  if (!channels.whatsapp && !channels.telegram) return ['Conectar pelo celular', 'E'];
  const market = MARKETPLACES.find(item => !verifiedSession(data.accounts.find(account => account.platform === item.id)));
  if (!data.accounts.some(verifiedSession) && market) return ['Conectar conta de venda', market.setupStep];
  if (!data.setup?.rulesConfirmed) return ['Confirmar regras', 'F'];
  return ['Revisar configuração', 'G'];
}

export function OverviewView({ data, onRefresh, onOpenWizard, onNavigate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const accounts = data.accounts || [];
  const listings = data.listings || [];
  const channels = channelConnections(data);
  const connected = channels.whatsapp || channels.telegram;
  const paused = Boolean(data.worker?.paused ?? data.workerPaused);
  const activeListings = listings.filter(verifiedListing);
  const approvals = (data.approvals || []).filter(approval => approval.status === 'pending');
  const readiness = data.readiness?.platforms;
  const platformIsReady = market => {
    const operations = readiness?.[market.id]?.operations;
    return operations?.readInbox?.ready === true && operations?.sendMessage?.ready === true;
  };
  const canAttend = connected && MARKETPLACES.some(platformIsReady);
  const hasEligibleListing = activeListings.some(listing => MARKETPLACES.some(market =>
    market.id === listing.platform && platformIsReady(market)
  ));
  const [setupAction, setupStep] = nextSetupStep({ ...data, accounts }, channels);

  let heading = 'Conclua a configuração';
  let description = 'Conecte seu canal pelo celular e verifique uma conta de venda para acompanhar os anúncios.';
  if (paused) {
    heading = 'Atendimento pausado';
    description = 'Retome quando quiser que o Desapega volte a processar anúncios e mensagens.';
  } else if (canAttend) {
    heading = hasEligibleListing ? 'Atendimento ativo' : 'Aguardando anúncios ativos';
    description = hasEligibleListing
      ? 'O Desapega verifica as mensagens das contas habilitadas. Você recebe os avisos pelo celular.'
      : 'Envie texto e fotos pelo chat ou busque os anúncios que já publicou.';
  } else if (data.livePublishingEnabled) {
    heading = 'Atendimento ainda indisponível';
    description = 'Confira a sessão da plataforma e os requisitos de atendimento.';
  }

  async function toggleWorker() {
    setBusy(true);
    setError('');
    try {
      if (paused) await api.resumeWorker();
      else await api.pauseWorker();
      await onRefresh();
    } catch (err) {
      setError(err.message || 'Não foi possível alterar o atendimento.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack home-view">
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <section className="card home-state" aria-labelledby="home-state-title">
        <div>
          <h2 id="home-state-title">{heading}</h2>
          <p className="muted">{description}</p>
        </div>
        {paused || canAttend ? (
          <button type="button" className={'btn' + (paused ? ' btn-primary' : '')} onClick={toggleWorker} disabled={busy}>
            {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            {paused ? 'Retomar automação' : 'Pausar automação'}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => onOpenWizard(setupStep)}>
            {setupAction}<ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </section>

      {approvals.length > 0 && <p className="alert alert-warning" role="status">
        {approvals.length === 1 ? 'Uma decisão aguarda sua resposta.' : approvals.length + ' decisões aguardam sua resposta.'}
        {' '}Confira os avisos no canal que você conectou.
      </p>}

      <section className="card stack" aria-labelledby="home-accounts-title">
        <div className="section-heading">
          <h2 id="home-accounts-title" className="card-title">Contas de venda</h2>
          <button type="button" className="btn btn-sm" onClick={() => onNavigate('anuncios')}>Ver anúncios</button>
        </div>
        <ul className="detail-list">
          {MARKETPLACES.map(market => {
            const account = accounts.find(item => item.platform === market.id);
            const presentation = accountPresentation(account);
            const count = activeListings.filter(listing => listing.platform === market.id).length;
            const schedule = nextCheck(data.inboxSchedule?.platforms?.[market.id]);
            return <li key={market.id} className="detail-row">
              <div>
                <strong>{market.name}</strong>
                <div className="muted">
                  {count === 1 ? '1 anúncio ativo verificado' : count + ' anúncios ativos verificados'}
                  {schedule && !paused ? ' · ' + schedule : ''}
                </div>
              </div>
              <StatusBadge {...presentation} />
            </li>;
          })}
        </ul>
      </section>

      <section className="card stack" aria-labelledby="home-channel-title">
        <h2 id="home-channel-title" className="card-title">Canal no celular</h2>
        <ul className="detail-list">
          <li className="detail-row"><span>WhatsApp</span><StatusBadge status={channels.whatsapp ? 'connected' : 'disconnected'} /></li>
          <li className="detail-row"><span>Telegram</span><StatusBadge status={channels.telegram ? 'connected' : 'disconnected'} /></li>
        </ul>
      </section>
    </div>
  );
}
