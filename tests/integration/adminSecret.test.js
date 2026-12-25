const request = require("supertest");
const app = require("../../app");

const addUser = (secret, username) =>
  request(app)
    .post("/api/auth/users")
    .set("x-admin-secret", secret)
    .send({ username, password: "long-enough-1", role: "admin" });

// One allowance covers every route behind the secret, so these share a file (and
// with it a fresh limiter) of their own.
test("five wrong admin secrets lock every route that takes one", async () => {
  // A failure that is not about the secret does not count.
  expect((await addUser(process.env.ADMIN_SECRET, "x")).status).toBe(400);
  const made = await addUser(process.env.ADMIN_SECRET, "made_by_secret");
  expect(made.status).toBe(201);
  expect(made.body.data.user.role).toBe("admin");

  for (let i = 0; i < 5; i += 1) {
    expect((await addUser(`guess-${i}`, "intruder")).status).toBe(403);
  }
  expect((await addUser(process.env.ADMIN_SECRET, "too_late")).status).toBe(429);
  const status = await request(app)
    .get("/api/telegram/status")
    .set("x-admin-secret", process.env.ADMIN_SECRET);
  expect(status.status).toBe(429);
});
