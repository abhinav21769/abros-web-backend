// When a batch stops being sellable. The printed expiry date is the last day it
// may be sold, counted in Indian calendar days, which is also when the Inventory
// page starts to call it "Expired".

const istDay = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};

const isBatchExpired = (batch, now = new Date()) => {
  const expiryDay = batch?.expiryDate ? istDay(batch.expiryDate) : null;
  return expiryDay !== null && expiryDay < istDay(now);
};

// Units of a medicine a new sale may use. A medicine saved before batches
// existed carries its stock and expiry on the record itself.
const getSellableQuantity = (medicine, now = new Date()) => {
  const batches = medicine?.batches?.length > 0 ? medicine.batches : [medicine];
  return batches.reduce(
    (sum, batch) =>
      isBatchExpired(batch, now) ? sum : sum + (Number(batch?.quantity) || 0),
    0,
  );
};

module.exports = { getSellableQuantity, isBatchExpired };
