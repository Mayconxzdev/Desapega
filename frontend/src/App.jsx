import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  LayoutDashboard,
  MessageSquare,
  Settings,
  ShoppingBag,
  Smartphone,
  Wrench,
} from 'lucide-react';
import { api } from './api.js';
import { SetupWizard } from './components/SetupWizard.jsx';
import { StatusBadge } from './components/StatusBadge.jsx';
import { OverviewView } from './views/OverviewView.jsx';
import { ProductsView } from './views/ProductsView.jsx';
import { ListingsView } from './views/ListingsView.jsx';
import { ConversationsView } from './views/ConversationsView.jsx';
import { ActivityView } from './views/ActivityView.jsx';
import { SettingsView } from './views/SettingsView.jsx';
import { AdvancedToolsView } from './views/AdvancedToolsView.jsx';

const NAV_ITEMS = [
  { id: 'visao-geral', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'produtos', label: 'Produtos', icon: Smartphone },
  { id: 'anuncios', label: 'Anúncios', icon: ShoppingBag },
  { id: 'conversas', label: 'Conversas', icon: MessageSquare },
  { id: 'atividade', label: 'Atividade', icon: Activity },
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
  { id: 'ferramentas', label: 'Ferramentas avançadas', icon: Wrench },
];

export function App() {
  const [activeTab, setActiveTab] = useState('visao-geral');
  const [showWizard, setShowWizard] = useState(false);
  const [setupLoaded, setSetupLoaded] = useState(false);
  const [overview, setOverview] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [whatsapp, setWhatsapp] = useState(null);
  const [error, setError] = useState('');

  const refreshAll = useCallback(async () => {
    try {
      const [ov, acc, conv, appr, wa] = await Promise.all([
        api.overview(),
        api.listAccounts().catch(() => []),
        api.listConversations().catch(() => []),
        api.listApprovals().catch(() => []),
        api.whatsappStatus().catch(() => null),
      ]);
      setOverview(ov);
      setAccounts(Array.isArray(acc) ? acc : acc?.accounts || []);
      setConversations(Array.isArray(conv) ? conv : conv?.conversations || []);
      setApprovals(Array.isArray(appr) ? appr : appr?.approvals || []);
      setWhatsapp(wa);
      setError('');
    } catch (e) {
      setError(e.message || 'Falha ao conectar ao backend local.');
    }
  }, []);

  useEffect(() => {
    api.getSetupStatus()
      .then((st) => {
        if (st && st.completed === false) setShowWizard(true);
      })
      .catch(() => {})
      .finally(() => setSetupLoaded(true));

    refreshAll();
    const timer = setInterval(refreshAll, 12000);

    let unlistenTray = null;
    const tauriListen = window.__TAURI__?.event?.listen;
    if (tauriListen) {
      tauriListen('tray-toggle-pause', async () => {
        try {
          const ov = await api.overview();
          const paused = Boolean(ov?.worker?.paused ?? ov?.workerPaused);
          if (paused) await api.resumeWorker();
          else await api.pauseWorker();
          await refreshAll();
        } catch {
          // ignora erro de toggle via bandeja
        }
      })
        .then((fn) => {
          unlistenTray = fn;
        })
        .catch(() => {});
    }

    return () => {
      clearInterval(timer);
      if (typeof unlistenTray === 'function') unlistenTray();
    };
  }, [refreshAll]);

  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;

  const combinedData = {
    ...(overview || {}),
    accounts,
    conversations,
    approvals,
    whatsapp,
  };

  if (!setupLoaded && !overview) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <div className="card">Conectando ao motor local do Desapega...</div>
      </div>
    );
  }

  if (showWizard) {
    return (
      <SetupWizard
        onFinished={() => {
          setShowWizard(false);
          refreshAll();
        }}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">D</div>
          <div>
            <div className="brand-title">Desapega</div>
            <div className="brand-sub">Assistente Híbrido</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={activeTab === item.id ? 'page' : undefined}
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{item.label}</span>
                {item.id === 'conversas' && pendingApprovals > 0 && (
                  <span className="nav-badge">{pendingApprovals}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
            <span style={{ color: '#cbd5e1' }}>Publicação real</span>
            <StatusBadge
              status={overview?.livePublishingEnabled ? 'pronto' : 'draft'}
              label={overview?.livePublishingEnabled ? 'Ativa' : 'Rascunho'}
            />
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <h1 className="topbar-title">{currentNav.label}</h1>
          <div className="topbar-actions">
            {error && <span className="badge badge-danger">{error}</span>}
            <StatusBadge
              status={whatsapp?.status || 'disconnected'}
              label={`WhatsApp: ${whatsapp?.status === 'connected' ? 'Conectado' : 'Desconectado'}`}
            />
          </div>
        </header>

        <main className="content">
          {activeTab === 'visao-geral' && (
            <OverviewView
              data={combinedData}
              onRefresh={refreshAll}
              onOpenWizard={() => setShowWizard(true)}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'produtos' && (
            <ProductsView products={overview?.products || []} onRefresh={refreshAll} />
          )}
          {activeTab === 'anuncios' && (
            <ListingsView
              listings={overview?.listings || []}
              products={overview?.products || []}
              onRefresh={refreshAll}
            />
          )}
          {activeTab === 'conversas' && (
            <ConversationsView
              conversations={conversations}
              approvals={approvals}
              onRefresh={refreshAll}
            />
          )}
          {activeTab === 'atividade' && <ActivityView audit={overview?.audit || []} />}
          {activeTab === 'configuracoes' && (
            <SettingsView data={combinedData} onRefresh={refreshAll} />
          )}
          {activeTab === 'ferramentas' && (
            <AdvancedToolsView data={combinedData} onRefresh={refreshAll} />
          )}
        </main>
      </div>
    </div>
  );
}
export default App;
