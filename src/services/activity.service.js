const Activity = require("../models/activity.model");
const { containsText } = require("../utils/escapeRegex");
const { loadCustomerDetails } = require("./customerDetails.service");

const TELEGRAM_ACTOR = { name: "Telegram bot" };
const UNKNOWN_ACTOR = { name: "Unknown" };

const actorOf = (user) =>
  user ? { user: user._id, name: user.name || user.username } : UNKNOWN_ACTOR;

const billType = (bill) => (bill.invoiceType === "purchase" ? "purchase" : "sale");

const describeLine = (line) =>
  [
    `${line.medicineName}: ${line.quantity}`,
    line.free > 0 && `+ ${line.free} free`,
    `at ${line.rate}`,
    line.discount > 0 && `less ${line.discount}%`,
    `GST ${line.gstRate ?? 5}%`,
    line.batchNumber && `batch ${line.batchNumber}`,
  ]
    .filter(Boolean)
    .join(" ");

// What a person would call a change to a bill. Derived figures (subtotal, stock
// allocations) are left out: they only move when one of these does.
const BILL_FIELDS = {
  customer: (bill) => bill.customerDetails?.name,
  customerAddress: (bill) => bill.customerDetails?.address,
  customerContact: (bill) => bill.customerDetails?.contact,
  customerGstin: (bill) => bill.customerDetails?.gstin,
  customerDlNo: (bill) => bill.customerDetails?.dlNo,
  supplier: (bill) => bill.supplier,
  supplierAddress: (bill) => bill.supplierAddress,
  supplierContact: (bill) => bill.supplierContact,
  supplierGstin: (bill) => bill.supplierGstin,
  supplierDlNo: (bill) => bill.supplierDlNo,
  invoiceDate: (bill) => bill.invoiceDate,
  status: (bill) => bill.status,
  paymentType: (bill) => bill.paymentType,
  paidAt: (bill) => bill.paidAt,
  items: (bill) => bill.items.map(describeLine),
  total: (bill) => bill.total,
  notes: (bill) => bill.notes,
};

// Blank, missing and null all read as "nothing there".
const settle = (value) => (value === undefined || value === "" ? null : value);

const listChanges = (before, after, fields) =>
  Object.entries(fields).flatMap(([field, read]) => {
    const from = settle(read(before));
    const to = settle(read(after));
    return JSON.stringify(from) === JSON.stringify(to) ? [] : [{ field, from, to }];
  });

// `create` with a list is what lets Mongoose put the write in the transaction, so
// a bill can never change without its history entry.
const record = (entry, session) =>
  Activity.create([entry], session ? { session } : undefined);

const billEntry = (action, bill, actor) => ({
  subject: "bill",
  subjectId: bill._id,
  label: bill.invoiceNumber,
  billType: billType(bill),
  action,
  actor: actor || UNKNOWN_ACTOR,
});

const recordBillCreated = (bill, actor, session) =>
  record(billEntry("created", bill, actor), session);

/** `before` and `after` are plain copies of the bill. */
const recordBillUpdated = async (before, after, actor, session) => {
  const changes = listChanges(before, after, BILL_FIELDS);
  if (changes.length === 0) return;
  await record({ ...billEntry("updated", after, actor), changes }, session);
};

/** Keeps a full copy, since the bill itself is about to go. */
const recordBillDeleted = async (bill, actor, session) => {
  const snapshot = bill.toObject();
  // Older bills have no customer details of their own, and the customer may be
  // deleted later too.
  if (!snapshot.customerDetails && snapshot.customer) {
    const details = await loadCustomerDetails(snapshot.customer, session);
    if (details) snapshot.customerDetails = details;
  }
  await record({ ...billEntry("deleted", bill, actor), snapshot }, session);
};

const USER_FIELDS = {
  name: (user) => user.name,
  role: (user) => user.role,
  isActive: (user) => user.isActive,
};

const recordUserActivity = async (action, user, actor, before) => {
  const changes = before ? listChanges(before, user, USER_FIELDS) : undefined;
  if (changes?.length === 0) return;
  await record({
    subject: "user",
    subjectId: user._id,
    label: user.username,
    action,
    actor,
    changes,
  });
};

const listActivity = async ({ page, limit, subject, search }) => {
  const filter = {};
  if (["bill", "user"].includes(subject)) filter.subject = subject;
  if (search) {
    const text = containsText(search);
    filter.$or = [{ label: text }, { "actor.name": text }];
  }

  const [items, totalItems] = await Promise.all([
    Activity.find(filter)
      .select("-snapshot")
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Activity.countDocuments(filter),
  ]);
  return { items, totalItems };
};

const getActivity = (id) => Activity.findById(id).lean();

module.exports = {
  TELEGRAM_ACTOR,
  actorOf,
  getActivity,
  listActivity,
  recordBillCreated,
  recordBillDeleted,
  recordBillUpdated,
  recordUserActivity,
};
