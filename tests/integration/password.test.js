const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../../app");
const { createTestUser } = require("./helpers");

const as = (token) => ({ Authorization: `Bearer ${token}` });
const me = (token) => request(app).get("/api/auth/me").set(as(token));
const change = (token, body) =>
  request(app).post("/api/auth/password").set(as(token)).send(body);

describe("Changing your own password", () => {
  test("signs out other devices and keeps this one signed in", async () => {
    // The test token carries no version, like tokens issued before this change.
    const { token } = await createTestUser({ username: "changer", password: "old-password" });
    const login = await request(app)
      .post("/api/auth/login")
      .send({ username: "changer", password: "old-password" });
    const otherDevice = login.body.data.token;
    expect((await me(token)).status).toBe(200);
    expect((await me(otherDevice)).status).toBe(200);

    const res = await change(token, {
      currentPassword: "old-password",
      newPassword: "brand-new-password",
    });
    expect(res.status).toBe(200);
    expect((await me(res.body.data.token)).status).toBe(200);
    expect((await me(token)).status).toBe(401);
    expect((await me(otherDevice)).status).toBe(401);
  });

  test("needs the right current password, without ending the session", async () => {
    const { token } = await createTestUser({ password: "old-password" });
    const res = await change(token, {
      currentPassword: "a-wrong-guess",
      newPassword: "brand-new-password",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/current password is not correct/);
    expect((await me(token)).status).toBe(200);
  });

  test("refuses a short, unchanged, over-long or missing new password", async () => {
    const { token } = await createTestUser({ password: "old-password" });
    for (const newPassword of ["short", "old-password", "x".repeat(73), undefined]) {
      const res = await change(token, { currentPassword: "old-password", newPassword });
      expect(res.status).toBe(400);
    }
    expect((await me(token)).status).toBe(200);
  });

  test("stops repeated guesses of the current password", async () => {
    const { token } = await createTestUser({ password: "old-password" });
    const statuses = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await change(token, { currentPassword: `guess-${i}`, newPassword: "x" });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("Login tokens", () => {
  test("a Customer Services token is not a login", async () => {
    const { user } = await createTestUser();
    const section = jwt.sign(
      { userId: String(user._id), scope: "customer-services" },
      process.env.JWT_SECRET,
    );
    expect((await me(section)).status).toBe(401);
  });
});
