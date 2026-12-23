const request = require("supertest");
const app = require("../../app");
const { version } = require("../../package.json");

describe("GET /version", () => {
  afterEach(() => {
    delete process.env.RENDER_GIT_COMMIT;
  });

  test("reports the package version and deployed commit without signing in", async () => {
    process.env.RENDER_GIT_COMMIT = "a236bd6f00000000000000000000000000000000";
    const res = await request(app).get("/version");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ version, commit: "a236bd6" });
  });

  test("says local when not deployed", async () => {
    expect((await request(app).get("/version")).body.data.commit).toBe("local");
  });
});
