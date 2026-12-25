const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const { ERROR_CODES, sendSuccess, sendError } = require("../utils/response");
const { SUCCESS, ERRORS, getUserMessage } = require("../utils/messages");
const { toUserResponse } = require("../utils/serializers");
const { invalidateUserCache } = require("../middleware/auth.middleware");
const { actorOf, recordUserActivity } = require("../services/activity.service");

const signToken = (user) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }

  return jwt.sign(
    { userId: user._id, tokenVersion: user.tokenVersion || 0 },
    secret,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
  );
};

const logger = require("../utils/logger");

const login = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      logger.warn("Login attempt missing username or password");
      return sendError(res, {
        message: ERRORS.auth.invalidCredentials,
        code: ERROR_CODES.VALIDATION_ERROR,
        errorMessage: ERRORS.auth.invalidCredentials,
        statusCode: 400,
      });
    }

    const user = await User.findOne({
      username: String(username).trim().toLowerCase(),
    }).select("+password");

    if (!user || !user.isActive) {
      logger.warn(`Failed login attempt for unknown/inactive username: '${username}'`);
      return sendError(res, {
        message: ERRORS.auth.invalidCredentials,
        code: ERROR_CODES.UNAUTHORIZED,
        errorMessage: ERRORS.auth.invalidCredentials,
        statusCode: 401,
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      logger.warn(`Failed login attempt for user: '${username}' (Invalid password)`);
      return sendError(res, {
        message: ERRORS.auth.invalidCredentials,
        code: ERROR_CODES.UNAUTHORIZED,
        errorMessage: ERRORS.auth.invalidCredentials,
        statusCode: 401,
      });
    }

    const token = signToken(user);

    return sendSuccess(res, {
      message: SUCCESS.auth.login,
      data: {
        token,
        user: toUserResponse(user),
      },
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.auth.loginFailed,
      code: ERROR_CODES.INTERNAL_ERROR,
      errorMessage: ERRORS.auth.loginFailed,
      statusCode: 500,
    });
  }
};

const getMe = async (req, res) => {
  return sendSuccess(res, {
    data: {
      user: toUserResponse(req.user),
    },
  });
};

// Changing the password signs the user out everywhere (the model raises their
// token version), so this answers with a new token for the device they are on.
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const user = await User.findById(req.user._id).select("+password");

    // Not a 401: the app reads that as a lost session and signs the user out.
    const refuse = (errorMessage) =>
      sendError(res, {
        message: errorMessage,
        code: ERROR_CODES.VALIDATION_ERROR,
        errorMessage,
        statusCode: 400,
      });
    if (!(await user.comparePassword(String(currentPassword ?? "")))) {
      logger.warn(`Wrong current password on a password change by '${user.username}'`);
      return refuse(ERRORS.auth.wrongPassword);
    }
    if (newPassword === currentPassword) return refuse(ERRORS.auth.samePassword);

    user.password = newPassword;
    await user.save();
    invalidateUserCache(user._id);
    await recordUserActivity("password", user, actorOf(user));

    return sendSuccess(res, {
      message: SUCCESS.auth.passwordChanged,
      data: { token: signToken(user), user: toUserResponse(user) },
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.saveFailed.password,
      code: ERROR_CODES.VALIDATION_ERROR,
      errorMessage: getUserMessage(error, ERRORS.saveFailed.password),
      statusCode: 400,
    });
  }
};

const createUser = async (req, res) => {
  try {
    const { username, password, name, role } = req.body;

    const user = await User.create({
      username,
      password,
      name,
      role,
    });
    await recordUserActivity("created", user, { name: "Admin secret" });

    return sendSuccess(res, {
      message: SUCCESS.auth.userCreated,
      data: {
        user: toUserResponse(user),
      },
      statusCode: 201,
    });
  } catch (error) {
    return sendError(res, {
      message: ERRORS.auth.userCreateFailed,
      code:
        error.code === 11000
          ? ERROR_CODES.DUPLICATE_KEY
          : ERROR_CODES.VALIDATION_ERROR,
      errorMessage: getUserMessage(error, ERRORS.auth.userCreateFailed),
      statusCode: 400,
    });
  }
};

module.exports = {
  login,
  getMe,
  changePassword,
  createUser,
};
