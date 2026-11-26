import React, { useEffect, useState } from 'react';
import { Send, Check, X } from 'lucide-react';
import { api, formatBRL, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function ConversationsView({ conversations, approvals, onRefresh }) {
  const [selectedId, setSelectedId] = useState(conversations?.[0]?.id || '');
  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!selectedId && conversations?.length) {
      setSelectedId(conversations[0].id);
    }
  }, [conversations, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    api.getMessages(selectedId)
      .then((res) => setMessages(Array.isArray(res) ? res : res?.messages || []))
      .catch(() => setMessages([]));
  }, [selectedId]);

  async function handleSendReply(e) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api.replyConversation(selectedId, replyText.trim());
      setReplyText('');
      const updated = await api.getMessages(selectedId);
      setMessages(Array.isArray(updated) ? updated : updated?.messages || []);
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveApproval(id, decision) {
    setBusy(true);
    setErr('');
    try {
      await api.resolveApproval(id, decision);
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  const pendingApprovals = (approvals || []).filter((a) => a.status === 'pending');

  return (
    <div className="stack">
      {err && <div className="alert alert-danger">{err}</div>}

      {pendingApprovals.length > 0 && (
        <div className="card stack">
          <h3 className="card-title">Aprovações de descontos e fechamento ({pendingApprovals.length})</h3>
          {pendingApprovals.map((ap) => (
            <div key={ap.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <strong>{ap.summary}</strong>
                <div className="muted" style={{ fontSize: 12 }}>
                  Solicitado via {ap.requestedVia ?? ap.requested_via ?? 'sistema'} • {formatDateTime(ap.createdAt ?? ap.created_at)}
                </div>
              </div>
              <div className="row">
                <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => handleResolveApproval(ap.id, 'approved')}>
                  <Check size={14} /> Aprovar
                </button>
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => handleResolveApproval(ap.id, 'rejected')}>
                  <X size={14} /> Recusar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card chat-layout">
        <div className="chat-list">
          <strong>Compradores ({conversations.length})</strong>
          {conversations.length === 0 ? (
            <div className="muted" style={{ fontSize: 13 }}>Nenhuma conversa registrada ainda.</div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chat-thread-btn ${selectedId === c.id ? 'active' : ''}`}
                onClick={() => setSelectedId(c.id)}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{c.buyerName ?? c.buyer_name ?? c.buyerHandle ?? c.buyer_handle ?? 'Comprador'}</strong>
                  <StatusBadge status={c.status} />
                </div>
                <div className="muted" style={{ fontSize: 11 }}>
                  {String(c.platform || '').toUpperCase()} • {formatDateTime(c.lastMessageAt ?? c.last_message_at ?? c.updatedAt ?? c.updated_at)}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="stack" style={{ justifyContent: 'space-between' }}>
          <div className="chat-messages">
            {messages.length === 0 ? (
              <div className="muted">Selecione uma conversa para ver as mensagens.</div>
            ) : (
              messages.map((m) => {
                const isOutbound = m.direction === 'outbound' || m.direction === 'out';
                const hasOffer = Boolean(m.isOffer ?? m.is_offer);
                const rawOfferCents = m.offerAmount ?? m.offer_amount ?? m.offerAmountCents;
                const offerValue = rawOfferCents != null ? Number(rawOfferCents) / 100 : null;
                return (
                  <div key={m.id} className={`bubble ${isOutbound ? 'out' : 'in'}`}>
                    <div>{m.body}</div>
                    {hasOffer && offerValue != null ? (
                      <div style={{ fontSize: 11, marginTop: 4, fontWeight: 700 }}>
                        Proposta detectada: {formatBRL(offerValue)}
                      </div>
                    ) : null}
                    <div
                      style={{
                        fontSize: 11,
                        marginTop: 4,
                        color: isOutbound ? '#f0fdfa' : 'var(--text-muted)',
                      }}
                    >
                      {formatDateTime(m.createdAt ?? m.created_at)}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form className="row" onSubmit={handleSendReply}>
            <label htmlFor="conv-reply-input" className="sr-only">
              Resposta para o comprador
            </label>
            <input
              id="conv-reply-input"
              className="input"
              style={{ flex: 1 }}
              aria-label="Escreva uma resposta para o comprador"
              placeholder="Escreva uma resposta para o comprador..."
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              disabled={!selectedId || busy}
            />
            <button className="btn btn-primary" type="submit" disabled={!selectedId || busy || !replyText.trim()}>
              <Send size={14} /> Enviar
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
