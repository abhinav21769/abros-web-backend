// A customer can hold several drug licences (e.g. forms 20B and 21B). They are
// stored in the one `dlNo` string as "A, B", which is also how bills print them.
const parseDlNumbers = (value) => [
  ...new Set(
    String(value ?? "")
      .split(/[,\n]/)
      .map((part) => part.trim().toUpperCase())
      .filter(Boolean),
  ),
];

const formatDlNumbers = (value) => parseDlNumbers(value).join(", ");

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mongo condition: `dlNo` lists at least one of these licences, matched whole. */
const listsAnyDlNumber = (numbers) => ({
  $in: numbers.map((number) => new RegExp(`(^|,)\\s*${escapeRegex(number)}\\s*(,|$)`)),
});

module.exports = { parseDlNumbers, formatDlNumbers, listsAnyDlNumber };
