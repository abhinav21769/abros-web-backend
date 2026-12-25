const rateLimit = require("express-rate-limit");

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const tooMany = (message) => ({
  success: false,
  message,
  data: null,
  error: { code: "RATE_LIMIT_EXCEEDED", message },
});

// H-4 FIX: only wrong secrets count, so a request that fails for another reason
// (a username that is taken, say) never uses up the allowance.
const adminSecretLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  max: 5,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 403,
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany("Too many wrong attempts. Please try again in 15 minutes."),
});

// Someone holding a borrowed session must not be able to guess the password.
// Keyed on the user, so it runs after `authenticate`.
const passwordChangeLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany("Too many wrong passwords. Please try again in 15 minutes."),
});

module.exports = { adminSecretLimiter, passwordChangeLimiter };
