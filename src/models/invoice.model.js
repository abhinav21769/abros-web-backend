const mongoose = require("mongoose");

// H-3 FIX: what the stock looked like when this line was billed. A cancellation
// restores from this snapshot instead of guessing batch cost from the sale price.
const batchSnapshotSchema = new mongoose.Schema(
  {
    rate: { type: Number, min: 0 },
    ptr: { type: Number, min: 0 },
    mrp: { type: Number, min: 0 },
    expiryDate: { type: Date },
  },
  { _id: false },
);

// Where every unit of a sale line came from. FEFO can split one line across
// several batches (26 from one, 10 from another); restoring the line has to put
// each share back where it was taken, not pile it all onto the first batch.
const batchAllocationSchema = new mongoose.Schema(
  {
    batchNumber: { type: String, trim: true, required: true },
    quantity: { type: Number, min: 1, required: true },
    rate: { type: Number, min: 0 },
    ptr: { type: Number, min: 0 },
    mrp: { type: Number, min: 0 },
    expiryDate: { type: Date },
  },
  { _id: false },
);

const invoiceItemSchema = new mongoose.Schema(
  {
    medicine: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Medicine",
      required: [true, "Medicine is required"],
    },
    medicineName: {
      type: String,
      required: [true, "Medicine name is required"],
      trim: true,
    },
    batchNumber: {
      type: String,
      trim: true,
    },
    expiryDate: {
      type: Date,
    },
    mrp: {
      type: Number,
      min: [0, "MRP cannot be negative"],
    },
    quantity: {
      type: Number,
      required: [true, "Quantity is required"],
      min: [1, "Quantity must be at least 1"],
    },
    free: {
      type: Number,
      default: 0,
      min: [0, "Free quantity cannot be negative"],
    },
    rate: {
      type: Number,
      required: [true, "Rate is required"],
      min: [0, "Rate cannot be negative"],
    },
    hsn: {
      type: String,
      trim: true,
    },
    discount: {
      type: Number,
      default: 0,
      min: [0, "Discount cannot be negative"],
      max: [100, "Discount cannot exceed 100"],
    },
    gstRate: {
      type: Number,
      default: 5,
      min: [0, "GST rate cannot be negative"],
      max: [100, "GST rate cannot exceed 100"],
    },
    amount: {
      type: Number,
      required: true,
      min: [0, "Amount cannot be negative"],
    },
    sourceBatch: {
      type: batchSnapshotSchema,
      default: undefined,
    },
    batchAllocations: {
      type: [batchAllocationSchema],
      default: undefined,
    },
  },
  { _id: false },
);

// Customer details as they were when the bill was issued.
const customerDetailsSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },
    address: { type: String, trim: true },
    contact: { type: String, trim: true },
    gstin: { type: String, trim: true, uppercase: true },
    dlNo: { type: String, trim: true, uppercase: true },
  },
  { _id: false },
);

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: [true, "Invoice number is required"],
      unique: true,
      trim: true,
      uppercase: true,
    },
    invoiceType: {
      type: String,
      enum: ["sale", "purchase"],
      default: "sale",
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required() {
        return this.invoiceType === "sale";
      },
    },
    customerDetails: {
      type: customerDetailsSchema,
      default: undefined,
    },
    supplier: {
      type: String,
      trim: true,
      required() {
        return this.invoiceType === "purchase";
      },
    },
    supplierAddress: {
      type: String,
      trim: true,
    },
    supplierContact: {
      type: String,
      trim: true,
    },
    supplierDlNo: {
      type: String,
      trim: true,
      uppercase: true,
    },
    supplierGstin: {
      type: String,
      trim: true,
      uppercase: true,
    },
    items: {
      type: [invoiceItemSchema],
      validate: {
        validator: (items) => items.length > 0,
        message: "At least one item is required",
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: [0, "Subtotal cannot be negative"],
    },
    total: {
      type: Number,
      required: true,
      min: [0, "Total cannot be negative"],
    },
    status: {
      type: String,
      enum: ["pending", "paid", "cancelled"],
      default: "pending",
    },
    paymentType: {
      type: String,
      enum: ["credit", "cash"],
      default: "credit",
    },
    invoiceDate: {
      type: Date,
      default: Date.now,
    },
    paidAt: {
      type: Date,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

invoiceSchema.index({ invoiceType: 1, invoiceDate: -1 });
invoiceSchema.index({ customer: 1, invoiceDate: -1 });
invoiceSchema.index({ status: 1 });

const Invoice = mongoose.model("Invoice", invoiceSchema);

module.exports = Invoice;
