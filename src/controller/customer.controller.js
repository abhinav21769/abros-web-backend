const Customer = require("../models/customer.model");
const {
  freezeCustomerDetailsOnInvoices,
} = require("../services/customerDetails.service");
const {
  parseDlNumbers,
  formatDlNumbers,
  listsAnyDlNumber,
} = require("../utils/dlNumbers");
const { ERROR_CODES, sendSuccess, sendError } = require("../utils/response");
const { SUCCESS, ERRORS, getUserMessage } = require("../utils/messages");
const { containsText } = require("../utils/escapeRegex");

const normalizeCustomerPayload = (body = {}) => {
  const payload = { ...body };

  for (const field of ["gstin", "dlNo", "contact"]) {
    const value = payload[field];
    if (value == null || String(value).trim() === "") {
      delete payload[field];
    } else if (field === "dlNo") {
      payload[field] = formatDlNumbers(value);
      if (!payload[field]) delete payload[field];
    } else if (field === "gstin") {
      payload[field] = String(value).trim().toUpperCase();
    } else {
      payload[field] = String(value).trim();
    }
  }

  return payload;
};

// The unique index only compares the whole `dlNo` string, so a licence shared
// between two different lists has to be looked for. Licences the customer already
// holds are not rechecked, or an old clash would block every other edit.
const findTakenDlNumber = async (dlNo, current) => {
  const held = parseDlNumbers(current?.dlNo);
  const added = parseDlNumbers(dlNo).filter((number) => !held.includes(number));
  if (!added.length) return null;

  const other = await Customer.findOne({
    ...(current ? { _id: { $ne: current._id } } : {}),
    dlNo: listsAnyDlNumber(added),
  });
  if (!other) return null;

  const taken = parseDlNumbers(other.dlNo);
  return added.find((number) => taken.includes(number)) || null;
};

const sendDlNumberTaken = (res, number) =>
  sendError(res, {
    message: ERRORS.saveFailed.customer,
    code: ERROR_CODES.DUPLICATE_KEY,
    errorMessage: ERRORS.duplicate.dlNoTaken(number),
    statusCode: 400,
  });

const createCustomer = async (req, res) => {
  try {
    const payload = normalizeCustomerPayload(req.body);
    const takenDlNo = await findTakenDlNumber(payload.dlNo);
    if (takenDlNo) return sendDlNumberTaken(res, takenDlNo);

    const customer = new Customer(payload);
    await customer.save();
    return sendSuccess(res, {
      message: SUCCESS.customer.created,
      data: customer,
      statusCode: 201,
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.saveFailed.customer,
      code: error.code === 11000 ? ERROR_CODES.DUPLICATE_KEY : ERROR_CODES.VALIDATION_ERROR,
      errorMessage: getUserMessage(error, ERRORS.saveFailed.customer),
      statusCode: 400,
    });
  }
};

const getAllCustomers = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      sortBy = "createdAt",
      order = "desc",
      name,
      contact,
      dlNo,
      gstin,
    } = req.query;

    // M-3 FIX: Validate sortBy against allowlist
    const ALLOWED_SORT_FIELDS = ["createdAt", "name", "contact"];
    const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : "createdAt";

    const filter = {};

    if (name) {
      filter.name = containsText(name);
    }

    if (contact) {
      filter.contact = containsText(contact);
    }

    if (dlNo) {
      filter.dlNo = containsText(dlNo);
    }

    if (gstin) {
      filter.gstin = containsText(gstin);
    }

    const skip = (page - 1) * limit;
    const sortOrder = order === "asc" ? 1 : -1;

    const customers = await Customer.find(filter)
      .sort({ [safeSortBy]: sortOrder })
      .limit(parseInt(limit))
      .skip(skip);

    const total = await Customer.countDocuments(filter);

    return sendSuccess(res, {
      data: {
        items: customers,
        pagination: {
          currentPage: parseInt(page),
          totalPages: Math.ceil(total / limit),
          totalItems: total,
          itemsPerPage: parseInt(limit),
        },
      },
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.loadFailed.customers,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.loadFailed.customers,
      statusCode: 500,
    });
  }
};

const getCustomerById = async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);

    if (!customer) {
      return sendError(res, {
        message: ERRORS.notFound.customer,
        code: ERROR_CODES.NOT_FOUND,
        errorMessage: ERRORS.notFound.customer,
        statusCode: 404,
      });
    }

    return sendSuccess(res, { data: customer });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.loadFailed.customer,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.loadFailed.customer,
      statusCode: 500,
    });
  }
};

const getCustomerByDlNo = async (req, res) => {
  try {
    const customer = await Customer.findOne({
      dlNo: listsAnyDlNumber(parseDlNumbers(req.params.dlNo)),
    });

    if (!customer) {
      return sendError(res, {
        message: ERRORS.notFound.customerByDlNo,
        code: ERROR_CODES.NOT_FOUND,
        errorMessage: ERRORS.notFound.customerByDlNo,
        statusCode: 404,
      });
    }

    return sendSuccess(res, { data: customer });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.loadFailed.customer,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.loadFailed.customer,
      statusCode: 500,
    });
  }
};

const updateCustomer = async (req, res) => {
  try {
    const current = await Customer.findById(req.params.id);
    const payload = normalizeCustomerPayload(req.body);
    const takenDlNo = await findTakenDlNumber(payload.dlNo, current);
    if (takenDlNo) return sendDlNumberTaken(res, takenDlNo);

    if (current) await freezeCustomerDetailsOnInvoices(current);

    // An explicitly empty dlNo removes the last licence; an absent one is untouched.
    const clearsDlNo = typeof req.body?.dlNo === "string" && !payload.dlNo;

    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      clearsDlNo ? { $set: payload, $unset: { dlNo: "" } } : payload,
      {
      new: true,
      runValidators: true,
    },
    );

    if (!customer) {
      return sendError(res, {
        message: ERRORS.notFound.customer,
        code: ERROR_CODES.NOT_FOUND,
        errorMessage: ERRORS.notFound.customer,
        statusCode: 404,
      });
    }

    return sendSuccess(res, {
      message: SUCCESS.customer.updated,
      data: customer,
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.saveFailed.customer,
      code: error.code === 11000 ? ERROR_CODES.DUPLICATE_KEY : ERROR_CODES.VALIDATION_ERROR,
      errorMessage: getUserMessage(error, ERRORS.saveFailed.customer),
      statusCode: 400,
    });
  }
};

const deleteCustomer = async (req, res) => {
  try {
    const current = await Customer.findById(req.params.id);
    if (current) await freezeCustomerDetailsOnInvoices(current);

    const customer = await Customer.findByIdAndDelete(req.params.id);

    if (!customer) {
      return sendError(res, {
        message: ERRORS.notFound.customer,
        code: ERROR_CODES.NOT_FOUND,
        errorMessage: ERRORS.notFound.customer,
        statusCode: 404,
      });
    }

    return sendSuccess(res, {
      message: SUCCESS.customer.deleted,
      data: customer,
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.deleteFailed.customer,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.deleteFailed.customer,
      statusCode: 500,
    });
  }
};

const { getCustomerStatsData } = require("../services/stats.service");

const getCustomerStats = async (req, res) => {
  try {
    const data = await getCustomerStatsData();

    return sendSuccess(res, { data });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.loadFailed.customerStats,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.loadFailed.customerStats,
      statusCode: 500,
    });
  }
};

module.exports = {
  createCustomer,
  getAllCustomers,
  getCustomerById,
  getCustomerByDlNo,
  updateCustomer,
  deleteCustomer,
  getCustomerStats,
};
