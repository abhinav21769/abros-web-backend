/** Text typed into a search box, made safe to use inside a Mongo `$regex`. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mongo condition: the field contains this text, in any case. */
const containsText = (value) => ({ $regex: escapeRegex(value), $options: "i" });

module.exports = { containsText, escapeRegex };
