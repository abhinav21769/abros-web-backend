const request = require("supertest");
const app = require("../../app");
const Medicine = require("../../src/models/medicine.model");
const Invoice = require("../../src/models/invoice.model");
const { createTestUser, createTestCustomer, createTestMedicine } = require("./helpers");

describe("Invoice API Endpoints", () => {
  let authToken;
  let customer;
  let medicine;

  let originalExpiry;

  beforeEach(async () => {
    const { token } = await createTestUser();
    authToken = token;

    originalExpiry = new Date(Date.now() + 180 * 86400000);
    customer = await createTestCustomer();
    medicine = await createTestMedicine({
      batches: [
        {
          batchNumber: "BAT-INV-01",
          expiryDate: originalExpiry,
          mrp: 100,
          rate: 80,
          ptr: 70,
          quantity: 50,
        },
      ],
    });
  });

  describe("POST /api/invoices", () => {
    test("creates sales invoice and automatically deducts stock", async () => {
      const payload = {
        invoiceType: "sale",
        customer: customer._id,
        paymentType: "cash",
        items: [
          {
            medicine: medicine._id,
            medicineName: medicine.name,
            batchNumber: "BAT-INV-01",
            quantity: 10,
            rate: 80,
            discount: 5,
            gstRate: 5,
          },
        ],
      };

      const res = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.invoiceNumber).toMatch(/^AH-\d{4}-\d{3}$/);
      expect(res.body.data.status).toBe("paid"); // cash payment is marked paid

      // Verify stock deducted in DB
      const updatedMed = await Medicine.findById(medicine._id);
      expect(updatedMed.quantity).toBe(40);
      expect(updatedMed.batches[0].quantity).toBe(40);
    });

    test("fails when requested quantity exceeds available stock", async () => {
      const payload = {
        customer: customer._id,
        paymentType: "credit",
        items: [
          {
            medicine: medicine._id,
            medicineName: medicine.name,
            batchNumber: "BAT-INV-01",
            quantity: 100, // only 50 in stock
            rate: 80,
          },
        ],
      };

      const res = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain("Not enough stock");
    });
  });

  describe("GET /api/invoices", () => {
    beforeEach(async () => {
      await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 5,
              rate: 80,
            },
          ],
        });
    });

    test("returns list of invoices with pagination", async () => {
      const res = await request(app)
        .get("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
    });

    test("filters invoices by status", async () => {
      const res = await request(app)
        .get("/api/invoices?status=pending")
        .set("Authorization", `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items[0].status).toBe("pending");
    });

    test("filters invoices by payment type (bill type)", async () => {
      const credit = await request(app)
        .get("/api/invoices?paymentType=credit")
        .set("Authorization", `Bearer ${authToken}`);
      expect(credit.status).toBe(200);
      expect(credit.body.data.items.length).toBe(1);

      const cash = await request(app)
        .get("/api/invoices?paymentType=cash")
        .set("Authorization", `Bearer ${authToken}`);
      expect(cash.status).toBe(200);
      expect(cash.body.data.items.length).toBe(0);
    });

    test("searches invoices by customer name via search parameter", async () => {
      const res = await request(app)
        .get(`/api/invoices?search=${encodeURIComponent(customer.name.slice(0, 4))}`)
        .set("Authorization", `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.items[0].customer.name).toBe(customer.name);
    });

    test("searches invoices by customer name via invoiceNumber parameter (backwards compatibility)", async () => {
      const res = await request(app)
        .get(`/api/invoices?invoiceNumber=${encodeURIComponent(customer.name.slice(0, 4))}`)
        .set("Authorization", `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.items[0].customer.name).toBe(customer.name);
    });

    test("returns empty list when search term does not match any customer or invoice", async () => {
      const res = await request(app)
        .get("/api/invoices?search=NonExistentCustomerXYZ999")
        .set("Authorization", `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(0);
    });
  });

  describe("PUT /api/invoices/:id (Cancel invoice restores stock)", () => {
    test("cancelling invoice restores inventory stock", async () => {
      const createRes = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 15,
              rate: 80,
            },
          ],
        });

      const invoiceId = createRes.body.data._id;
      let medAfterSale = await Medicine.findById(medicine._id);
      expect(medAfterSale.quantity).toBe(35); // 50 - 15

      // Cancel the invoice
      const updateRes = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "cancelled" });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.status).toBe("cancelled");

      let medAfterCancel = await Medicine.findById(medicine._id);
      expect(medAfterCancel.quantity).toBe(50); // stock restored!
    });
  });

  describe("PUT /api/invoices/:id (H-1: issued invoices are tamper-proof)", () => {
    const createInvoice = async (overrides = {}) =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 10,
              rate: 100,
              gstRate: 5,
            },
          ],
          ...overrides,
        });

    test("client-supplied total and subtotal are ignored", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;
      expect(created.body.data.subtotal).toBe(1000);
      expect(created.body.data.total).toBe(1050);

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ total: 1, subtotal: 1 });

      expect(res.status).toBe(200);

      const stored = await Invoice.findById(invoiceId);
      expect(stored.subtotal).toBe(1000);
      expect(stored.total).toBe(1050);
    });

    test("changing the invoice number is rejected", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;
      const originalNumber = created.body.data.invoiceNumber;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ invoiceNumber: "AH-2020-999" });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");

      const stored = await Invoice.findById(invoiceId);
      expect(stored.invoiceNumber).toBe(originalNumber);
    });

    test("re-sending the unchanged invoice number still saves the edit", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          invoiceNumber: created.body.data.invoiceNumber,
          notes: "Delivered by hand",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.notes).toBe("Delivered by hand");
    });

    test("marking an invoice paid stamps today when no date is given", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "paid" });

      expect(res.status).toBe(200);

      const stored = await Invoice.findById(invoiceId);
      expect(Date.now() - stored.paidAt.getTime()).toBeLessThan(60 * 1000);
    });

    test("marking an invoice paid records the chosen payment date", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "paid", paidAt: "2024-03-15" });

      expect(res.status).toBe(200);

      const stored = await Invoice.findById(invoiceId);
      expect(stored.paidAt.toISOString()).toBe(
        new Date("2024-03-15T00:00:00+05:30").toISOString(),
      );
    });

    test("rejects a payment date in the future or one that is not a date", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      for (const paidAt of ["2999-01-01", "not-a-date"]) {
        const res = await request(app)
          .put(`/api/invoices/${invoiceId}`)
          .set("Authorization", `Bearer ${authToken}`)
          .send({ status: "paid", paidAt });

        expect(res.status).toBe(400);
      }

      const stored = await Invoice.findById(invoiceId);
      expect(stored.status).toBe("pending");
      expect(stored.paidAt).toBeUndefined();
    });

    test("a paid invoice keeps its payment date across unrelated edits", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "paid", paidAt: "2024-03-15" });

      await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ notes: "Receipt filed" });

      const stored = await Invoice.findById(invoiceId);
      expect(stored.paidAt.toISOString()).toBe(
        new Date("2024-03-15T00:00:00+05:30").toISOString(),
      );
    });

    test("totals are recomputed when items change", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          total: 99999,
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 4,
              rate: 100,
              gstRate: 5,
            },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.subtotal).toBe(400);
      expect(res.body.data.total).toBe(420);

      const medAfter = await Medicine.findById(medicine._id);
      expect(medAfter.quantity).toBe(46); // 50 - 4, old 10 restored first
    });
  });

  describe("POST /api/invoices (H-2: concurrent sales cannot oversell)", () => {
    const sell = (quantity, invoiceNumber) =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          invoiceNumber,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity,
              rate: 80,
            },
          ],
        });

    test("two overlapping sales of the whole batch: one succeeds, one is rejected", async () => {
      // Batch starts at 50 units; both requests ask for all of it.
      const results = await Promise.all([
        sell(50, "AH-RACE-A"),
        sell(50, "AH-RACE-B"),
      ]);

      const statuses = results.map((res) => res.status).sort();
      expect(statuses).toEqual([201, 400]);

      const rejected = results.find((res) => res.status === 400);
      expect(rejected.body.error.message).toMatch(/Not enough stock/i);

      const medAfter = await Medicine.findById(medicine._id);
      expect(medAfter.quantity).toBe(0);
      expect(medAfter.batches[0].quantity).toBe(0);
    });

    test("two overlapping sales that both fit are both applied", async () => {
      const results = await Promise.all([
        sell(30, "AH-RACE-C"),
        sell(20, "AH-RACE-D"),
      ]);

      expect(results.map((res) => res.status)).toEqual([201, 201]);

      // 50 - 30 - 20: neither deduction may be lost.
      const medAfter = await Medicine.findById(medicine._id);
      expect(medAfter.quantity).toBe(0);

      const invoices = await Invoice.find({
        invoiceNumber: { $in: ["AH-RACE-C", "AH-RACE-D"] },
      });
      expect(invoices).toHaveLength(2);
    });

    test("stock never goes negative under a burst of concurrent sales", async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => sell(10, `AH-BURST-${i}`)),
      );

      const created = results.filter((res) => res.status === 201);
      const rejected = results.filter((res) => res.status === 400);

      // 50 units / 10 per sale = at most 5 can succeed.
      expect(created).toHaveLength(5);
      expect(rejected).toHaveLength(3);

      const medAfter = await Medicine.findById(medicine._id);
      expect(medAfter.quantity).toBe(0);
    });
  });

  describe("H-3: undoing a sale never rewrites batch cost, MRP or expiry", () => {
    const sellWholeBatch = async () => {
      const res = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 50,
              rate: 250, // sale price, far above the batch cost of 80
            },
          ],
        });
      expect(res.status).toBe(201);
      return res.body.data._id;
    };

    test("cancelling rebuilds a removed batch from stock data, not the sale price", async () => {
      const invoiceId = await sellWholeBatch();

      // The emptied batch is cleaned up before the sale is undone.
      await Medicine.updateOne({ _id: medicine._id }, { $set: { batches: [] } });

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "cancelled" });
      expect(res.status).toBe(200);

      const medAfter = await Medicine.findById(medicine._id);
      const batch = medAfter.batches.find((b) => b.batchNumber === "BAT-INV-01");

      expect(batch.quantity).toBe(50);
      expect(batch.rate).toBe(80); // cost price, not the 250 it sold for
      expect(batch.ptr).toBe(70);
      expect(batch.mrp).toBe(100);
      expect(new Date(batch.expiryDate).toISOString()).toBe(
        new Date(originalExpiry).toISOString(),
      );
    });

    test("cancelling an intact batch touches quantity only", async () => {
      const invoiceId = await sellWholeBatch();

      // Price correction applied while the invoice was open.
      await Medicine.updateOne(
        { _id: medicine._id, "batches.batchNumber": "BAT-INV-01" },
        { $set: { "batches.$.rate": 85, "batches.$.mrp": 110 } },
      );

      await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "cancelled" });

      const batch = (await Medicine.findById(medicine._id)).batches.find(
        (b) => b.batchNumber === "BAT-INV-01",
      );
      expect(batch.quantity).toBe(50);
      expect(batch.rate).toBe(85); // correction survives the restore
      expect(batch.mrp).toBe(110);
    });

    test("an auto-allocated line stores the batch it was billed from", async () => {
      const res = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              quantity: 5,
              rate: 250,
            },
          ],
        });

      const stored = await Invoice.findById(res.body.data._id).lean();
      const line = stored.items[0];

      expect(line.batchNumber).toBe("BAT-INV-01");
      expect(line.mrp).toBe(100);
      expect(new Date(line.expiryDate).toISOString()).toBe(
        new Date(originalExpiry).toISOString(),
      );
      expect(line.sourceBatch).toMatchObject({ rate: 80, ptr: 70, mrp: 100 });
    });

    test("a rejected sale leaves no invoice behind", async () => {
      const before = await Invoice.countDocuments();

      const res = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              quantity: 500, // only 50 in stock
              rate: 250,
            },
          ],
        });

      expect(res.status).toBe(400);
      expect(await Invoice.countDocuments()).toBe(before);
    });
  });

  describe("cancelling an invoice removes it and frees its number", () => {
    const createInvoice = () =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 5,
              rate: 80,
            },
          ],
        });

    test("the invoice is removed from the database", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;

      const res = await request(app)
        .delete(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`);
      expect(res.status).toBe(200);

      expect(await Invoice.findById(invoiceId)).toBeNull();

      const list = await request(app)
        .get("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`);
      expect(list.body.data.items.map((i) => i._id)).not.toContain(invoiceId);

      const fetched = await request(app)
        .get(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`);
      expect(fetched.status).toBe(404);
    });

    test("the cancelled invoice number is handed out again", async () => {
      const created = await createInvoice();
      const usedNumber = created.body.data.invoiceNumber;

      await request(app)
        .delete(`/api/invoices/${created.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);

      const next = await request(app)
        .get("/api/invoices/generate-number")
        .set("Authorization", `Bearer ${authToken}`);

      expect(next.body.data.invoiceNumber).toBe(usedNumber);
    });

    test("marking an invoice cancelled removes it and frees its number", async () => {
      const created = await createInvoice();
      const invoiceId = created.body.data._id;
      const usedNumber = created.body.data.invoiceNumber;

      const res = await request(app)
        .put(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "cancelled" });
      expect(res.status).toBe(200);

      expect(await Invoice.findById(invoiceId)).toBeNull();

      const next = await request(app)
        .get("/api/invoices/generate-number")
        .set("Authorization", `Bearer ${authToken}`);
      expect(next.body.data.invoiceNumber).toBe(usedNumber);
    });

    test("deleting still returns the stock to inventory", async () => {
      const created = await createInvoice();
      expect((await Medicine.findById(medicine._id)).quantity).toBe(45);

      await request(app)
        .delete(`/api/invoices/${created.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);

      expect((await Medicine.findById(medicine._id)).quantity).toBe(50);
    });
  });

  describe("DELETE /api/invoices/:id", () => {
    test("deleting invoice restores stock", async () => {
      const createRes = await request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          paymentType: "credit",
          status: "pending",
          items: [
            {
              medicine: medicine._id,
              medicineName: medicine.name,
              batchNumber: "BAT-INV-01",
              quantity: 10,
              rate: 80,
            },
          ],
        });

      const invoiceId = createRes.body.data._id;

      const deleteRes = await request(app)
        .delete(`/api/invoices/${invoiceId}`)
        .set("Authorization", `Bearer ${authToken}`);

      expect(deleteRes.status).toBe(200);

      const med = await Medicine.findById(medicine._id);
      expect(med.quantity).toBe(50);
    });
  });

  describe("a sale split across batches is undone batch by batch", () => {
    let splitMed;
    const qty = async (batchNumber) =>
      (await Medicine.findById(splitMed._id)).batches.find(
        (b) => b.batchNumber === batchNumber,
      ).quantity;

    beforeEach(async () => {
      splitMed = await createTestMedicine({
        name: "Drops Split",
        batches: [
          { batchNumber: "PMH-281A", expiryDate: new Date(Date.now() + 100 * 86400000), mrp: 50, rate: 30, ptr: 28, quantity: 10 },
          { batchNumber: "PMH-275A", expiryDate: new Date(Date.now() + 200 * 86400000), mrp: 50, rate: 30, ptr: 28, quantity: 100 },
        ],
      });
    });

    const sell = (quantity) =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          customer: customer._id,
          items: [{ medicine: splitMed._id, medicineName: splitMed.name, quantity, rate: 40 }],
        });

    test("deleting it returns each share to the batch it came from", async () => {
      const res = await sell(36);
      expect(res.status).toBe(201);
      expect(await qty("PMH-281A")).toBe(0);
      expect(await qty("PMH-275A")).toBe(74);

      const stored = await Invoice.findById(res.body.data._id).lean();
      expect(stored.items[0].batchAllocations).toMatchObject([
        { batchNumber: "PMH-281A", quantity: 10 },
        { batchNumber: "PMH-275A", quantity: 26 },
      ]);

      const del = await request(app)
        .delete(`/api/invoices/${res.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);
      expect(del.status).toBe(200);

      expect(await qty("PMH-281A")).toBe(10);
      expect(await qty("PMH-275A")).toBe(100);
    });

    test("cancelling it does the same", async () => {
      const res = await sell(36);
      await request(app)
        .put(`/api/invoices/${res.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({ status: "cancelled" });

      expect(await qty("PMH-281A")).toBe(10);
      expect(await qty("PMH-275A")).toBe(100);
    });

    test("a bill saved before allocations were stored is restored from the ledger", async () => {
      const res = await sell(36);
      // Simulate a legacy invoice: only the primary batch is on the line.
      await Invoice.collection.updateOne(
        { _id: new (require("mongoose").Types.ObjectId)(res.body.data._id) },
        { $unset: { "items.0.batchAllocations": "" } },
      );

      await request(app)
        .delete(`/api/invoices/${res.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);

      expect(await qty("PMH-281A")).toBe(10);
      expect(await qty("PMH-275A")).toBe(100);
    });

    test("editing a split bill with its batch number echoed back keeps stock balanced", async () => {
      const res = await sell(36);
      const edit = await request(app)
        .put(`/api/invoices/${res.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          items: [
            {
              medicine: splitMed._id,
              medicineName: splitMed.name,
              batchNumber: "PMH-281A", // what the form sends back
              quantity: 36,
              rate: 40,
            },
          ],
        });

      expect(edit.status).toBe(200);
      expect(await qty("PMH-281A")).toBe(0);
      expect(await qty("PMH-275A")).toBe(74);
    });
  });

  describe("expired batches are not sold", () => {
    const DAY = 86400000;
    const inDays = (days) => new Date(Date.now() + days * DAY);
    let med;

    const batch = (batchNumber, days, quantity = 50) => ({
      batchNumber,
      expiryDate: inDays(days),
      mrp: 50,
      rate: 30,
      ptr: 28,
      quantity,
    });
    const qty = async (batchNumber) =>
      (await Medicine.findById(med._id)).batches.find((b) => b.batchNumber === batchNumber)
        .quantity;
    const expire = (batchNumber) =>
      Medicine.collection.updateOne(
        { _id: med._id, "batches.batchNumber": batchNumber },
        { $set: { "batches.$.expiryDate": inDays(-5) } },
      );
    const line = (quantity, batchNumber) => ({
      medicine: med._id,
      medicineName: med.name,
      quantity,
      rate: 40,
      ...(batchNumber ? { batchNumber } : {}),
    });
    const sell = (...items) =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ customer: customer._id, items });
    const update = (id, body) =>
      request(app)
        .put(`/api/invoices/${id}`)
        .set("Authorization", `Bearer ${authToken}`)
        .send(body);

    beforeEach(async () => {
      med = await createTestMedicine({
        name: "Mixed Stock",
        batches: [batch("OLD", -30), batch("NEW", 200)],
      });
    });

    test("automatic picking skips the expired batch", async () => {
      const res = await sell(line(15));
      expect(res.status).toBe(201);
      expect(res.body.data.items[0].batchNumber).toBe("NEW");
      expect(await qty("OLD")).toBe(50);
      expect(await qty("NEW")).toBe(35);
    });

    test("expired units do not count towards what is available", async () => {
      const res = await sell(line(60));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(
        "Not enough stock for Mixed Stock. Requested 60, available 50. Another 50 in stock can't be sold because they have expired.",
      );
      expect(await Invoice.countDocuments()).toBe(0);
      expect(await qty("NEW")).toBe(50);
    });

    test("naming the expired batch is refused with the reason", async () => {
      const res = await sell(line(5, "old"));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(
        /^Batch OLD of Mixed Stock expired on .+ and can't be sold\. Choose another batch\.$/,
      );
      expect(await qty("OLD")).toBe(50);
    });

    test("a batch can still be sold on its expiry day", async () => {
      med = await createTestMedicine({ name: "Last Day", batches: [batch("TODAY", 0)] });
      expect((await sell(line(5, "TODAY"))).status).toBe(201);
      expect(await qty("TODAY")).toBe(45);
    });

    test("a bill can be marked paid after its batch expires", async () => {
      const sale = await sell(line(10, "NEW"));
      await expire("NEW");

      const res = await update(sale.body.data._id, { status: "paid" });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("paid");
      expect(await qty("NEW")).toBe(40);
    });

    test("an edited bill keeps its expired units but cannot take more", async () => {
      const sale = await sell(line(10, "NEW"));
      await expire("NEW");
      const id = sale.body.data._id;

      expect((await update(id, { items: [line(8, "NEW")] })).status).toBe(200);
      expect(await qty("NEW")).toBe(42);

      const more = await update(id, { items: [line(9, "NEW")] });
      expect(more.status).toBe(400);
      expect(more.body.error.message).toContain("This bill can keep the 8 it already has");
    });

    test("the kept units can only be claimed once across lines", async () => {
      const sale = await sell(line(10, "NEW"));
      await expire("NEW");

      const res = await update(sale.body.data._id, { items: [line(10, "NEW"), line(10, "NEW")] });
      expect(res.status).toBe(400);
    });

    test("a split bill can be saved again after its first batch expires", async () => {
      med = await createTestMedicine({
        name: "Split Stock",
        batches: [batch("FIRST", 10, 10), batch("SECOND", 200)],
      });
      const sale = await sell(line(36));
      // Units returned to FIRST since the sale must not be sold on.
      await Medicine.collection.updateOne(
        { _id: med._id, "batches.batchNumber": "FIRST" },
        { $set: { "batches.$.quantity": 4 } },
      );
      await expire("FIRST");

      const res = await update(sale.body.data._id, { items: [line(40, "FIRST")] });
      expect(res.status).toBe(200);
      expect(await qty("FIRST")).toBe(4);
      expect(await qty("SECOND")).toBe(20);
    });

    test("deleting a sale puts units back into an expired batch", async () => {
      const sale = await sell(line(10, "NEW"));
      await expire("NEW");
      const res = await request(app)
        .delete(`/api/invoices/${sale.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);
      expect(res.status).toBe(200);
      expect(await qty("NEW")).toBe(50);
    });

    test("a paid purchase of a batch that has expired can still be undone", async () => {
      const buy = () =>
        request(app)
          .post("/api/invoices")
          .set("Authorization", `Bearer ${authToken}`)
          .send({
            invoiceType: "purchase",
            supplier: "Acme",
            supplierContact: "9876543210",
            status: "paid",
            items: [{ ...line(20, "OLD"), expiryDate: inDays(-30), mrp: 50 }],
          });

      const first = await buy();
      expect(first.status).toBe(201);
      expect(await qty("OLD")).toBe(70);
      expect((await update(first.body.data._id, { status: "pending" })).status).toBe(200);
      expect(await qty("OLD")).toBe(50);

      const second = await buy();
      const del = await request(app)
        .delete(`/api/invoices/${second.body.data._id}`)
        .set("Authorization", `Bearer ${authToken}`);
      expect(del.status).toBe(200);
      expect(await qty("OLD")).toBe(50);
    });
  });
});
