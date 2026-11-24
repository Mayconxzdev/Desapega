import React from 'react';
import { formatDateTime } from '../api.js';

export function ActivityView({ audit }) {
  const rows = audit || [];
  return (
    <div className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h3 className="card-title">Histórico de Operações e Evidências ({rows.length})</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Data/Hora</th>
              <th>Ação</th>
              <th>Entidade</th>
              <th>Detalhes</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={4} className="muted">Nenhum registro de auditoria ainda.</td></tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  <td className="muted">{formatDateTime(row.createdAt ?? row.created_at)}</td>
                  <td><strong>{row.action}</strong></td>
                  <td className="muted">{row.entity_type || 'sistema'} {row.entity_id ? `(${String(row.entity_id).slice(0, 8)})` : ''}</td>
                  <td style={{ maxWidth: 460, wordBreak: 'break-word', fontSize: 12 }}>
                    {typeof row.details === 'string' ? row.details : JSON.stringify(row.details || {})}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
