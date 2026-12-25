const request = require("supertest");
const app = require("../../app");
const Customer = require("../../src/models/customer.model");
const User = require("../../src/models/user.model");
const { giveOldUsersARole } = require("../../src/config/database");
const { createTestCustomer, createTestMedicine, createTestUser } = require("./helpers");

const as = ({ token }) => ({ Authorization: `Bearer ${token}` });

describe("Roles", () => {
  let admin;
  let viewer;

  beforeEach(async () => {
    admin = await createTestUser({ username: "role_admin", role: "admin" });
    viewer = await createTestUser({ username: "role_viewer", role: "viewer" });
  });

  test("a viewer can read every page's data", async () => {
    await createTestCustomer({ name: "Readable Customer" });
    const pages = [
      "/api/customers",
      "/api/medicines",
      "/api/invoices",
      "/api/purchases",
      "/api/ledger",
      "/api/dashboard/stats",
      "/api/gst/quarterly-summary",
    ];
    for (const page of pages) {
      const res = await request(app).get(page).set(as(viewer));
      expect([page, res.status]).toEqual([page, 200]);
    }
  });

  test("a viewer can change nothing", async () => {
    const customer = await createTestCustomer();
    const medicine = await createTestMedicine();
    const attempts = [
      ["post", "/api/customers"],
      ["put", `/api/customers/${customer._id}`],
      ["delete", `/api/customers/${customer._id}`],
      ["post", "/api/medicines"],
      ["put", `/api/medicines/${medicine._id}`],
      ["delete", `/api/medicines/${medicine._id}`],
      ["post", "/api/invoices"],
      ["put", `/api/invoices/${customer._id}`],
      ["delete", `/api/invoices/${customer._id}`],
      ["post", "/api/purchases"],
    ];
    for (const [method, path] of attempts) {
      const res = await request(app)[method](path).set(as(viewer)).send({ name: "Nope" });
      expect([method, path, res.status]).toEqual([method, path, 403]);
    }
    expect((await Customer.findById(customer._id)).name).toBe(customer.name);
  });

  test("a viewer cannot see or manage users, or read the history", async () => {
    for (const path of ["/api/users", "/api/activity"]) {
      expect((await request(app).get(path).set(as(viewer))).status).toBe(403);
    }
    const promote = await request(app)
      .patch(`/api/users/${viewer.user._id}`)
      .set(as(viewer))
      .send({ role: "admin" });
    expect(promote.status).toBe(403);
  });

  test("a viewer with the password can open Customer Services but not add to it", async () => {
    process.env.CUSTOMER_SERVICES_PASSWORD = "gift-ledger";
    const unlock = await request(app)
      .post("/api/customer-services/unlock")
      .set(as(viewer))
      .send({ password: "gift-ledger" });
    expect(unlock.status).toBe(200);
    const headers = { ...as(viewer), "X-Section-Token": unlock.body.data.token };

    const read = await request(app).get("/api/customer-services").set(headers);
    const write = await request(app)
      .post("/api/customer-services")
      .set(headers)
      .send({ customerName: "A", amount: 1, date: "2026-12-01" });
    delete process.env.CUSTOMER_SERVICES_PASSWORD;

    expect(read.status).toBe(200);
    expect(write.status).toBe(403);
  });

  test("losing the admin role takes effect at once", async () => {
    const other = await createTestUser({ username: "soon_viewer", role: "admin" });
    const add = (name) =>
      request(app).post("/api/customers").set(as(other)).send({ name, address: "Delhi" });
    expect((await add("Before")).status).toBe(201);

    const demote = await request(app)
      .patch(`/api/users/${other.user._id}`)
      .set(as(admin))
      .send({ role: "viewer" });
    expect(demote.status).toBe(200);
    expect((await add("After")).status).toBe(403);
  });

  test("accounts from before roles existed become admins, and only those", async () => {
    await User.collection.insertOne({ username: "old_owner", password: "x", isActive: true });
    await giveOldUsersARole();
    expect((await User.findOne({ username: "old_owner" })).role).toBe("admin");
    expect((await User.findOne({ username: "role_viewer" })).role).toBe("viewer");
  });
});

describe("User management", () => {
  let admin;

  beforeEach(async () => {
    admin = await createTestUser({ username: "boss_admin", role: "admin" });
  });

  const users = (method, path = "") =>
    request(app)[method](`/api/users${path}`).set(as(admin));

  test("adds a viewer unless told otherwise, and never returns a password", async () => {
    const res = await users("post").send({ username: "newperson", password: "long-enough-1" });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe("viewer");

    const list = await users("get");
    expect(list.body.data.items).toHaveLength(2);
    expect(JSON.stringify(list.body)).not.toMatch(/password|\$2[aby]\$/i);
  });

  test("refuses a short password", async () => {
    const res = await users("post").send({ username: "newperson", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/at least 10 characters/);
  });

  test("an admin cannot lock themselves out", async () => {
    const own = `/${admin.user._id}`;
    expect((await users("patch", own).send({ role: "viewer" })).status).toBe(400);
    expect((await users("patch", own).send({ isActive: false })).status).toBe(400);
    expect((await users("patch", own).send({ password: "a-new-password" })).status).toBe(400);
    expect((await users("delete", own)).status).toBe(400);
  });

  test("a user who is turned off is signed out at once", async () => {
    const other = await createTestUser({ username: "leaving", role: "viewer" });
    const me = () => request(app).get("/api/auth/me").set(as(other));
    expect((await me()).status).toBe(200);
    await users("patch", `/${other.user._id}`).send({ isActive: false });
    expect((await me()).status).toBe(401);
  });

  test("resetting someone's password signs them out", async () => {
    const other = await createTestUser({ username: "forgetful", role: "viewer" });
    const res = await users("patch", `/${other.user._id}`).send({ password: "fresh-password" });
    expect(res.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(as(other))).status).toBe(401);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ username: "forgetful", password: "fresh-password" });
    expect(login.status).toBe(200);
  });
});
