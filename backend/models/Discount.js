import mongoose from "mongoose";

const discountSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: "", trim: true, maxlength: 300 },
  type: { type: String, enum: ["PERCENTAGE", "FIXED"], required: true },
  value: { type: Number, required: true, min: 0 },
  startsAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
  minOrderAmount: { type: Number, default: 0, min: 0 },
  maxDiscountAmount: { type: Number, default: null, min: 0 },
  usageLimit: { type: Number, default: null, min: 1 },
  usageCount: { type: Number, default: 0, min: 0 },
  allowDeliveryFee: { type: Boolean, default: false },
  allowedCustomers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  audit: [{ type: mongoose.Schema.Types.Mixed }],
}, { timestamps: true });

export default mongoose.model("Discount", discountSchema);
