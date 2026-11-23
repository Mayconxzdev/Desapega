import React, { useState } from 'react';
import { ExternalLink, PauseCircle, CheckSquare } from 'lucide-react';
import { api, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function ListingsView({ listings, products, onRefresh }) {
  const [busyId, setBusyId] = useState('');
  const [err, setErr] = useState('');

  const productMap = new Map((products || []).map((p) => [p.id, p]));

  async function handlePause(id) {
    setBusyId(id);
    setErr('');
    try {
      await api.pauseListing(id);
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  async function handleSold(id) {
    setBusyId(id);
    setErr('');
    try {
      await api.markListingSold(id);
      await onRefresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h3 className="card-title">Anúncios na OLX e Facebook ({listings.length})</h3>
        <button className="btn btn-sm" onClick={async () => { await api.runJobs(); await onRefresh(); }}>
          Processar fila
        </button>
      </div>
      {err && <div className="alert alert-danger">{err}</div>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Produto</th>
              <th>Plataforma</th>
              <th>Status</th>
              <th>URL / Erro</th>
              <th>Atualizado</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {listings.length === 0 ? (
              <tr><td colSpan={6} className="muted">Nenhum anúncio criado ainda.</td></tr>
            ) : (
              listings.map((l) => {
                const prod = productMap.get(l.product_id);
                return (
                  <tr key={l.id}>
                    <td><strong>{prod?.title || l.product_id}</strong></td>
                    <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{l.platform}</td>
                    <td><StatusBadge status={l.status} /></td>
                    <td>
                      {l.url ? (
                        <a href={l.url} target="_blank" rel="noreferrer" className="row" style={{ gap: 4 }}>
                          Abrir anúncio <ExternalLink size={13} />
                        </a>
                      ) : l.last_error ? (
                        <span style={{ color: 'var(--danger)' }}>{l.last_error}</span>
                      ) : (
                        <span className="muted">Rascunho local</span>
                      )}
                    </td>
                    <td className="muted">{formatDateTime(l.updated_at)}</td>
                    <td>
                      <div className="row">
                        <button className="btn btn-sm" disabled={busyId === l.id} onClick={() => handlePause(l.id)}>
                          <PauseCircle size={13} /> Pausar
                        </button>
                        <button className="btn btn-sm btn-primary" disabled={busyId === l.id} onClick={() => handleSold(l.id)}>
                          <CheckSquare size={13} /> Vendido
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
