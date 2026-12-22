const { getSellableQuantity, isBatchExpired } = require("../../src/utils/batchExpiry");

describe("batchExpiry", () => {
  const expiresOn = (day) => ({ expiryDate: new Date(`${day}T00:00:00.000Z`), quantity: 10 });

  test("a batch can be sold through its expiry day in India, not after", () => {
    const batch = expiresOn("2026-12-22");
    expect(isBatchExpired(batch, new Date("2026-12-22T00:01:00+05:30"))).toBe(false);
    expect(isBatchExpired(batch, new Date("2026-12-22T23:59:00+05:30"))).toBe(false);
    expect(isBatchExpired(batch, new Date("2026-12-23T00:01:00+05:30"))).toBe(true);
  });

  test("a missing or unreadable date does not count as expired", () => {
    expect(isBatchExpired({})).toBe(false);
    expect(isBatchExpired({ expiryDate: "soon" })).toBe(false);
    expect(isBatchExpired(null)).toBe(false);
  });

  test("sellable quantity leaves out expired batches", () => {
    const now = new Date("2026-12-22T12:00:00+05:30");
    const batches = [expiresOn("2026-12-01"), expiresOn("2026-12-22"), expiresOn("2027-05-01")];
    expect(getSellableQuantity({ quantity: 30, batches }, now)).toBe(20);
    expect(getSellableQuantity({ quantity: 7 }, now)).toBe(7);
    expect(getSellableQuantity({ ...expiresOn("2026-12-01"), batches: [] }, now)).toBe(0);
  });
});
