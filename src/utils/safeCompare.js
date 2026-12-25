const crypto = require("crypto");

const hash = (value) => crypto.createHash("sha256").update(String(value)).digest();

/**
 * Whether a supplied secret matches the expected one. Hashing both sides first
 * gives equal-length buffers, so the comparison takes the same time whatever was
 * sent. An unset expected secret never matches anything.
 */
const secretsMatch = (provided, expected) => {
  if (!expected || typeof provided !== "string" || !provided) return false;
  return crypto.timingSafeEqual(hash(provided), hash(expected));
};

module.exports = { secretsMatch };
