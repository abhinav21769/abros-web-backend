/**
 * Saves each customer's present name, address, contact, GSTIN and drug licence
 * onto their existing sale invoices, so later customer edits leave them alone.
 *
 * Only invoices with no saved details are touched, so it is safe to re-run. It
 * can only copy what the customer record says NOW: if a licence was already
 * changed, bills issued under the old one need correcting by hand.
 *
 * Usage:
 *   npm run backfill-customer-details -- --dry-run
 *   npm run backfill-customer-details
 */
require("dotenv").config();
const mongoose = require("mongoose");
const Customer = require("../src/models/customer.model");
const Invoice = require("../src/models/invoice.model");
const {
  freezeCustomerDetailsOnInvoices,
} = require("../src/services/customerDetails.service");

const PENDING_QUERY = {
  invoiceType: { $ne: "purchase" },
  customerDetails: null,
};

async function main() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set in .env");
    process.exit(1);
  }

  const dryRun = process.argv.includes("--dry-run");

  console.log(
    `Connecting to ${process.env.MONGO_URI.replace(/\/\/.*@/, "//<redacted>@")} ...`,
  );
  await mongoose.connect(process.env.MONGO_URI);

  const pending = await Invoice.countDocuments(PENDING_QUERY);
  const customerIds = await Invoice.distinct("customer", PENDING_QUERY);
  const customers = await Customer.find({ _id: { $in: customerIds } }).lean();
  console.log(
    `${pending} sale invoice(s) without saved customer details, across ${customers.length} existing customer(s).`,
  );

  if (dryRun) {
    console.log("Dry run only - nothing was written.");
  } else {
    let updated = 0;
    for (const customer of customers) {
      updated += await freezeCustomerDetailsOnInvoices(customer);
    }
    console.log(`Done. ${updated} invoice(s) updated.`);
  }

  const orphans = await Invoice.find({
    ...PENDING_QUERY,
    customer: { $nin: customers.map((customer) => customer._id) },
  })
    .select("invoiceNumber")
    .lean();
  if (orphans.length) {
    console.log(
      `${orphans.length} invoice(s) skipped because their customer was deleted: ${orphans
        .map((invoice) => invoice.invoiceNumber)
        .join(", ")}`,
    );
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("\nBackfill failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
