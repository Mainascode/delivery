import { useEffect, useState } from "react";
import { api } from "../services/api";

const initial = { name: "", description: "", type: "PERCENTAGE", value: "", startsAt: "", expiresAt: "", minOrderAmount: "0", maxDiscountAmount: "", usageLimit: "", allowDeliveryFee: false };

export default function AdminDiscounts() {
  const [discounts, setDiscounts] = useState([]);
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function load() { const data = await api("/api/admin/discounts"); setDiscounts(data.discounts || []); }
  useEffect(() => { let mounted = true; api("/api/admin/discounts").then(data => { if (mounted) setDiscounts(data.discounts || []); }).catch(e => { if (mounted) setError(e.message); }); return () => { mounted = false; }; }, []);
  async function create(event) {
    event.preventDefault(); setSaving(true); setError("");
    try { await api("/api/admin/discounts", { method: "POST", body: JSON.stringify({ ...form, value: Number(form.value), startsAt: new Date(form.startsAt).toISOString(), expiresAt: new Date(form.expiresAt).toISOString() }) }); setForm(initial); await load(); }
    catch (e) { setError(e.message || "Could not create discount."); }
    finally { setSaving(false); }
  }
  async function toggle(discount) {
    try { await api(`/api/admin/discounts/${discount._id}`, { method: "PATCH", body: JSON.stringify({ active: !discount.active }) }); await load(); }
    catch (e) { setError(e.message); }
  }
  return <div className="page"><div className="page-header"><div><span className="eyebrow">PROMOTIONS</span><h1>Discounts</h1><p className="page-description">Set up discounts applied to shopping costs. Delivery fees stay separate unless enabled.</p></div></div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <div className="admin-discounts-layout"><form className="admin-panel admin-discount-form" onSubmit={create}><h2>Create a discount</h2>
      <label>Name<input required maxLength={80} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label>Description<input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
      <div className="discount-form-row"><label>Type<select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}><option value="PERCENTAGE">Percentage</option><option value="FIXED">Fixed KES</option></select></label><label>Value<input required type="number" min="1" max={form.type === "PERCENTAGE" ? "100" : undefined} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} /></label></div>
      <div className="discount-form-row"><label>Starts<input required type="datetime-local" value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} /></label><label>Expires<input required type="datetime-local" value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} /></label></div>
      <div className="discount-form-row"><label>Minimum shopping cost<input type="number" min="0" value={form.minOrderAmount} onChange={e => setForm({ ...form, minOrderAmount: e.target.value })} /></label><label>Max discount (KES)<input type="number" min="0" value={form.maxDiscountAmount} onChange={e => setForm({ ...form, maxDiscountAmount: e.target.value })} /></label></div>
      <label>Usage limit<input type="number" min="1" value={form.usageLimit} onChange={e => setForm({ ...form, usageLimit: e.target.value })} placeholder="No limit" /></label>
      <label className="discount-checkbox"><input type="checkbox" checked={form.allowDeliveryFee} onChange={e => setForm({ ...form, allowDeliveryFee: e.target.checked })} /> Include delivery fee in discount</label>
      <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Create discount"}</button>
    </form><section className="admin-panel"><h2>Discount list</h2>{discounts.length ? discounts.map(d => <article className="discount-list-item" key={d._id}><div><strong>{d.name}</strong><span>{d.type === "PERCENTAGE" ? `${d.value}%` : `KES ${d.value}`} · {d.active ? "Active" : "Inactive"}</span><small>{new Date(d.startsAt).toLocaleDateString()} – {new Date(d.expiresAt).toLocaleDateString()} · Used {d.usageCount}{d.usageLimit ? ` / ${d.usageLimit}` : ""}</small></div><button className="btn btn-secondary" onClick={() => toggle(d)}>{d.active ? "Deactivate" : "Activate"}</button></article>) : <p>No discounts created yet.</p>}</section></div>
  </div>;
}
