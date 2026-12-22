import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";

const STATUS_LABELS = {
  PENDING: "New",
  ACCEPTED: "Accepted",
  SHOPPING: "Shopping",
  READY_FOR_DELIVERY: "Ready for delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
};

function statusOf(order) {
  return String(order?.status || "PENDING").toUpperCase();
}

function orderId(order) {
  return order?._id || order?.id || "";
}

function shortId(order) {
  return orderId(order).slice(-6).toUpperCase();
}

function customerName(order) {
  return (
    order?.userId?.name ||
    order?.customer?.name ||
    order?.user?.name ||
    order?.customerName ||
    "Customer"
  );
}

function amountOf(order) {
  return Number(
    order?.totalAmount ??
    order?.finalTotal ??
    order?.amount ??
    order?.deliveryFee ??
    0
  );
}

function dateOf(order) {
  if (!order?.createdAt) return "Date unavailable";
  const date = new Date(order.createdAt);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-KE", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export default function AdminDashboard() {
  const [dashboard, setDashboard] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    setError("");
    try {
      const [dashboardData, ordersData] = await Promise.all([
        api("/api/admin/dashboard"),
        api("/api/orders/admin"),
      ]);
      setDashboard(dashboardData);
      setOrders(ordersData.orders || []);
    } catch (err) {
      setError(err.message || "Unable to load the dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const stats = useMemo(() => {
    const pending = orders.filter((o) => statusOf(o) === "PENDING");
    const inProgress = orders.filter((o) =>
      ["ACCEPTED", "SHOPPING"].includes(statusOf(o))
    );
    const ready = orders.filter(
      (o) => statusOf(o) === "READY_FOR_DELIVERY"
    );
    const completed = orders.filter(
      (o) => statusOf(o) === "COMPLETED"
    );

    return { pending, inProgress, ready, completed };
  }, [orders]);

  const recentOrders = useMemo(() => {
    return [...orders]
      .filter((o) =>
        ["PENDING", "ACCEPTED", "SHOPPING", "READY_FOR_DELIVERY"].includes(
          statusOf(o)
        )
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      )
      .slice(0, 8);
  }, [orders]);

  const pricing = dashboard?.pricing || {};

  if (loading) {
    return (
      <div className="page operator-dashboard-page">
        <div className="loading-card">
          <div className="spinner" />
          <p>Loading dashboard…</p>
        </div>
      </div>
    );
  }

  const cards = [
    {
      label: "New requests",
      count: stats.pending.length,
      description: "Waiting for acceptance",
      status: "PENDING",
    },
    {
      label: "In progress",
      count: stats.inProgress.length,
      description: "Accepted or being shopped",
      status: "ACCEPTED",
    },
    {
      label: "Ready for delivery",
      count: stats.ready.length,
      description: "Payment and delivery stage",
      status: "READY_FOR_DELIVERY",
    },
    {
      label: "Completed",
      count: stats.completed.length,
      description: "Successfully completed",
      status: "COMPLETED",
    },
  ];

  return (
    <div className="page operator-dashboard-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">NITUME / OPERATIONS</span>
          <h1>Dashboard</h1>
          <p className="page-description">
            Your orders at a glance. Open an order to handle everything in one place.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => loadDashboard(true)}
          disabled={refreshing}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
          <button
            type="button"
            className="alert-action"
            onClick={() => loadDashboard()}
          >
            Try again
          </button>
        </div>
      )}

      <section className="admin-dashboard-banner">
        <div>
          <span className="eyebrow">CURRENT DELIVERY FEE</span>
          <h2>KES {pricing.fee ?? "—"}</h2>
          <p>Pricing mode: <strong>{pricing.mode || "Unavailable"}</strong></p>
        </div>
        <Link to="/operator/settings" className="btn btn-secondary">
          Pricing & settings
        </Link>
      </section>

      <section className="admin-dashboard-stats">
        {cards.map((card) => (
          <Link
            key={card.status}
            to={`/operator/orders?status=${card.status}`}
            className="admin-dashboard-stat"
          >
            <div className="admin-dashboard-stat-value">{card.count}</div>
            <div className="admin-dashboard-stat-title">{card.label}</div>
            <p>{card.description}</p>
            <span className="admin-dashboard-stat-arrow">Open orders →</span>
          </Link>
        ))}
      </section>

      <section className="admin-dashboard-orders-card">
        <div className="operator-card-header">
          <div>
            <span className="eyebrow">ORDER QUEUE</span>
            <h2>Orders needing attention</h2>
          </div>
          <Link to="/operator/orders" className="card-link">
            View all orders →
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className="admin-dashboard-empty">
            <h3>All caught up</h3>
            <p>New and active orders will appear here.</p>
          </div>
        ) : (
          <div className="admin-dashboard-order-list">
            {recentOrders.map((order) => (
              <Link
                key={orderId(order)}
                to={`/operator/orders/${orderId(order)}`}
                className="admin-dashboard-order"
              >
                <div className="admin-dashboard-order-main">
                  <div className="admin-dashboard-order-top">
                    <span className="status-badge">
                      {STATUS_LABELS[statusOf(order)] || statusOf(order)}
                    </span>
                    <span className="admin-order-number">#{shortId(order)}</span>
                  </div>
                  <h3>{customerName(order)}</h3>
                  <p>{order.deliveryLocation || "Delivery location not provided"}</p>
                  <small>{dateOf(order)}</small>
                </div>
                <div className="admin-dashboard-order-side">
                  <strong>KES {amountOf(order).toLocaleString("en-KE")}</strong>
                  <span>Open →</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="admin-dashboard-actions">
        <Link to="/operator/orders" className="btn btn-primary">
          Manage all orders
        </Link>
        <Link to="/operator/discounts" className="btn btn-secondary">
          Manage discounts
        </Link>
        <Link to="/" className="btn btn-secondary">
          Customer site
        </Link>
      </section>
    </div>
  );
}
