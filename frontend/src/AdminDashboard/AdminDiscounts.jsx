import { useEffect, useState } from "react";
import { api } from "../services/api";

const EMPTY_FORM = {
  name: "",
  type: "PERCENTAGE",
  value: "",
  startsAt: "",
  expiresAt: "",
};

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

export default function AdminDiscounts() {
  const [discounts, setDiscounts] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadDiscounts() {
    const data = await api("/api/admin/discounts");
    setDiscounts(data.discounts || []);
  }

  useEffect(() => {
    let mounted = true;

    api("/api/admin/discounts")
      .then((data) => {
        if (mounted) setDiscounts(data.discounts || []);
      })
      .catch((err) => {
        if (mounted) setError(err.message || "Unable to load discounts.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  async function createDiscount(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      await api("/api/admin/discounts", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          type: form.type,
          value: Number(form.value),
          startsAt: new Date(form.startsAt).toISOString(),
          expiresAt: new Date(form.expiresAt).toISOString(),
          minOrderAmount: 0,
        }),
      });

      setForm(EMPTY_FORM);
      await loadDiscounts();
      setMessage("Discount created. Eligible orders will receive it automatically.");
    } catch (err) {
      setError(err.message || "Could not create discount.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleDiscount(discount) {
    setError("");
    setMessage("");

    try {
      await api(`/api/admin/discounts/${discount._id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !discount.active }),
      });
      await loadDiscounts();
    } catch (err) {
      setError(err.message || "Could not update discount.");
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <span className="eyebrow">PROMOTIONS</span>
          <h1>Discounts</h1>
          <p className="page-description">
            Create a promotion. NITUME automatically applies the best eligible discount when an order is priced.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {message && <div className="alert alert-success" role="status">{message}</div>}

      <div className="admin-discounts-layout">
        <form className="admin-panel admin-discount-form" onSubmit={createDiscount}>
          <h2>New discount</h2>

          <label>
            Discount name
            <input
              required
              maxLength={80}
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="e.g. Christmas offer"
            />
          </label>

          <div className="discount-form-row">
            <label>
              Discount type
              <select
                value={form.type}
                onChange={(event) =>
                  setForm((current) => ({ ...current, type: event.target.value }))
                }
              >
                <option value="PERCENTAGE">Percentage</option>
                <option value="FIXED">Fixed KES</option>
              </select>
            </label>

            <label>
              {form.type === "PERCENTAGE" ? "Percentage (%)" : "Amount (KES)"}
              <input
                required
                type="number"
                min="1"
                step="1"
                max={form.type === "PERCENTAGE" ? "100" : undefined}
                value={form.value}
                onChange={(event) =>
                  setForm((current) => ({ ...current, value: event.target.value }))
                }
              />
            </label>
          </div>

          <label>
            Starts
            <input
              required
              type="datetime-local"
              value={form.startsAt}
              onChange={(event) =>
                setForm((current) => ({ ...current, startsAt: event.target.value }))
              }
            />
          </label>

          <label>
            Expires
            <input
              required
              type="datetime-local"
              min={form.startsAt || undefined}
              value={form.expiresAt}
              onChange={(event) =>
                setForm((current) => ({ ...current, expiresAt: event.target.value }))
              }
            />
          </label>

          <p className="form-help">
            Discounts apply to eligible shopping costs. Delivery fees remain separate.
          </p>

          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? "Creating…" : "Create discount"}
          </button>
        </form>

        <section className="admin-panel">
          <div className="operator-card-header">
            <div>
              <h2>Saved discounts</h2>
              <p>{discounts.length} promotion{discounts.length === 1 ? "" : "s"}</p>
            </div>
          </div>

          {loading ? (
            <p>Loading discounts…</p>
          ) : discounts.length === 0 ? (
            <p>No discounts yet. Create your first promotion.</p>
          ) : (
            <div className="discount-list">
              {discounts.map((discount) => (
                <article className="discount-list-item" key={discount._id}>
                  <div>
                    <strong>{discount.name}</strong>
                    <span>
                      {discount.type === "PERCENTAGE"
                        ? `${discount.value}% off`
                        : `KES ${discount.value} off`}
                    </span>
                    <small>
                      {formatDate(discount.startsAt)} – {formatDate(discount.expiresAt)}
                      {" · "}Used {discount.usageCount || 0}
                      {discount.usageLimit ? ` / ${discount.usageLimit}` : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => toggleDiscount(discount)}
                  >
                    {discount.active ? "Deactivate" : "Activate"}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
