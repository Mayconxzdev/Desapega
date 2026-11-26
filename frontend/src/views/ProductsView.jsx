import React, { useState } from 'react';
import { Plus, Upload, Send } from 'lucide-react';
import { api, fileToBase64, formatBRL } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function ProductsView({ products, onRefresh }) {
  const [form, setForm] = useState({
    title: '',
    brand: '',
    model: '',
    storage: '',
    ram: '',
    batteryHealth: '',
    condition: '',
    price: '',
    minPrice: '',
    neighborhood: '',
    city: '',
    description: '',
    photos: [],
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function handlePhotoUpload(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setBusy(true);
    setErr('');
    try {
      const uploadedIds = [];
      for (const f of files.slice(0, 6)) {
        const payload = await fileToBase64(f);
        const res = await api.uploadImage(payload);
        uploadedIds.push(res.id);
      }
      setForm((prev) => ({ ...prev, photos: [...prev.photos, ...uploadedIds] }));
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    setMsg('');

    const cleanTitle = String(form.title || '').trim();
    const numericPrice = Number(form.price);
    const numericMin = form.minPrice !== '' ? Number(form.minPrice) : null;

    if (cleanTitle.length < 5) {
      setErr('Informe o título do anúncio com pelo menos 5 caracteres.');
      return;
    }
    if (cleanTitle.length > 140) {
      setErr('O título deve ter no máximo 140 caracteres.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setErr('Informe um preço pedido válido maior que R$ 0,00.');
      return;
    }
    if (numericMin !== null && (!Number.isFinite(numericMin) || numericMin <= 0 || numericMin > numericPrice)) {
      setErr('O preço mínimo deve ser maior que zero e menor ou igual ao preço pedido.');
      return;
    }

    setBusy(true);
    try {
      await api.createProduct({
        ...form,
        title: cleanTitle,
        price: numericPrice,
        minPrice: numericMin !== null ? numericMin : undefined,
      });
      setForm({
        title: '',
        brand: '',
        model: '',
        storage: '',
        ram: '',
        batteryHealth: '',
        condition: '',
        price: '',
        minPrice: '',
        neighborhood: '',
        city: '',
        description: '',
        photos: [],
      });
      setMsg('Celular cadastrado com sucesso.');
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePrepare(productId, platforms) {
    setBusy(true);
    setErr('');
    try {
      await api.prepareJobs(productId, platforms);
      await api.runJobs();
      setMsg('Rascunhos preparados na fila.');
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid-2" style={{ alignItems: 'start' }}>
      <form className="card stack" noValidate onSubmit={handleSubmit}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title row"><Plus size={16} aria-hidden="true" /> Cadastrar celular</h3>
        </div>
        {err && <div className="alert alert-danger" role="alert">{err}</div>}
        {msg && <div className="alert alert-success" role="status">{msg}</div>}

        <div className="field">
          <label htmlFor="prod-title">Título do anúncio *</label>
          <input id="prod-title" className="input" required maxLength={140} placeholder="Ex: iPhone 13 128 GB Azul" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="prod-brand">Marca</label>
            <input id="prod-brand" className="input" placeholder="Apple / Samsung" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="prod-model">Modelo</label>
            <input id="prod-model" className="input" placeholder="iPhone 13" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </div>
        </div>
        <div className="grid-3">
          <div className="field">
            <label htmlFor="prod-storage">Armazenamento</label>
            <input id="prod-storage" className="input" value={form.storage} onChange={(e) => setForm({ ...form, storage: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="prod-battery">Saúde da bateria</label>
            <input id="prod-battery" className="input" placeholder="85%" value={form.batteryHealth} onChange={(e) => setForm({ ...form, batteryHealth: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="prod-condition">Condição</label>
            <input id="prod-condition" className="input" value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })} />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="prod-price">Preço pedido (R$) *</label>
            <input id="prod-price" className="input" type="number" required min="1" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="prod-min-price">Mínimo aceito (R$)</label>
            <input id="prod-min-price" className="input" type="number" min="1" value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="prod-city">Cidade</label>
            <input id="prod-city" className="input" placeholder="São Paulo" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="prod-neighborhood">Bairro / Região pública</label>
            <input id="prod-neighborhood" className="input" placeholder="Pinheiros" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="prod-description">Descrição real do aparelho</label>
          <textarea id="prod-description" className="textarea" rows={3} placeholder="Acompanha caixa, sem trincos..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="prod-photos">Fotos do celular (JPG/PNG/WEBP até 5MB)</label>
          <label htmlFor="prod-photos" className="btn" style={{ width: 'fit-content' }}>
            <Upload size={14} aria-hidden="true" /> Selecionar fotos
            <input id="prod-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={handlePhotoUpload} />
          </label>
          {form.photos.length > 0 && (
            <div className="thumb-grid" style={{ marginTop: 6 }}>
              {form.photos.map((id, idx) => (
                <img
                  key={id}
                  className="thumb"
                  loading="lazy"
                  decoding="async"
                  src={typeof id === 'string' && id.startsWith('/api/media/') ? id : `/api/media/${id}`}
                  alt={`Pré-visualização da foto ${idx + 1}`}
                />
              ))}
            </div>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy} type="submit">
          {busy ? 'Salvando...' : 'Salvar celular'}
        </button>
      </form>

      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title">Celulares cadastrados ({products.length})</h3>
        </div>
        {products.length === 0 ? (
          <div className="muted">Nenhum aparelho cadastrado ainda.</div>
        ) : (
          products.map((p) => {
            const batteryLabel =
              p.batteryHealth !== undefined && p.batteryHealth !== null && p.batteryHealth !== ''
                ? String(p.batteryHealth).includes('%')
                  ? String(p.batteryHealth)
                  : `${p.batteryHealth}%`
                : '';
            return (
              <div key={p.id} className="card stack" style={{ background: 'var(--surface-muted)', gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{p.title}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {formatBRL(p.price)} {p.storage ? `• ${p.storage}` : ''} {batteryLabel ? `• Bateria ${batteryLabel}` : ''}
                    </div>
                  </div>
                  <StatusBadge status={p.status || 'available'} />
                </div>
                {Array.isArray(p.photos) && p.photos.length > 0 && (
                  <div className="thumb-grid">
                    {p.photos.map((id, idx) => (
                      <img
                        key={id}
                        className="thumb"
                        loading="lazy"
                        decoding="async"
                        src={typeof id === 'string' && id.startsWith('/api/media/') ? id : `/api/media/${id}`}
                        alt={`${p.title} — foto ${idx + 1}`}
                      />
                    ))}
                  </div>
                )}
                <div className="row">
                  <button className="btn btn-sm btn-primary" disabled={busy} type="button" onClick={() => handlePrepare(p.id, ['olx', 'facebook'])}>
                    <Send size={13} aria-hidden="true" /> Preparar OLX + Facebook
                  </button>
                  <button className="btn btn-sm" disabled={busy} type="button" onClick={() => handlePrepare(p.id, ['olx'])}>
                    Só OLX
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
