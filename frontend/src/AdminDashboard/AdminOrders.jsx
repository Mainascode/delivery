import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../services/api";

const FILTERS = [
  { value: "ALL", label: "All orders" },
  { value: "PENDING", label: "New" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "SHOPPING", label: "Shopping" },
  { value: "READY_FOR_DELIVERY", label: "Ready for delivery" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const LABELS = {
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

function idOf(order) {
  return order?._id || order?.id || "";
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

function customerOf(order) {
  return (
    order?.userId?.name ||
    order?.customer?.name ||
    order?.user?.name ||
    order?.customerName ||
    "Customer"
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
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedStatus = searchParams.get("status") || "ALL";
  const [search, setSearch] = useState("");

  async function loadOrders(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const data = await api("/api/orders/admin");
      setOrders(data.orders || []);
    } catch (err) {
      setError(err.message || "Unable to load orders.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadOrders();
  }, []);

  const visibleOrders = useMemo(() => {
    const query = search.trim().toLowerCase();

    return [...orders]
      .filter((order) =>
        selectedStatus === "ALL" || statusOf(order) === selectedStatus
      )
      .filter((order) => {
        if (!query) return true;
        return [
          customerOf(order),
          order?.deliveryLocation,
          order?.pickupLocation,
          idOf(order),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query));
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
      );
  }, [orders, selectedStatus, search]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <span className="eyebrow">NITUME / OPERATIONS</span>
          <h1>Orders</h1>
          <p className="page-description">
            Select an order to manage its status, shopping cost and payment.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => loadOrders(true)}
          disabled={refreshing}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div className="admin-order-list-controls">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer, location or order ID"
          aria-label="Search orders"
        />
        <select
          value={selectedStatus}
          onChange={(event) =>
            setSearchParams(
              event.target.value === "ALL" ? {} : { status: event.target.value }
            )
          }
          aria-label="Filter orders by status"
        >
          {FILTERS.map((filter) => (
            <option key={filter.value} value={filter.value}>
              {filter.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="loading-card">
          <div className="spinner" />
          <p>Loading orders…</p>
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="admin-dashboard-empty">
          <h3>No matching orders</h3>
          <p>Try another status filter or search term.</p>
        </div>
      ) : (
        <div className="admin-dashboard-orders-card">
          <div className="admin-dashboard-order-list">
            {visibleOrders.map((order) => {
              const id = idOf(order);
              const status = statusOf(order);

              return (
                <Link
                  key={id}
                  to={`/operator/orders/${id}`}
                  className="admin-dashboard-order"
                >
                  <div className="admin-dashboard-order-main">
                    <div className="admin-dashboard-order-top">
                      <span className="status-badge">
                        {LABELS[status] || status}
                      </span>
                      <span className="admin-order-number">
                        #{id.slice(-6).toUpperCase()}
                      </span>
                    </div>
                    <h3>{customerOf(order)}</h3>
                    <p>
                      {order.deliveryLocation || "Delivery location not provided"}
                    </p>
                    <small>{dateOf(order)}</small>
                  </div>
                  <div className="admin-dashboard-order-side">
                    <strong>KES {amountOf(order).toLocaleString("en-KE")}</strong>
                    <span>{order.paymentMethod || "Payment not selected"}</span>
                    <span>Open order →</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
