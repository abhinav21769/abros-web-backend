const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const { ERROR_CODES, sendError } = require("../utils/response");
const { ERRORS } = require("../utils/messages");
const { secretsMatch } = require("../utils/safeCompare");

const USER_CACHE_TTL_MS = 5 * 60 * 1000;
const userCache = new Map();
// Raised on every invalidation, so a read already under way cannot put the old
// user back into the cache.
let cacheVersion = 0;

const getCachedUser = async (userId) => {
  const cacheKey = String(userId);
  const cached = userCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const version = cacheVersion;
  const user = await User.findById(userId).select("-password").lean();
  if (user && version === cacheVersion) {
    userCache.set(cacheKey, {
      user,
      expiresAt: Date.now() + USER_CACHE_TTL_MS,
    });
  }

  return user;
};

const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return sendError(res, {
        message: ERRORS.auth.unauthorized,
        code: ERROR_CODES.UNAUTHORIZED,
        errorMessage: ERRORS.auth.unauthorized,
        statusCode: 401,
      });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return sendError(res, {
        message: ERRORS.auth.misconfigured,
        code: ERROR_CODES.INTERNAL_ERROR,
        errorMessage: ERRORS.auth.misconfigured,
        statusCode: 500,
      });
    }

    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    // A Customer Services token is signed with the same secret but only opens
    // that section; it is not a login.
    const user = payload.scope ? null : await getCachedUser(payload.userId);
    // Tokens from before versions existed carry none and count as version 0.
    const isCurrent =
      user && (payload.tokenVersion || 0) === (user.tokenVersion || 0);

    if (!isCurrent || !user.isActive) {
      return sendError(res, {
        message: ERRORS.auth.unauthorized,
        code: ERROR_CODES.UNAUTHORIZED,
        errorMessage: ERRORS.auth.unauthorized,
        statusCode: 401,
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    return sendError(res, {
      message: ERRORS.auth.unauthorized,
      code: ERROR_CODES.UNAUTHORIZED,
      errorMessage: ERRORS.auth.unauthorized,
      statusCode: 401,
    });
  }
};

const requireAdminSecret = (req, res, next) => {
  if (!secretsMatch(req.headers["x-admin-secret"], process.env.ADMIN_SECRET)) {
    return sendError(res, {
      message: ERRORS.auth.forbidden,
      code: ERROR_CODES.FORBIDDEN,
      errorMessage: ERRORS.auth.forbidden,
      statusCode: 403,
    });
  }

  return next();
};

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== "admin") {
    return sendError(res, {
      message: ERRORS.auth.forbidden,
      code: ERROR_CODES.FORBIDDEN,
      errorMessage: ERRORS.auth.readOnly,
      statusCode: 403,
    });
  }

  return next();
};

// Blanket write gate for the data routers: everything that changes data there is
// a POST, PUT, PATCH or DELETE, so one guard covers routes added later too. The
// app hides the matching buttons, but this is what enforces the rule.
const denyWritesForViewers = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  return requireAdmin(req, res, next);
};

// Called whenever a user changes, so a new role, password or active flag takes
// effect at once instead of when the cache runs out. No id clears everyone.
const invalidateUserCache = (userId) => {
  cacheVersion += 1;
  if (userId == null) userCache.clear();
  else userCache.delete(String(userId));
};

module.exports = {
  authenticate,
  denyWritesForViewers,
  invalidateUserCache,
  requireAdmin,
  requireAdminSecret,
};
