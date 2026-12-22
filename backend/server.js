import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import mpesaRoutes from "./routes/mpesa.js";

import { requireAuth, requireAdmin } from "./middleware/auth.js";
import User from "./models/User.js";
import { connectDB } from "./config/database.js";
import Order from "./models/Order.js";
import Settings from "./models/Settings.js";
import { getCurrentPricing } from "./services/pricing.js";
import notificationRoutes from "./routes/notifications.js";
import { createNotification } from "./services/notifications.js";
import Discount from "./models/Discount.js";
import { canCompleteDelivery, getOrderAmountDue, isAlternativePaymentAwaitingReview, validateAlternativePaymentAmount } from "./services/paymentVerification.js";

await connectDB();

const app = express();

app.use(
cors({
origin: true,
credentials: true,
})
);

app.use(express.json());
app.use("/api", mpesaRoutes);

/* =========================
NOTIFICATIONS
========================= */

app.use("/api/notifications", notificationRoutes);

/* =========================
BASIC / HEALTH
========================= */

app.get("/", (req, res) => {
res.json({
name: "NITUME API",
status: "running",
});
});

app.get("/api/health", (req, res) => {
res.json({
success: true,
message: "Backend is healthy",
});
});

/* =========================
AUTH / PROFILE
========================= */

app.get("/api/auth/me", requireAuth, async (req, res) => {
res.json({
user: req.user,
});
});

app.patch("/api/auth/profile", requireAuth, async (req, res) => {
try {
const { name, phone } = req.body;

if (typeof name === "string" && name.trim()) {
  req.user.name = name.trim();
}

if (typeof phone === "string") {
  req.user.phone = phone.trim();
}

await req.user.save();

res.json({
  success: true,
  user: {
    id: req.user._id,
    firebaseUid: req.user.firebaseUid,
    name: req.user.name,
    email: req.user.email,
    phone: req.user.phone,
    role: req.user.role,
  },
});


} catch (error) {
console.error("Profile update error:", error);

res.status(500).json({
  success: false,
  error: "Failed to update profile.",
});


}
});

/* =========================
FCM TOKEN REGISTRATION
========================= */



/* =========================
PRICING
========================= */

app.get("/api/pricing/current", async (req, res) => {
try {
let settings = await Settings.findOne();


if (!settings) {
  settings = await Settings.create({});
}

const pricing = getCurrentPricing(settings.weatherMode);

return res.json(pricing);


} catch (error) {
console.error("Pricing error:", error);

return res.status(500).json({
  success: false,
  error: "Failed to get current pricing.",
});

app.get("/api/payment/instructions", requireAuth, (_req, res) => res.json({ success: true, directPaymentConfigured: Boolean(process.env.NITUME_PAYMENT_NUMBER), paymentNumber: process.env.NITUME_PAYMENT_NUMBER || null }));


}
});

/* =========================
CUSTOMER: CREATE ORDER
========================= */

app.post("/api/orders", requireAuth, async (req, res) => {
try {
const { items, pickupLocation, deliveryLocation, notes } =
req.body;


if (
  typeof items !== "string" ||
  !items.trim() ||
  typeof deliveryLocation !== "string" ||
  !deliveryLocation.trim()
) {
  return res.status(400).json({
    success: false,
    error: "Items and delivery location are required.",
  });
}

const activeOrder = await Order.findOne({
  customer: req.user._id,
  status: {
    $in: [
      "PENDING",
      "ACCEPTED",
      "SHOPPING",
      "READY_FOR_DELIVERY",
    ],
  },
});

if (activeOrder) {
  return res.status(409).json({
    success: false,
    error:
      "You already have an active order. Please wait until it is completed or cancelled before placing another.",
    orderId: String(activeOrder._id),
    orderStatus: activeOrder.status,
  });
}


let settings = await Settings.findOne();

if (!settings) {
  settings = await Settings.create({});
}

if (!settings.acceptingRequests) {
  return res.status(400).json({
    success: false,
    error: "Requests are currently paused.",
  });
}

const pricing = getCurrentPricing(settings.weatherMode);

if (!pricing.available) {
  return res.status(400).json({
    success: false,
    error: "Delivery service is currently closed.",
  });
}

const order = await Order.create({
  customer: req.user._id,
  items: items.trim(),
  pickupLocation:
    typeof pickupLocation === "string"
      ? pickupLocation.trim()
      : "",
  deliveryLocation: deliveryLocation.trim(),
  notes: typeof notes === "string" ? notes.trim() : "",
  deliveryFee: pricing.fee,
  pricingMode: pricing.mode,
  pricingRule: pricing.rule,
  status: "PENDING",
  activity: [{ type: "ORDER_CREATED", label: "Order created", at: new Date(), actor: req.user._id }],
});

try {
  await createNotification({
    userId: req.user._id,
    title: "Request received",
    message: `Your delivery request #${String(order._id).slice(-6)} was submitted and is waiting for review.`,
    type: "ORDER_CREATED",
    orderId: order._id,
    data: { status: order.status },
  });
  await Order.updateOne({ _id: order._id }, { $push: { activity: { type: "CUSTOMER_NOTIFIED", label: "Customer notified that the order was received", at: new Date() } } });
} catch (notificationError) {
  console.error("Failed to notify customer about order:", notificationError.message);
}

try {
  const admins = await User.find({ role: "ADMIN" }).select("_id");

  await Promise.allSettled(
    admins.map((admin) =>
      createNotification({
        userId: admin._id,
        title: "New order received",
        message: `A new delivery request #${String(order._id).slice(-6)} is waiting for review.`,
        type: "ORDER_CREATED",
        orderId: order._id,
        data: {
          status: order.status,
        },
      })
    )
  );
} catch (notificationError) {
  // A notification failure must never cancel a successfully created order.
  console.error(
    "Failed to notify admins about the new order:",
    notificationError.message
  );
}

return res.status(201).json({
  success: true,
  message: "Order submitted successfully.",
  order,
});


} catch (error) {
console.error("Create order error:", error);

return res.status(500).json({
  success: false,
  error: "Failed to create order.",
});

}
});

/* =========================
CUSTOMER: LIST ORDERS
Cancelled orders are hidden.
Admins can still see them.
========================= */

app.get("/api/orders", requireAuth, async (req, res) => {
try {
const orders = await Order.find({
customer: req.user._id,
status: { $nin: ["CANCELLED", "REJECTED"] },
}).sort({ createdAt: -1 });


return res.json({
  success: true,
  orders,
});


} catch (error) {
console.error("Get customer orders error:", error);


return res.status(500).json({
  success: false,
  error: "Failed to load orders.",
});


}
});


/* =========================
   CUSTOMER: EDIT PENDING ORDER
========================= */

app.patch("/api/orders/:id", requireAuth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        error: "Invalid order ID.",
      });
    }

    const allowedFields = [
      "items",
      "pickupLocation",
      "deliveryLocation",
      "notes",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        if (
          typeof req.body[field] !== "string" ||
          (field === "items" && !req.body[field].trim()) ||
          (field === "deliveryLocation" && !req.body[field].trim())
        ) {
          return res.status(400).json({
            success: false,
            error: `Invalid value for ${field}.`,
          });
        }

        updates[field] = req.body[field].trim();
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        error: "Provide at least one field to update.",
      });
    }

    const order = await Order.findOneAndUpdate(
      {
        _id: req.params.id,
        customer: req.user._id,
        status: "PENDING",
      },
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!order) {
      const existing = await Order.findOne({
        _id: req.params.id,
        customer: req.user._id,
      });

      if (!existing) {
        return res.status(404).json({
          success: false,
          error: "Order not found.",
        });
      }

      return res.status(409).json({
        success: false,
        error:
          "Only pending orders can be edited. This order may already have been approved.",
      });
    }

    return res.json({
      success: true,
      message: "Order updated successfully.",
      order,
    });
  } catch (error) {
    console.error("Edit order error:", error);

    return res.status(500).json({
      success: false,
      error: "Failed to update order.",
    });
  }
});


/* =========================
CUSTOMER: CANCEL ORDER
Only pending orders can be
cancelled by their owner.
========================= */

app.post(
"/api/orders/:id/cancel",
requireAuth,
async (req, res) => {
try {
if (!mongoose.isValidObjectId(req.params.id)) {
return res.status(400).json({
success: false,
error: "Invalid order ID.",
});
}


  const order = await Order.findOneAndUpdate(
    {
      _id: req.params.id,
      customer: req.user._id,
      status: "PENDING",
    },
    {
      $set: { status: "CANCELLED" },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!order) {
    const existingOrder = await Order.findOne({
      _id: req.params.id,
      customer: req.user._id,
    });

    if (!existingOrder) {
      return res.status(404).json({
        success: false,
        error: "Order not found.",
      });
    }

    return res.status(409).json({
      success: false,
      error:
        existingOrder.status === "CANCELLED"
          ? "This order has already been cancelled."
          : existingOrder.status === "REJECTED"
            ? "This order has already been rejected."
            : "Only pending orders can be cancelled.",
    });
  }

  // Best-effort notification; cancellation remains successful
  // even if notification delivery fails.
  try {
    await createNotification({
      userId: req.user._id,
      title: "Order cancelled",
      message: "Your delivery request has been cancelled.",
      type: "CANCELLED",
      orderId: order._id,
      data: {
        status: "CANCELLED",
        previousStatus: "PENDING",
      },
    });
    const admins = await User.find({ role: "ADMIN" }).select("_id");
    await Promise.allSettled(admins.map((admin) => createNotification({ userId: admin._id, title: "Customer cancelled an order", message: `Order #${String(order._id).slice(-6)} was cancelled by the customer.`, type: "CANCELLED", orderId: order._id })));
  } catch (notificationError) {
    console.error(
      "Customer cancellation notification error:",
      notificationError.message
    );
  }

  order.activity.push({ type: "ORDER_CANCELLED", label: "Order cancelled by customer", at: new Date(), actor: req.user._id });
  await order.save();

  return res.json({
    success: true,
    message: "Order cancelled successfully.",
    order,
  });
} catch (error) {
  console.error("Customer cancel order error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to cancel order.",
  });
}


}
);


/* =========================
   LEGACY MANUAL PAYMENT ROUTES
   Payment confirmation is now
   handled only by verified M-Pesa callbacks.
========================= */

app.patch(
  "/api/orders/:id/payment-submitted",
  requireAuth,
  async (req, res) => {
    return res.status(410).json({
      success: false,
      error: "Manual payment submission is no longer supported. Please use M-Pesa STK Push.",
    });
  }
);

app.patch(
  "/api/orders/:id/payment-confirmation",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    return res.status(410).json({
      success: false,
      error: "Manual payment confirmation is disabled. Only a verified M-Pesa callback can confirm payment.",
    });
  }
);

// Alternative payments are submissions only until an authorized admin reviews them.
app.post("/api/orders/:id/payment-evidence", requireAuth, async (req, res) => {
  try {
    const { method, reference } = req.body;
    if (!mongoose.isValidObjectId(req.params.id) || !["CASH", "DIRECT_PAYMENT"].includes(method)) return res.status(400).json({ success: false, error: "Choose cash or direct payment." });
    const order = await Order.findOne({ _id: req.params.id, customer: req.user._id, status: "READY_FOR_DELIVERY", paymentStatus: "UNPAID", paymentRequestInProgress: { $ne: true }, activeMpesaPayment: null });
    if (!order || !Number.isSafeInteger(order.totalAmount) || order.totalAmount < 1) return res.status(409).json({ success: false, error: "This order is not ready for payment." });
    if (method === "DIRECT_PAYMENT" && !process.env.NITUME_PAYMENT_NUMBER) return res.status(503).json({ success: false, error: "Direct payment instructions are not configured. Please choose cash or contact support." });
    if (method === "DIRECT_PAYMENT" && (typeof reference !== "string" || !reference.trim())) return res.status(400).json({ success: false, error: "Enter the transaction reference to submit payment evidence." });
    order.paymentMethod = method;
    order.paymentEvidence.reference = method === "DIRECT_PAYMENT" ? reference.trim().slice(0, 120) : "";
    order.paymentEvidence.submittedAt = new Date(); order.paymentEvidence.reviewedAt = null; order.paymentEvidence.reviewedBy = null; order.paymentEvidence.reviewNote = ""; order.paymentEvidence.amountReceived = null;
    order.paymentEvidence.audit.push({ action: "SUBMITTED", method, reference: order.paymentEvidence.reference, at: new Date(), user: req.user._id, amountDue: order.totalAmount });
    order.activity.push({ type: "PAYMENT_SUBMITTED", label: `${method === "CASH" ? "Cash payment" : "Direct payment"} submitted`, at: new Date(), actor: req.user._id });
    await order.save();
    const admins = await User.find({ role: "ADMIN" }).select("_id");
    await Promise.allSettled(admins.map((admin) => createNotification({ userId: admin._id, title: "Payment awaiting verification", message: `Order #${String(order._id).slice(-6)} has a ${method === "CASH" ? "cash payment" : "payment reference"} to review.`, type: "PAYMENT_SUBMITTED", orderId: order._id })));
    return res.json({ success: true, message: "Payment details submitted. Payment remains unconfirmed until an administrator verifies it.", order, paymentInstructions: method === "DIRECT_PAYMENT" ? { number: process.env.NITUME_PAYMENT_NUMBER } : undefined });
  } catch (error) { console.error("Payment evidence error:", error); return res.status(500).json({ success: false, error: "Unable to submit payment details." }); }
});

app.patch("/api/admin/orders/:id/payment-review", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { decision, amountReceived, note } = req.body;
    if (!mongoose.isValidObjectId(req.params.id) || !["CONFIRM", "REJECT", "CLARIFY"].includes(decision)) return res.status(400).json({ success: false, error: "Invalid payment review." });
    const order = await Order.findById(req.params.id);
    const cashCanBeConfirmed = Boolean(
      order &&
      decision === "CONFIRM" &&
      order.paymentMethod === "CASH" &&
      order.status === "READY_FOR_DELIVERY" &&
      order.paymentStatus === "UNPAID" &&
      !order.paymentRequestInProgress &&
      !order.activeMpesaPayment
    );

    if (!cashCanBeConfirmed && !isAlternativePaymentAwaitingReview(order)) return res.status(409).json({ success: false, error: "No alternative payment is awaiting review. An M-Pesa payment may be active." });
    const amountDue = getOrderAmountDue(order);
    if (amountDue === null) return res.status(409).json({ success: false, error: "The saved order total is invalid. Refresh the order before reviewing payment." });
    if (order.paymentMethod === "DIRECT_PAYMENT" && !order.paymentEvidence.reference?.trim()) return res.status(409).json({ success: false, error: "Direct payment evidence must include a transaction reference." });
    const latestEvidenceEvent = order.paymentEvidence.audit?.at(-1);
    if (decision === "CONFIRM" && latestEvidenceEvent?.action === "REJECT") return res.status(409).json({ success: false, error: "The rejected evidence must be resubmitted before it can be confirmed." });
    if (decision === "CONFIRM") {
      const amountValidation = validateAlternativePaymentAmount(order, amountReceived);
      if (!amountValidation.valid) return res.status(400).json({ success: false, error: amountValidation.error });
    }
    const now = new Date();
    const reviewNote = typeof note === "string" ? note.trim().slice(0, 500) : "";
    const confirmed = decision === "CONFIRM";
    const reviewEvent = { action: decision, method: order.paymentMethod, reference: order.paymentEvidence.reference, amount: confirmed ? Number(amountReceived) : null, note: reviewNote, at: now, admin: req.user._id };
    const activityEvent = { type: confirmed ? "PAYMENT_CONFIRMED" : decision === "REJECT" ? "PAYMENT_REJECTED" : "PAYMENT_CLARIFICATION", label: confirmed ? `${order.paymentMethod} payment confirmed` : decision === "REJECT" ? "Payment evidence rejected" : "Payment clarification requested", at: now, actor: req.user._id, amount: confirmed ? Number(amountReceived) : undefined };
    const update = {
      $set: { "paymentEvidence.reviewedAt": now, "paymentEvidence.reviewedBy": req.user._id, "paymentEvidence.reviewNote": reviewNote, "paymentEvidence.amountReceived": confirmed ? Number(amountReceived) : null },
      $push: { "paymentEvidence.audit": reviewEvent, activity: activityEvent },
    };
    if (confirmed) Object.assign(update.$set, { paymentStatus: "CONFIRMED", paymentConfirmedAt: now, paymentConfirmedBy: req.user._id });
    const reviewedOrder = await Order.findOneAndUpdate({ _id: order._id, status: "READY_FOR_DELIVERY", paymentStatus: "UNPAID", paymentMethod: order.paymentMethod, totalAmount: order.totalAmount, ...(cashCanBeConfirmed ? {} : { "paymentEvidence.submittedAt": order.paymentEvidence.submittedAt }), paymentRequestInProgress: { $ne: true }, activeMpesaPayment: null }, update, { new: true, runValidators: true });
    if (!reviewedOrder) return res.status(409).json({ success: false, error: "The order or payment changed while it was being reviewed. Refresh and try again." });
    await createNotification({ userId: reviewedOrder.customer, title: confirmed ? "Payment confirmed" : "Payment submission update", message: confirmed ? `Your payment of KES ${reviewedOrder.totalAmount} was confirmed.` : decision === "REJECT" ? `Your payment submission was not verified.${reviewNote ? ` ${reviewNote}` : ""}` : `The administrator needs clarification.${reviewNote ? ` ${reviewNote}` : ""}`, type: confirmed ? "PAYMENT_CONFIRMED" : "PAYMENT_SUBMITTED", orderId: reviewedOrder._id });
    await Order.updateOne({ _id: reviewedOrder._id }, { $push: { activity: { type: "CUSTOMER_NOTIFIED", label: `Customer notified about payment ${decision.toLowerCase()}`, at: new Date(), actor: req.user._id } } });
    return res.json({ success: true, order: reviewedOrder });
  } catch (error) { console.error("Payment review error:", error); return res.status(500).json({ success: false, error: "Unable to review payment." }); }
});


/* =========================
   CUSTOMER: COMPLETE ORDER
   Requires delivery + confirmed payment
========================= */

app.patch(
  "/api/orders/:id/complete",
  requireAuth,
  async (req, res) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
          success: false,
          error: "Invalid order ID.",
        });
      }

      const order = await Order.findOneAndUpdate(
        {
          _id: req.params.id,
          customer: req.user._id,
          status: "READY_FOR_DELIVERY",
          paymentStatus: "CONFIRMED",
        },
        {
          $set: {
            status: "COMPLETED",
            completedAt: new Date(),
          },
        },
        { new: true, runValidators: true }
      );

      if (!order) {
        const existing = await Order.findOne({
          _id: req.params.id,
          customer: req.user._id,
        });

        if (!existing) {
          return res.status(404).json({
            success: false,
            error: "Order not found.",
          });
        }

        return res.status(409).json({
          success: false,
          error:
            existing.status === "COMPLETED"
              ? "This order is already completed."
              : existing.paymentStatus !== "CONFIRMED"
                ? "Payment must be confirmed by the admin before completing this order."
                : "Only orders that are ready for delivery can be completed.",
        });
      }

      const admins = await User.find({ role: "ADMIN" }).select("_id");

      await Promise.allSettled(
        admins.map((admin) =>
          createNotification({
            userId: admin._id,
            title: "Order completed",
            message: `Customer confirmed completion of order #${String(order._id).slice(-6)}.`,
            type: "DELIVERED",
            orderId: order._id,
            data: { status: order.status },
          })
        )
      );

      return res.json({
        success: true,
        message: "Order completed successfully.",
        order,
      });
    } catch (error) {
      console.error("Customer order completion error:", error);

      return res.status(500).json({
        success: false,
        error: "Failed to complete order.",
      });
    }
  }
);

/* =========================
ADMIN DASHBOARD
========================= */

app.get(
"/api/admin/dashboard",
requireAuth,
requireAdmin,
async (req, res) => {
try {
let settings = await Settings.findOne();


  if (!settings) {
    settings = await Settings.create({});
  }

  const incomingCount = await Order.countDocuments({
    status: "PENDING",
  });

  const activeCount = await Order.countDocuments({
    status: {
      $in: ["ACCEPTED", "SHOPPING", "READY_FOR_DELIVERY"],
    },
  });

  const readyCount = await Order.countDocuments({ status: "READY_FOR_DELIVERY" });
  const completedCount = await Order.countDocuments({ status: "COMPLETED" });
  const pendingPayments = await Order.countDocuments({ status: "READY_FOR_DELIVERY", paymentStatus: "UNPAID" });
  const paymentsAwaitingVerification = await Order.countDocuments({ paymentStatus: "UNPAID", paymentMethod: { $in: ["CASH", "DIRECT_PAYMENT"] }, "paymentEvidence.submittedAt": { $ne: null } });
  const activeDiscountCount = await Discount.countDocuments({ active: true, startsAt: { $lte: new Date() }, expiresAt: { $gt: new Date() }, $or: [{ usageLimit: null }, { $expr: { $lt: ["$usageCount", "$usageLimit"] } }] });

  const pricing = getCurrentPricing(settings.weatherMode);

  return res.json({
    success: true,
    incomingCount,
    activeCount,
    readyCount,
    completedCount,
    pendingPayments,
    paymentsAwaitingVerification,
    activeDiscountCount,
    pricing,
    settings,
  });
} catch (error) {
  console.error("Admin dashboard error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to load admin dashboard.",
  });
}
}
);

/* =========================
ADMIN: LIST ALL ORDERS
Keep this before /api/orders/:id.
========================= */

app.get(
"/api/orders/admin",
requireAuth,
requireAdmin,
async (req, res) => {
try {
const orders = await Order.find()
.populate("customer", "name email phone")
.sort({ createdAt: -1 });


  return res.json({
    success: true,
    orders,
  });
} catch (error) {
  console.error("Admin orders error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to load orders.",
  });
}


}
);

/* =========================
ADMIN: ORDER DETAILS
========================= */

app.get(
"/api/admin/orders/:id",
requireAuth,
requireAdmin,
async (req, res) => {
try {
if (!mongoose.isValidObjectId(req.params.id)) {
return res.status(400).json({
success: false,
error: "Invalid order ID.",
});
}


const [order, orders] = await Promise.all([
  Order.findById(req.params.id).populate("customer", "name email phone"),
  Order.find({}).populate("customer", "name email phone").sort({ createdAt: -1 }),
]);

if (!order) {
  return res.status(404).json({ success: false, error: "Order not found." });
}

return res.json({
  success: true,
  order,
  // Retain the previous array response while exposing the requested detail object.
  orders,
});

} catch (error) {
  console.error("Get admin order error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to load order.",
  });
}


}
);

/* =========================
ADMIN: UPDATE ORDER STATUS

PENDING -> ACCEPTED, CANCELLED, REJECTED
ACCEPTED -> SHOPPING, CANCELLED
SHOPPING -> READY_FOR_DELIVERY, CANCELLED
READY_FOR_DELIVERY -> COMPLETED, CANCELLED

Terminal states cannot be changed.
Atomic updates prevent duplicate decisions.
========================= */

app.patch(
"/api/orders/:id/status",
requireAuth,
requireAdmin,
async (req, res) => {
try {
if (!mongoose.isValidObjectId(req.params.id)) {
return res.status(400).json({
success: false,
error: "Invalid order ID.",
});
}

  const { status } = req.body;

  const allowedTransitions = {
    PENDING: ["ACCEPTED", "CANCELLED", "REJECTED"],
    ACCEPTED: ["SHOPPING", "CANCELLED"],
    SHOPPING: ["READY_FOR_DELIVERY", "CANCELLED"],
    READY_FOR_DELIVERY: ["COMPLETED", "CANCELLED"],
    COMPLETED: [],
    CANCELLED: [],
    REJECTED: [],
  };

  const validStatuses = Object.keys(allowedTransitions);

  if (
    typeof status !== "string" ||
    !validStatuses.includes(status)
  ) {
    return res.status(400).json({
      success: false,
      error: "Invalid order status.",
    });
  }

  const existingOrder = await Order.findById(req.params.id);

  if (!existingOrder) {
    return res.status(404).json({
      success: false,
      error: "Order not found.",
    });
  }

  const previousStatus = existingOrder.status;
  const permitted = allowedTransitions[previousStatus] || [];

  if (!permitted.includes(status)) {
    return res.status(409).json({
      success: false,
      error:
        previousStatus === "PENDING"
          ? "This pending order has already received a decision, or that action is not allowed."
          : `Cannot change an order from ${previousStatus} to ${status}.`,
    });
  }

  if (status === "READY_FOR_DELIVERY") {
    const validShoppingCost =
      Number.isSafeInteger(existingOrder.shoppingCost) &&
      existingOrder.shoppingCost >= 0;

    const expectedTotal =
      existingOrder.shoppingCost + existingOrder.deliveryFee;

    const validTotal =
      Number.isSafeInteger(existingOrder.deliveryFee) &&
      existingOrder.deliveryFee >= 0 &&
      Number.isSafeInteger(existingOrder.totalAmount) &&
      existingOrder.totalAmount === expectedTotal - Number(existingOrder.discount?.amount || 0);

    if (!validShoppingCost || !validTotal) {
      return res.status(409).json({
        success: false,
        error: "Enter and save the actual shopping cost before marking this order ready for delivery.",
      });
    }

    if (
      existingOrder.paymentStatus !== "UNPAID" ||
      existingOrder.paymentRequestInProgress
    ) {
      return res.status(409).json({
        success: false,
        error: "This order has an active or completed payment. Refresh the order before changing its status.",
      });
    }
  }

  if (status === "COMPLETED" && !canCompleteDelivery(existingOrder)) {
    return res.status(409).json({ success: false, error: "Payment must be confirmed before completing delivery." });
  }

  // Compare-and-set: prevent concurrent status or amount changes.
  const statusUpdateFilter = {
    _id: req.params.id,
    status: previousStatus,
  };

  if (status === "READY_FOR_DELIVERY") {
    statusUpdateFilter.shoppingCost = existingOrder.shoppingCost;
    statusUpdateFilter.totalAmount = existingOrder.totalAmount;
    statusUpdateFilter.deliveryFee = existingOrder.deliveryFee;
    statusUpdateFilter.paymentStatus = "UNPAID";
    statusUpdateFilter.paymentRequestInProgress = { $ne: true };
  }

  const statusSet = { status };
  if (status === "COMPLETED") statusSet.completedAt = new Date();
  const order = await Order.findOneAndUpdate(
    statusUpdateFilter,
    {
      $set: statusSet,
    },
    {
      new: true,
      runValidators: true,
    }
  ).populate("customer", "name email phone");

  if (!order) {
    return res.status(409).json({
      success: false,
      error:
        "This order was updated by another request. Refresh and try again.",
    });
  }

  const notificationMessages = {
    ACCEPTED: {
      title: "Order accepted",
      message:
        "Your delivery request has been accepted and is being processed.",
      type: "ORDER_ACCEPTED",
    },
    SHOPPING: {
      title: "Shopping started",
      message: "We're now shopping for the items in your order.",
      type: "ORDER_UPDATED",
    },
    COMPLETED: {
      title: "Order delivered",
      message: "Your order has been delivered successfully.",
      type: "DELIVERED",
    },
    READY_FOR_DELIVERY: {
      title: "Your order is ready for delivery",
      message:
        "Your order is ready and will be delivered soon.",
      type: "READY_FOR_DELIVERY",
    },
    CANCELLED: {
      title: "Order cancelled",
      message: "Your delivery request has been cancelled.",
      type: "CANCELLED",
    },
    REJECTED: {
      title: "Order declined",
      message:
        "Unfortunately, your delivery request could not be accepted.",
      type: "ORDER_REJECTED",
    },
  };

  const notification = notificationMessages[status];

  order.activity.push({ type: `ORDER_${status}`, label: `Order ${status.toLowerCase().replaceAll("_", " ")}`, at: new Date(), actor: req.user._id });
  await order.save();

  if (notification) {
    try {
      await createNotification({
        userId: existingOrder.customer,
        title: notification.title,
        message: notification.message,
        type: notification.type,
        orderId: existingOrder._id,
        data: {
          status,
          previousStatus,
        },
      });
      await Order.updateOne({ _id: order._id }, { $push: { activity: { type: "CUSTOMER_NOTIFIED", label: `Customer notified: ${notification.title}`, at: new Date(), actor: req.user._id } } });
    } catch (notificationError) {
      console.error(
        "Order notification creation error:",
        notificationError.message
      );
    }
  }

  return res.json({
    success: true,
    message: `Order status updated to ${status}.`,
    order,
  });
} catch (error) {
  console.error("Update order status error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to update order status.",
  });
}

}
);

/* =========================
ADMIN SETTINGS
========================= */

app.patch(
"/api/admin/settings",
requireAuth,
requireAdmin,
async (req, res) => {
try {
let settings = await Settings.findOne();


  if (!settings) {
    settings = await Settings.create({});
  }

  if (typeof req.body.acceptingRequests === "boolean") {
    settings.acceptingRequests = req.body.acceptingRequests;
  }

  if (
    req.body.weatherMode === "NORMAL" ||
    req.body.weatherMode === "RAIN"
  ) {
    settings.weatherMode = req.body.weatherMode;
  }

  await settings.save();

  return res.json({
    success: true,
    settings,
  });
} catch (error) {
  console.error("Admin settings error:", error);

  return res.status(500).json({
    success: false,
    error: "Failed to update settings.",
  });
}

}
);

app.get("/api/admin/discounts", requireAuth, requireAdmin, async (_req, res) => {
  try { return res.json({ success: true, discounts: await Discount.find().sort({ createdAt: -1 }) }); }
  catch (error) { return res.status(500).json({ success: false, error: "Unable to load discounts." }); }
});

app.post("/api/admin/discounts", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name, description = "", type, value, startsAt, expiresAt, active = true, minOrderAmount = 0, maxDiscountAmount = null, usageLimit = null, allowDeliveryFee = false } = req.body;
    if (typeof name !== "string" || !name.trim() || !["PERCENTAGE", "FIXED"].includes(type) || !Number.isFinite(Number(value)) || Number(value) <= 0 || (type === "PERCENTAGE" && Number(value) > 100) || !Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(expiresAt)) || new Date(expiresAt) <= new Date(startsAt) || !Number.isFinite(Number(minOrderAmount)) || Number(minOrderAmount) < 0) return res.status(400).json({ success: false, error: "Enter a valid discount name, value and date range." });
    const discount = await Discount.create({ name, description, type, value: Number(value), startsAt, expiresAt, active: Boolean(active), minOrderAmount: Number(minOrderAmount), maxDiscountAmount: maxDiscountAmount == null || maxDiscountAmount === "" ? null : Number(maxDiscountAmount), usageLimit: usageLimit == null || usageLimit === "" ? null : Number(usageLimit), allowDeliveryFee: Boolean(allowDeliveryFee), audit: [{ action: "CREATED", admin: req.user._id, at: new Date() }] });
    return res.status(201).json({ success: true, discount });
  } catch (error) { console.error("Discount creation error:", error); return res.status(400).json({ success: false, error: "Unable to create discount." }); }
});

app.patch("/api/admin/discounts/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const discount = await Discount.findById(req.params.id);
    if (!discount) return res.status(404).json({ success: false, error: "Discount not found." });
    const changes = {};
    for (const field of ["active", "name", "description", "type", "value", "startsAt", "expiresAt", "minOrderAmount", "maxDiscountAmount", "usageLimit", "allowDeliveryFee"]) if (req.body[field] !== undefined) { changes[field] = req.body[field]; discount[field] = req.body[field]; }
    if (discount.type === "PERCENTAGE" && (discount.value <= 0 || discount.value > 100)) return res.status(400).json({ success: false, error: "Percentage discounts must be greater than 0 and at most 100%." });
    discount.audit.push({ action: "UPDATED", changes, admin: req.user._id, at: new Date() }); await discount.save(); return res.json({ success: true, discount });
  } catch (error) { console.error("Discount update error:", error); return res.status(400).json({ success: false, error: "Unable to update discount." }); }
});

/* =========================
CUSTOMER: ORDER DETAILS
Hide cancelled and rejected orders.
========================= */

app.get("/api/orders/:id", requireAuth, async (req, res) => {
try {
if (!mongoose.isValidObjectId(req.params.id)) {
return res.status(400).json({
success: false,
error: "Invalid order ID.",
});
}


const order = await Order.findOne({
  _id: req.params.id,
  customer: req.user._id,
  status: { $nin: ["CANCELLED", "REJECTED"] },
});

if (!order) {
  return res.status(404).json({
    success: false,
    error: "Order not found.",
  });
}

return res.json({
  success: true,
  order,
});


} catch (error) {
console.error("Get customer order error:", error);


return res.status(500).json({
  success: false,
  error: "Failed to get order.",
});


}
});

/* =========================
START SERVER
========================= */

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
console.log(`NITUME backend running on https://delivery-y1yc.onrender.com`);
});
