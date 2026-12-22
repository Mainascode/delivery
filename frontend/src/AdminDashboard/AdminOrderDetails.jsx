import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../services/api";

const NEXT_STATUS = {
  PENDING: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["SHOPPING", "CANCELLED"],
  SHOPPING: ["READY_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_DELIVERY: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

const STAGES = [
  "PENDING",
  "ACCEPTED",
  "SHOPPING",
  "READY_FOR_DELIVERY",
  "COMPLETED",
];

const formatStatus = (value = "UNKNOWN") =>
  String(value).replaceAll("_", " ").toLowerCase()
    .replace(/\b\w/g, letter => letter.toUpperCase());

const money = value =>
  `KES ${Number(value || 0).toLocaleString("en-KE")}`;

const formatDate = value =>
  value
    ? new Date(value).toLocaleString("en-KE", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

const idOf = order => String(order?._id || order?.id || "");

function itemSummary(items) {
  if (!Array.isArray(items)) return items || "No items provided.";

  return items.map(item =>
    typeof item === "string"
      ? item
      : `${item?.quantity ? `${item.quantity} × ` : ""}${item?.name || item?.item || item?.description || "Item"}`
  ).join(", ");
}

function StatusPill({ status }) {
  return (
    <span className={`admin-status ${
      ["COMPLETED", "CONFIRMED"].includes(status)
        ? "completed"
        : ["REJECTED", "CANCELLED"].includes(status)
          ? "cancelled"
          : "active"
    }`}>
      {formatStatus(status)}
    </span>
  );
}

export default function AdminOrderDetails() {
  const { id } = useParams();

  const [order, setOrder] = useState(null);
  const [payment, setPayment] = useState(null);
  const [shoppingCost, setShoppingCost] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadWorkspace = useCallback(async () => {
    if (!id) return;

    try {
      const [detail, paymentData] = await Promise.all([
        api(`/api/admin/orders/${id}`),
        api(`/api/orders/${id}/payment`).catch(() => null),
      ]);

      const nextOrder = detail.order || null;

      setOrder(nextOrder);
      setShoppingCost(
        nextOrder?.shoppingCost == null
          ? ""
          : String(nextOrder.shoppingCost)
      );
      setPayment(paymentData?.payment || null);
      setError("");
    } catch (err) {
      setError(err.message || "Unable to load this order.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const previewShopping = Number(shoppingCost);

  const savedPriceValid =
    Number.isSafeInteger(order?.shoppingCost) &&
    Number.isSafeInteger(order?.totalAmount) &&
    order.totalAmount ===
      order.shoppingCost +
      Number(order.deliveryFee) -
      Number(order.discount?.amount || 0);

  const allowed = NEXT_STATUS[order?.status] || [];
  const stageIndex =
    order?.status === "CANCELLED" || order?.status === "REJECTED"
      ? -1
      : STAGES.indexOf(order?.status);

  const timeline = useMemo(() => {
    if (!order) return [];

    const events = [
      ...(Array.isArray(order.activity) ? order.activity : []),
    ];

    if (!events.some(e => e.type === "ORDER_CREATED") && order.createdAt) {
      events.push({
        type: "ORDER_CREATED",
        label: "Order created",
        at: order.createdAt,
      });
    }

    if (
      !events.some(e => e.type === "PRICE_SAVED") &&
      order.shoppingCostEnteredAt
    ) {
      events.push({
        type: "PRICE_SAVED",
        label: "Shopping cost saved",
        at: order.shoppingCostEnteredAt,
        actor: order.shoppingCostEnteredBy,
      });
    }

    if (
      !events.some(e => e.type === "PAYMENT_CONFIRMED") &&
      order.paymentConfirmedAt
    ) {
      events.push({
        type: "PAYMENT_CONFIRMED",
        label: `${formatStatus(order.paymentMethod || "Payment")} confirmed`,
        at: order.paymentConfirmedAt,
        actor: order.paymentConfirmedBy,
      });
    }

    if (
      !events.some(e => e.type === "ORDER_COMPLETED") &&
      order.completedAt
    ) {
      events.push({
        type: "ORDER_COMPLETED",
        label: "Delivery completed",
        at: order.completedAt,
      });
    }

    for (const event of order.paymentEvidence?.audit || []) {
      const auditType = {
        CONFIRM: "PAYMENT_CONFIRMED",
        REJECT: "PAYMENT_REJECTED",
        CLARIFY: "PAYMENT_CLARIFICATION",
      }[event.action] || `PAYMENT_${event.action}`;

      const alreadyRecorded = events.some(existing =>
        existing.type === auditType &&
        Math.abs(new Date(existing.at) - new Date(event.at)) < 2000
      );

      if (!alreadyRecorded) {
        events.push({
          type: auditType,
          label: `${formatStatus(event.method)} ${formatStatus(event.action).toLowerCase()}`,
          at: event.at,
          actor: event.admin || event.user,
          amount: event.amount,
        });
      }
    }

    return events
      .filter(event => event.at)
      .sort((a, b) => new Date(a.at) - new Date(b.at));
  }, [order]);

  async function runStatus(status) {
    if (!allowed.includes(status) || busy) return;

    const prompts = {
      REJECTED: "Reject this order? The customer will be notified.",
      CANCELLED: "Cancel this order? The customer will be notified.",
      COMPLETED: "Confirm this delivery is complete?",
    };

    if (prompts[status] && !window.confirm(prompts[status])) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await api(`/api/orders/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });

      setNotice(`Order updated to ${formatStatus(status)}.`);
      await loadWorkspace();
    } catch (err) {
      setError(err.message || "Unable to update order status.");
    } finally {
      setBusy(false);
    }
  }

  async function savePrice(event) {
    event.preventDefault();
    if (busy) return;

    if (
      !Number.isSafeInteger(previewShopping) ||
      previewShopping < 0
    ) {
      setError("Enter a whole number shopping cost in KES.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await api(`/api/orders/${id}/shopping-cost`, {
        method: "PATCH",
        body: JSON.stringify({ shoppingCost: previewShopping }),
      });

      setNotice("Price saved and customer notified.");
      await loadWorkspace();
    } catch (err) {
      setError(err.message || "Unable to save the order price.");
    } finally {
      setBusy(false);
    }
  }

  async function reviewPayment(decision) {
    if (busy) return;

    const prompt =
      decision === "CONFIRM"
        ? "Confirm that the exact amount due was received?"
        : "Send this payment review update to the customer?";

    if (!window.confirm(prompt)) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await api(`/api/admin/orders/${id}/payment-review`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          amountReceived: paymentAmount,
          note: paymentNote,
        }),
      });

      setNotice(
        decision === "CONFIRM"
          ? "Payment confirmed and customer notified."
          : "Payment review update sent to the customer."
      );

      setPaymentAmount("");
      setPaymentNote("");
      await loadWorkspace();
    } catch (err) {
      setError(err.message || "Payment review failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="page">
        <div className="admin-loading">
          <span className="spinner" />
          <p>Loading order workspace…</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="page">
        <div className="admin-empty">
          <h2>Order unavailable</h2>
          <p>{error || "This order could not be found."}</p>
          <Link to="/operator/orders" className="btn btn-primary">
            Back to orders
          </Link>
        </div>
      </div>
    );
  }

  const customer = order.customer || {};
  const paymentStatus = order.paymentStatus || "UNPAID";

  const canReviewAlternative =
    ["CASH", "DIRECT_PAYMENT"].includes(order.paymentMethod) &&
    order.status === "READY_FOR_DELIVERY" &&
    paymentStatus === "UNPAID" &&
    !order.paymentRequestInProgress &&
    !order.activeMpesaPayment &&
    (
      order.paymentMethod === "CASH" ||
      order.paymentEvidence?.submittedAt
    );

  return (
    <div className="page admin-order-details-page order-workspace">
      <header className="order-workspace-header">
        <div>
          <Link to="/operator/orders" className="admin-back-link">
            ← Back to orders
          </Link>
          <span className="eyebrow">ORDER WORKSPACE</span>
          <h1>#{idOf(order).slice(-6).toUpperCase()}</h1>
          <p>Created {formatDate(order.createdAt)}</p>
        </div>
        <StatusPill status={order.status} />
      </header>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && (
        <div className="nitume-feedback nitume-feedback-success" role="status">
          {notice}
        </div>
      )}

      <section className="workspace-stagebar" aria-label="Order workflow progress">
        {STAGES.map((stage, index) => (
          <div
            key={stage}
            className={`workspace-stage ${
              index === stageIndex ? "current" : ""
            } ${stageIndex > index ? "done" : ""}`}
          >
            <span>{index < stageIndex ? "✓" : index + 1}</span>
            <strong>{formatStatus(stage)}</strong>
          </div>
        ))}
        {stageIndex === -1 && (
          <strong className="workspace-terminal">
            {formatStatus(order.status)}
          </strong>
        )}
      </section>

      <div className="workspace-grid">
        <main className="workspace-main">
          <section className="admin-panel workspace-card">
            <div className="admin-panel-heading">
              <div>
                <span className="eyebrow">CUSTOMER &amp; REQUEST</span>
                <h2>Order details</h2>
              </div>
            </div>

            <div className="workspace-customer">
              <span className="customer-avatar large">
                {(customer.name || "C").charAt(0).toUpperCase()}
              </span>
              <div>
                <strong>{customer.name || "Customer"}</strong>
                <a href={customer.email ? `mailto:${customer.email}` : undefined}>
                  {customer.email || "Email unavailable"}
                </a>
                <a href={customer.phone ? `tel:${customer.phone}` : undefined}>
                  {customer.phone || "Phone unavailable"}
                </a>
              </div>
            </div>

            <div className="workspace-request-grid">
              <div>
                <span>ITEMS REQUESTED</span>
                <p>{itemSummary(order.items)}</p>
              </div>
              <div>
                <span>PICKUP / SHOP</span>
                <p>{order.pickupLocation || "Not provided"}</p>
              </div>
              <div>
                <span>DELIVERY LOCATION</span>
                <p>{order.deliveryLocation || "Not provided"}</p>
              </div>
              {order.notes && (
                <div>
                  <span>CUSTOMER INSTRUCTIONS</span>
                  <p>{order.notes}</p>
                </div>
              )}
            </div>
          </section>

          <section className="admin-panel workspace-card">
            <div className="admin-panel-heading">
              <div>
                <span className="eyebrow">ORDER PROCESSING</span>
                <h2>
                  {order.status === "PENDING"
                    ? "Review incoming order"
                    : order.status === "ACCEPTED"
                      ? "Begin order processing"
                      : order.status === "SHOPPING"
                        ? "Shopping and price"
                        : order.status === "READY_FOR_DELIVERY"
                          ? "Payment and delivery"
                          : "Order summary"}
                </h2>
              </div>
            </div>

            {order.status === "SHOPPING" ? (
              <form className="workspace-price-form" onSubmit={savePrice}>
                <label>
                  Actual shopping cost (KES)
                  <input
                    required
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={shoppingCost}
                    onChange={event => setShoppingCost(event.target.value)}
                  />
                </label>

                <p className="workspace-inline-hint">
                  Save the actual shopping cost. NITUME automatically applies
                  the best eligible active discount and calculates the final
                  amount, including the delivery fee.
                </p>

                <div className="workspace-price-breakdown">
                  <div>
                    <span>Shopping cost entered</span>
                    <strong>
                      {Number.isSafeInteger(previewShopping) && previewShopping >= 0
                        ? money(previewShopping)
                        : "Enter a valid amount"}
                    </strong>
                  </div>
                  <div>
                    <span>Delivery fee</span>
                    <strong>{money(order.deliveryFee)}</strong>
                  </div>
                  <div>
                    <span>Current saved discount</span>
                    <strong>− {money(order.discount?.amount)}</strong>
                  </div>
                  <div className="workspace-price-total">
                    <span>Current saved payable</span>
                    <strong>
                      {order.totalAmount == null
                        ? "Calculated when saved"
                        : money(order.totalAmount)}
                    </strong>
                  </div>
                </div>

                <button
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    !Number.isSafeInteger(previewShopping) ||
                    previewShopping < 0
                  }
                >
                  {busy
                    ? "Saving price…"
                    : order.shoppingCost == null
                      ? "Save price and notify customer"
                      : "Update price and notify customer"}
                </button>
              </form>
            ) : (
              <div className="workspace-price-breakdown">
                <div>
                  <span>Shopping cost</span>
                  <strong>
                    {order.shoppingCost == null
                      ? "Not entered"
                      : money(order.shoppingCost)}
                  </strong>
                </div>
                <div>
                  <span>Delivery fee</span>
                  <strong>{money(order.deliveryFee)}</strong>
                </div>
                <div>
                  <span>
                    Discount{order.discount?.name ? ` · ${order.discount.name}` : ""}
                  </span>
                  <strong>− {money(order.discount?.amount)}</strong>
                </div>
                <div className="workspace-price-total">
                  <span>Customer payable</span>
                  <strong>
                    {order.totalAmount == null
                      ? "Awaiting shopping cost"
                      : money(order.totalAmount)}
                  </strong>
                </div>
              </div>
            )}

            <div className="workspace-action-row">
              {order.status === "PENDING" && (
                <>
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => runStatus("ACCEPTED")}
                  >
                    Accept order
                  </button>
                  <button
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={() => runStatus("REJECTED")}
                  >
                    Reject order
                  </button>
                </>
              )}

              {order.status === "ACCEPTED" && (
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => runStatus("SHOPPING")}
                >
                  Start shopping
                </button>
              )}

              {order.status === "SHOPPING" && (
                <button
                  className="btn btn-primary"
                  disabled={busy || !savedPriceValid}
                  title={!savedPriceValid ? "Save a valid price before marking ready." : undefined}
                  onClick={() => runStatus("READY_FOR_DELIVERY")}
                >
                  Mark ready for delivery
                </button>
              )}

              {order.status === "READY_FOR_DELIVERY" && (
                <button
                  className="btn btn-primary"
                  disabled={busy || paymentStatus !== "CONFIRMED"}
                  title={
                    paymentStatus !== "CONFIRMED"
                      ? "Payment must be confirmed before completing delivery."
                      : undefined
                  }
                  onClick={() => runStatus("COMPLETED")}
                >
                  Complete delivery
                </button>
              )}

              {["PENDING", "ACCEPTED", "SHOPPING", "READY_FOR_DELIVERY"].includes(order.status) && (
                <button
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => runStatus("CANCELLED")}
                >
                  Cancel order
                </button>
              )}
            </div>
          </section>

          <section className="admin-panel workspace-card">
            <div className="admin-panel-heading">
              <div>
                <span className="eyebrow">PAYMENT</span>
                <h2>Payment verification</h2>
              </div>
              <StatusPill status={paymentStatus} />
            </div>

            <div className="workspace-payment-summary">
              <div>
                <span>AMOUNT PAYABLE</span>
                <strong>
                  {order.totalAmount == null ? "Not set" : money(order.totalAmount)}
                </strong>
              </div>
              <div>
                <span>PAYMENT METHOD</span>
                <strong>{formatStatus(order.paymentMethod || "Not selected")}</strong>
              </div>
              <div>
                <span>PAYMENT STATE</span>
                <strong>
                  {paymentStatus === "CONFIRMED"
                    ? "Confirmed"
                    : order.paymentEvidence?.submittedAt
                      ? "Awaiting verification"
                      : "Unpaid"}
                </strong>
              </div>
            </div>

            {order.paymentMethod === "MPESA" && (
              <div className="workspace-payment-evidence">
                <strong>M-Pesa STK Push</strong>
                <span>{formatStatus(payment?.status || paymentStatus)}</span>
                {payment?.receiptNumber && (
                  <span>Safaricom receipt: {payment.receiptNumber}</span>
                )}
                {payment?.resultDescription && <p>{payment.resultDescription}</p>}
                <small>
                  M-Pesa payments are confirmed only by a verified Safaricom
                  callback. Manual admin confirmation is disabled.
                </small>
              </div>
            )}

            {order.paymentMethod === "DIRECT_PAYMENT" && (
              <div className="workspace-payment-evidence">
                <strong>Direct payment evidence</strong>
                <span>
                  Reference: {order.paymentEvidence?.reference || "Not supplied"}
                </span>
              </div>
            )}

            {order.paymentMethod === "CASH" && (
              <div className="workspace-payment-evidence">
                <strong>Cash payment</strong>
                <span>
                  {order.paymentEvidence?.submittedAt
                    ? "Customer reports cash handed to an authorized operator."
                    : "Awaiting cash handover."}
                </span>
              </div>
            )}

            {canReviewAlternative && (
              <div className="workspace-review-form">
                <label>
                  Amount received (must exactly match amount due)
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={paymentAmount}
                    onChange={event => setPaymentAmount(event.target.value)}
                  />
                </label>

                <label>
                  Review note
                  <input
                    value={paymentNote}
                    onChange={event => setPaymentNote(event.target.value)}
                  />
                </label>

                <div className="workspace-action-row">
                  <button
                    className="btn btn-primary"
                    disabled={busy || paymentAmount.trim() === ""}
                    onClick={() => reviewPayment("CONFIRM")}
                  >
                    Confirm amount received
                  </button>

                  {order.paymentEvidence?.submittedAt && (
                    <>
                      <button
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={() => reviewPayment("REJECT")}
                      >
                        Reject evidence
                      </button>
                      <button
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={() => reviewPayment("CLARIFY")}
                      >
                        Request clarification
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {paymentStatus === "CONFIRMED" && (
              <p className="workspace-paid-note">
                Payment is confirmed.{" "}
                {order.paymentConfirmedAt
                  ? `Verified ${formatDate(order.paymentConfirmedAt)}.`
                  : ""}
              </p>
            )}

            {order.status === "READY_FOR_DELIVERY" && paymentStatus !== "CONFIRMED" && (
              <p className="workspace-inline-hint">
                Payment is not confirmed. Delivery completion remains disabled
                until payment is verified.
              </p>
            )}
          </section>

          <section className="admin-panel workspace-card">
            <div className="admin-panel-heading">
              <div>
                <span className="eyebrow">ACTIVITY</span>
                <h2>Order timeline</h2>
              </div>
            </div>

            {timeline.length ? (
              <ol className="workspace-timeline">
                {timeline.map((event, index) => (
                  <li key={`${event.type}-${event.at}-${index}`}>
                    <span className="workspace-timeline-dot" />
                    <div>
                      <strong>{event.label || formatStatus(event.type)}</strong>
                      <time>{formatDate(event.at)}</time>
                      {event.actor && (
                        <small>
                          Recorded actor: {String(event.actor).slice(-6).toUpperCase()}
                        </small>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="workspace-inline-hint">
                No order activity has been recorded yet.
              </p>
            )}
          </section>
        </main>
      </div>

      <footer className="admin-detail-footer">
        <Link to="/operator/orders" className="btn btn-secondary">
          ← Back to all orders
        </Link>
        <button
          className="btn btn-secondary"
          onClick={async () => {
            setLoading(true);
            await loadWorkspace();
          }}
          disabled={busy}
        >
          Refresh order
        </button>
      </footer>
    </div>
  );
}
