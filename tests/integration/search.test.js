const request = require("supertest");
const app = require("../../app");
const { createTestCustomer, createTestMedicine, createTestUser } = require("./helpers");

test("searches treat special characters as plain text", async () => {
  const { token } = await createTestUser();
  await createTestCustomer({ name: "Gupta (Main) Store" });
  await createTestCustomer({ name: "Other Store" });
  await createTestMedicine({ name: "Vitamin C+ Zinc" });
  const get = async (path) => {
    const res = await request(app).get(path).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.data.items ?? res.body.data;
  };
  const q = encodeURIComponent;

  expect(await get(`/api/customers?name=${q("(main)")}`)).toHaveLength(1);
  expect(await get(`/api/customers?name=${q(".*")}`)).toHaveLength(0);
  expect(await get(`/api/medicines?name=${q("C+")}`)).toHaveLength(1);
  // An unfinished pattern used to be a server error.
  for (const path of ["/api/invoices?search=", "/api/ledger?search=", "/api/purchases?supplier="]) {
    expect(await get(path + q("(["))).toHaveLength(0);
  }
  await get(`/api/dashboard/product-sales?search=${q("([")}`);
});
