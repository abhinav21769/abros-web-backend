const mongoose = require("mongoose");
const { getActivity, listActivity } = require("../services/activity.service");
const { ERROR_CODES, sendSuccess, sendError } = require("../utils/response");
const { ERRORS } = require("../utils/messages");
const logger = require("../utils/logger");

const MAX_LIMIT = 100;

const sendLoadFailed = (res, error) => {
  logger.error("Failed to load activity", error);
  return sendError(res, {
    message: ERRORS.loadFailed.activity,
    code: ERROR_CODES.INTERNAL_ERROR,
    errorMessage: ERRORS.loadFailed.activity,
    statusCode: 500,
  });
};

const getActivityList = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), MAX_LIMIT);
    const { items, totalItems } = await listActivity({
      page,
      limit,
      subject: req.query.subject,
      search: String(req.query.search || "").trim(),
    });

    return sendSuccess(res, {
      data: {
        items,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(totalItems / limit),
          totalItems,
          itemsPerPage: limit,
        },
      },
    });
  } catch (error) {
    return sendLoadFailed(res, error);
  }
};

/** One entry in full, with the copy of the bill when it was deleted. */
const getActivityById = async (req, res) => {
  try {
    const entry = mongoose.isValidObjectId(req.params.id)
      ? await getActivity(req.params.id)
      : null;

    if (!entry) {
      return sendError(res, {
        message: ERRORS.notFound.activity,
        code: ERROR_CODES.NOT_FOUND,
        errorMessage: ERRORS.notFound.activity,
        statusCode: 404,
      });
    }

    return sendSuccess(res, { data: entry });
  } catch (error) {
    return sendLoadFailed(res, error);
  }
};

module.exports = { getActivityById, getActivityList };
