const Customer = require("../models/customer.model");
const Invoice = require("../models/invoice.model");

// The customer fields a bill prints. A sale invoice keeps its own copy, so a
// renewed drug licence or a new address never rewrites bills already issued.
const CUSTOMER_DETAIL_FIELDS = ["name", "address", "contact", "gstin", "dlNo"];
const CUSTOMER_POPULATE_FIELDS = CUSTOMER_DETAIL_FIELDS.join(" ");

const pickCustomerDetails = (customer) => {
  if (!customer) return null;

  const details = {};
  for (const field of CUSTOMER_DETAIL_FIELDS) {
    if (customer[field]) details[field] = customer[field];
  }
  return details;
};

const loadCustomerDetails = async (customerId, session) => {
  if (!customerId) return null;
  return pickCustomerDetails(
    await Customer.findById(customerId).session(session || null).lean(),
  );
};

/**
 * Plain copy of an invoice whose `customer` reads as it was when billed. Fields
 * the customer did not have then stay blank rather than showing today's value.
 * Bills with no saved copy fall back to the populated customer.
 */
const withBilledCustomer = (invoice) => {
  if (!invoice) return invoice;

  const plain =
    typeof invoice.toObject === "function" ? invoice.toObject() : { ...invoice };
  const { customerDetails, ...rest } = plain;
  if (!customerDetails) return rest;

  return {
    ...rest,
    customer: {
      ...(rest.customer?._id ? { _id: rest.customer._id } : {}),
      ...pickCustomerDetails(customerDetails),
    },
  };
};

/**
 * Saves the customer's present details onto their sale bills that have no copy
 * yet. Called before a customer is edited or deleted, so bills from before
 * copies were stored still keep what they were issued with.
 */
const freezeCustomerDetailsOnInvoices = async (customer) => {
  const { modifiedCount } = await Invoice.updateMany(
    {
      customer: customer._id,
      invoiceType: { $ne: "purchase" },
      customerDetails: null,
    },
    { $set: { customerDetails: pickCustomerDetails(customer) } },
    { timestamps: false },
  );
  return modifiedCount;
};

module.exports = {
  CUSTOMER_POPULATE_FIELDS,
  freezeCustomerDetailsOnInvoices,
  loadCustomerDetails,
  withBilledCustomer,
};
