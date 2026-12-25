const request = require("supertest");
const app = require("../../app");

const send = (secret) => {
  const req = request(app).post("/api/telegram/webhook");
  if (secret) req.set("X-Telegram-Bot-Api-Secret-Token", secret);
  return req.send({});
};

describe("Telegram webhook", () => {
  afterEach(() => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
  });

  test("takes only messages that carry the right secret", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "hook-secret";
    expect((await send("hook-secret")).status).toBe(200);
    expect((await send("wrong")).status).toBe(401);
    expect((await send()).status).toBe(401);
  });

  test("takes nothing when no secret is set up", async () => {
    expect((await send()).status).toBe(401);
    expect((await send("undefined")).status).toBe(401);
  });
});
