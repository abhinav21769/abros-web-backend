const request = require("supertest");
const app = require("../../app");
const Activity = require("../../src/models/activity.model");
const Invoice = require("../../src/models/invoice.model");
const { createInvoiceRecord } = require("../../src/services/invoice.service");
const { TELEGRAM_ACTOR } = require("../../src/services/activity.service");
const { createTestCustomer, createTestMedicine, createTestUser } = require("./helpers");

describe("History", () => {
  let admin;
  let customer;
  let medicine;

  beforeEach(async () => {
    admin = await createTestUser({ username: "history_admin", name: "Asha", role: "admin" });
    customer = await createTestCustomer({ name: "City Pharmacy" });
    medicine = await createTestMedicine({ name: "Paracetamol" });
  });

  const call = (method, path) =>
    request(app)[method](path).set("Authorization", `Bearer ${admin.token}`);
  const line = (quantity) => ({
    medicine: medicine._id,
    medicineName: "Paracetamol",
    quantity,
    rate: 100,
    gstRate: 5,
  });
  const makeBill = async () => {
    const res = await call("post", "/api/invoices").send({
      customer: customer._id,
      paymentType: "credit",
      items: [line(2)],
    });
    expect(res.status).toBe(201);
    return res.body.data;
  };
  const history = async (query = "") =>
    (await call("get", `/api/activity${query}`)).body.data.items;

  test("records who made a bill", async () => {
    const bill = await makeBill();
    const [entry] = await history();
    expect(entry).toMatchObject({
      subject: "bill",
      action: "created",
      label: bill.invoiceNumber,
      billType: "sale",
      actor: { name: "Asha", user: String(admin.user._id) },
    });
  });

  test("records what an edit changed, and nothing when nothing did", async () => {
    const bill = await makeBill();
    await call("put", `/api/invoices/${bill._id}`).send({ items: [line(3)], notes: "Urgent" });
    const [entry] = await history();
    expect(entry.action).toBe("updated");
    const changes = Object.fromEntries(entry.changes.map((c) => [c.field, c]));
    expect(Object.keys(changes).sort()).toEqual(["items", "notes", "total"]);
    expect(changes.total).toMatchObject({ from: 210, to: 315 });
    expect(changes.items.to[0]).toMatch(/^Paracetamol: 3 at 100 GST 5% batch /);

    await call("put", `/api/invoices/${bill._id}`).send({ notes: "Urgent" });
    expect(await Activity.countDocuments()).toBe(2);
  });

  test.each([
    ["deleting", (id) => call("delete", `/api/invoices/${id}`)],
    ["cancelling", (id) => call("put", `/api/invoices/${id}`).send({ status: "cancelled" })],
  ])("%s a bill keeps a full copy, and its number is used again", async (_, remove) => {
    const bill = await makeBill();
    expect((await remove(bill._id)).status).toBe(200);
    expect(await Invoice.countDocuments()).toBe(0);

    const [entry] = await history();
    expect(entry).toMatchObject({ action: "deleted", label: bill.invoiceNumber });
    // The list stays light; the copy comes with the single entry.
    expect(entry.snapshot).toBeUndefined();
    const { snapshot } = (await call("get", `/api/activity/${entry._id}`)).body.data;
    expect(snapshot).toMatchObject({
      invoiceNumber: bill.invoiceNumber,
      status: "pending",
      total: 210,
      customerDetails: { name: "City Pharmacy" },
    });
    expect(snapshot.items[0]).toMatchObject({ medicineName: "Paracetamol", quantity: 2 });

    expect((await makeBill()).invoiceNumber).toBe(bill.invoiceNumber);
  });

  test("a bill from before customer copies existed still shows its customer", async () => {
    const bill = await makeBill();
    await Invoice.collection.updateOne({}, { $unset: { customerDetails: "" } });
    await call("delete", `/api/invoices/${bill._id}`);
    const kept = await Activity.findOne({ action: "deleted" }).lean();
    expect(kept.snapshot.customerDetails.name).toBe("City Pharmacy");
  });

  test("names the bot for bills made in Telegram", async () => {
    await createInvoiceRecord(
      { customer: customer._id, paymentType: "cash", items: [line(1)] },
      TELEGRAM_ACTOR,
    );
    expect((await history())[0].actor.name).toBe("Telegram bot");
  });

  test("records changes to users without their passwords", async () => {
    const made = await call("post", "/api/users").send({
      username: "helper",
      password: "secret-password-1",
    });
    const { id } = made.body.data.user;
    await call("patch", `/api/users/${id}`).send({ role: "admin", password: "secret-password-2" });
    await call("delete", `/api/users/${id}`);

    const entries = await history("?subject=user");
    expect(entries.map(({ action }) => action)).toEqual([
      "deleted",
      "password",
      "updated",
      "created",
    ]);
    expect(entries[2].changes).toEqual([{ field: "role", from: "viewer", to: "admin" }]);
    expect(JSON.stringify(await Activity.find().lean())).not.toMatch(/secret-password|\$2[aby]\$/);
  });

  test("finds entries by bill number or by person", async () => {
    const bill = await makeBill();
    expect(await history(`?search=${bill.invoiceNumber}`)).toHaveLength(1);
    expect(await history("?search=asha")).toHaveLength(1);
    expect(await history("?search=nobody")).toHaveLength(0);
  });

  test("has no way to change or remove an entry", async () => {
    await makeBill();
    const [entry] = await history();
    for (const method of ["put", "patch", "delete"]) {
      expect((await call(method, `/api/activity/${entry._id}`)).status).toBe(404);
    }
  });
});
