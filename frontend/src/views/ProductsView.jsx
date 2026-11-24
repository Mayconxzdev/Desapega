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
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api.createProduct({
        ...form,
        price: Number(form.price),
        minPrice: form.minPrice ? Number(form.minPrice) : undefined,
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
      <form className="card stack" onSubmit={handleSubmit}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h3 className="card-title row"><Plus size={16} /> Cadastrar celular</h3>
        </div>
        {err && <div className="alert alert-danger">{err}</div>}
        {msg && <div className="alert alert-success">{msg}</div>}

        <div className="field">
          <label>Título do anúncio *</label>
          <input className="input" required placeholder="Ex: iPhone 13 128 GB Azul" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Marca</label>
            <input className="input" placeholder="Apple / Samsung" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          </div>
          <div className="field">
            <label>Modelo</label>
            <input className="input" placeholder="iPhone 13" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </div>
        </div>
        <div className="grid-3">
          <div className="field">
            <label>Armazenamento</label>
            <input className="input" value={form.storage} onChange={(e) => setForm({ ...form, storage: e.target.value })} />
          </div>
          <div className="field">
            <label>Saúde da bateria</label>
            <input className="input" placeholder="85%" value={form.batteryHealth} onChange={(e) => setForm({ ...form, batteryHealth: e.target.value })} />
          </div>
          <div className="field">
            <label>Condição</label>
            <input className="input" value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })} />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Preço pedido (R$) *</label>
            <input className="input" type="number" required min="1" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </div>
          <div className="field">
            <label>Mínimo aceito (R$)</label>
            <input className="input" type="number" min="1" value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Cidade</label>
            <input className="input" placeholder="São Paulo" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div className="field">
            <label>Bairro / Região pública</label>
            <input className="input" placeholder="Pinheiros" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>Descrição real do aparelho</label>
          <textarea className="textarea" rows={3} placeholder="Acompanha caixa, sem trincos..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="field">
          <label>Fotos do celular (JPG/PNG/WEBP até 5MB)</label>
          <label className="btn" style={{ width: 'fit-content' }}>
            <Upload size={14} /> Selecionar fotos
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={handlePhotoUpload} />
          </label>
          {form.photos.length > 0 && (
            <div className="thumb-grid" style={{ marginTop: 6 }}>
              {form.photos.map((id) => (
                <img key={id} className="thumb" src={typeof id==='string'&&id.startsWith('/api/media/')?id:`/api/media/${id}`} alt="Foto" />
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
          products.map((p) => (
            <div key={p.id} className="card stack" style={{ background: 'var(--surface-muted)', gap: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{p.title}</strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {formatBRL(p.price)} {p.storage ? `• ${p.storage}` : ''} {p.batteryHealth ? `• Bateria ${p.batteryHealth}` : ''}
                  </div>
                </div>
                <StatusBadge status={p.status || 'available'} />
              </div>
              {Array.isArray(p.photos) && p.photos.length > 0 && (
                <div className="thumb-grid">
                  {p.photos.map((id) => (
                    <img key={id} className="thumb" src={typeof id==='string'&&id.startsWith('/api/media/')?id:`/api/media/${id}`} alt={p.title} />
                  ))}
                </div>
              )}
              <div className="row">
                <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => handlePrepare(p.id, ['olx', 'facebook'])}>
                  <Send size={13} /> Preparar OLX + Facebook
                </button>
                <button className="btn btn-sm" disabled={busy} onClick={() => handlePrepare(p.id, ['olx'])}>
                  Só OLX
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
