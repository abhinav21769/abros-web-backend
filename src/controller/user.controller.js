const mongoose = require("mongoose");
const User = require("../models/user.model");
const { invalidateUserCache } = require("../middleware/auth.middleware");
const { actorOf, recordUserActivity } = require("../services/activity.service");
const { ERROR_CODES, sendSuccess, sendError } = require("../utils/response");
const { SUCCESS, ERRORS, getUserMessage } = require("../utils/messages");
const { toUserResponse } = require("../utils/serializers");
const logger = require("../utils/logger");

const sendNotFound = (res) =>
  sendError(res, {
    message: ERRORS.notFound.user,
    code: ERROR_CODES.NOT_FOUND,
    errorMessage: ERRORS.notFound.user,
    statusCode: 404,
  });

const sendRefused = (res, errorMessage) =>
  sendError(res, {
    message: ERRORS.auth.forbidden,
    code: ERROR_CODES.VALIDATION_ERROR,
    errorMessage,
    statusCode: 400,
  });

const sendSaveFailed = (res, error, fallback) =>
  sendError(res, {
    message: fallback,
    code:
      error.code === 11000 ? ERROR_CODES.DUPLICATE_KEY : ERROR_CODES.VALIDATION_ERROR,
    errorMessage: getUserMessage(error, fallback),
    statusCode: 400,
  });

const findUser = (id) => (mongoose.isValidObjectId(id) ? User.findById(id) : null);

const isSelf = (req, user) => String(user._id) === String(req.user._id);

// Without this the last person able to manage the app could be locked out of it.
const isLastAdmin = async (user) =>
  user.role === "admin" &&
  user.isActive &&
  !(await User.exists({ role: "admin", isActive: true, _id: { $ne: user._id } }));

const listUsers = async (req, res) => {
  try {
    const users = await User.find().sort({ createdAt: 1 }).lean();
    return sendSuccess(res, { data: { items: users.map(toUserResponse) } });
  } catch (error) {
    logger.error("Failed to list users", error);
    return sendError(res, {
      message: ERRORS.loadFailed.users,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.loadFailed.users,
      statusCode: 500,
    });
  }
};

const createUser = async (req, res) => {
  try {
    const { username, password, name, role } = req.body || {};
    const user = await User.create({ username, password, name, role });
    await recordUserActivity("created", user, actorOf(req.user));

    return sendSuccess(res, {
      message: SUCCESS.auth.userCreated,
      data: { user: toUserResponse(user) },
      statusCode: 201,
    });
  } catch (error) {
    return sendSaveFailed(res, error, ERRORS.auth.userCreateFailed);
  }
};

const updateUser = async (req, res) => {
  try {
    const user = await findUser(req.params.id);
    if (!user) return sendNotFound(res);

    const { name, role, isActive, password } = req.body || {};
    const changesRole = role !== undefined && role !== user.role;
    const changesActive = isActive !== undefined && isActive !== user.isActive;

    // Their own goes through "Change password", which asks for the current one.
    if (password && isSelf(req, user)) return sendRefused(res, ERRORS.auth.ownPassword);
    if (changesRole || changesActive) {
      if (isSelf(req, user)) return sendRefused(res, ERRORS.auth.ownAccount);
      if (await isLastAdmin(user)) return sendRefused(res, ERRORS.auth.lastAdmin);
    }

    const before = { name: user.name, role: user.role, isActive: user.isActive };
    if (name !== undefined) user.name = name;
    if (changesRole) user.role = role;
    if (changesActive) user.isActive = isActive;
    if (password) user.password = password;

    await user.save();
    invalidateUserCache(user._id);

    const actor = actorOf(req.user);
    await recordUserActivity("updated", user, actor, before);
    if (password) await recordUserActivity("password", user, actor);

    return sendSuccess(res, {
      message: password ? SUCCESS.auth.passwordReset : SUCCESS.auth.userUpdated,
      data: { user: toUserResponse(user) },
    });
  } catch (error) {
    return sendSaveFailed(res, error, ERRORS.saveFailed.user);
  }
};

const deleteUser = async (req, res) => {
  try {
    const user = await findUser(req.params.id);
    if (!user) return sendNotFound(res);
    if (isSelf(req, user)) return sendRefused(res, ERRORS.auth.ownAccount);
    if (await isLastAdmin(user)) return sendRefused(res, ERRORS.auth.lastAdmin);

    await user.deleteOne();
    invalidateUserCache(user._id);
    await recordUserActivity("deleted", user, actorOf(req.user));

    return sendSuccess(res, {
      message: SUCCESS.auth.userDeleted,
      data: { id: user._id },
    });
  } catch (error) {
    logger.error("Failed to delete user", error);
    return sendError(res, {
      message: ERRORS.deleteFailed.user,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.deleteFailed.user,
      statusCode: 500,
    });
  }
};

module.exports = { listUsers, createUser, updateUser, deleteUser };
