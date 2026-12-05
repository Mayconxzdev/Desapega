import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Home, Settings, ShoppingBag } from 'lucide-react';
import { api } from './api.js';
import { SetupWizard } from './components/SetupWizard.jsx';
import { OverviewView } from './views/OverviewView.jsx';
import { ListingsView } from './views/ListingsView.jsx';
import { SettingsView } from './views/SettingsView.jsx';

const NAV_ITEMS = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'anuncios', label: 'Anúncios', icon: ShoppingBag },
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
];

export function App() {
  const [activeTab, setActiveTab] = useState('inicio');
  const [wizardStep, setWizardStep] = useState(null);
  const [setupLoaded, setSetupLoaded] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const refreshId = useRef(0);

  const refreshAll = useCallback(async () => {
    const requestId = ++refreshId.current;
    const [overview, accounts, readiness, approvals] = await Promise.allSettled([
      api.overview(), api.listAccounts(), api.getSetupReadiness(), api.listApprovals(),
    ]);
    if (requestId !== refreshId.current) return;
    if (overview.status !== 'fulfilled' || accounts.status !== 'fulfilled') {
      setError('Não foi possível atualizar o painel. Tente novamente.');
      return;
    }
    const accountList = accounts.value;
    const approvalList = approvals.status === 'fulfilled' ? approvals.value : [];
    setData({
      ...overview.value,
      accounts: Array.isArray(accountList) ? accountList : accountList?.accounts || [],
      readiness: readiness.status === 'fulfilled' ? readiness.value : null,
      approvals: Array.isArray(approvalList) ? approvalList : approvalList?.approvals || [],
    });
    setError('');
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenTray;
    api.getSetupStatus()
      .then(status => { if (active && status?.completed === false) setWizardStep('A'); })
      .catch(() => {})
      .finally(() => { if (active) setSetupLoaded(true); });

    void refreshAll();
    const timer = setInterval(refreshAll, 12000);
    const tauriListen = window.__TAURI__?.event?.listen;
    if (tauriListen) {
      tauriListen('tray-toggle-pause', async () => {
        try {
          const overview = await api.overview();
          if (overview?.worker?.paused ?? overview?.workerPaused) await api.resumeWorker();
          else await api.pauseWorker();
          await refreshAll();
        } catch {
          if (active) setError('Não foi possível alterar o atendimento pela bandeja.');
        }
      }).then(unlisten => {
        if (active) unlistenTray = unlisten;
        else unlisten();
      }).catch(() => {});
    }
    return () => {
      active = false;
      refreshId.current++;
      clearInterval(timer);
      unlistenTray?.();
    };
  }, [refreshAll]);

  function openWizard(step = 'A') {
    setWizardStep(step);
  }

  if (!setupLoaded) {
    return <div className="app-loading" role="status">Abrindo o Desapega…</div>;
  }

  if (wizardStep) {
    return <SetupWizard key={wizardStep} initialStep={wizardStep} onFinished={() => {
      setWizardStep(null);
      void refreshAll();
    }} />;
  }

  const currentNav = NAV_ITEMS.find(item => item.id === activeTab) ?? NAV_ITEMS[0];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">D</span>
          <div className="brand-title">Desapega</div>
        </div>
        <nav className="nav-list" aria-label="Navegação principal">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={activeTab === id ? 'page' : undefined}
              className={'nav-item' + (activeTab === id ? ' active' : '')}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <div className="main-area">
        <header className="topbar"><h1 className="topbar-title">{currentNav.label}</h1></header>
        <main className="content">
          {error && <div className="alert alert-danger app-load-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-sm" onClick={refreshAll}>Atualizar painel</button>
          </div>}
          {!data && !error ? <p role="status">Carregando o painel…</p> : null}
          {data && activeTab === 'inicio' && (
            <OverviewView data={data} onRefresh={refreshAll} onOpenWizard={openWizard} onNavigate={setActiveTab} />
          )}
          {data && activeTab === 'anuncios' && (
            <ListingsView listings={data.listings} products={data.products} jobs={data.jobs} onRefresh={refreshAll} />
          )}
          {data && activeTab === 'configuracoes' && (
            <SettingsView data={data} onRefresh={refreshAll} onOpenWizard={openWizard} />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
