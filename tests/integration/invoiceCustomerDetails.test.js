const request = require("supertest");
const app = require("../../app");
const Customer = require("../../src/models/customer.model");
const Invoice = require("../../src/models/invoice.model");
const {
  createInvoiceRecord,
  updateInvoiceRecord,
} = require("../../src/services/invoice.service");
const { createTestUser, createTestCustomer, createTestMedicine } = require("./helpers");

describe("Customer details saved on sale invoices", () => {
  let token;
  let customer;
  let medicine;

  const api = (method, url, body) =>
    request(app)[method](url).set("Authorization", `Bearer ${token}`).send(body);

  const bill = async (overrides = {}) => {
    const res = await api("post", "/api/invoices", {
      customer: customer._id,
      paymentType: "credit",
      invoiceDate: "2026-05-10",
      items: [
        { medicine: medicine._id, medicineName: medicine.name, quantity: 1, rate: 80 },
      ],
      ...overrides,
    });
    expect(res.status).toBe(201);
    return res.body.data;
  };

  const getBill = async (id) => (await api("get", `/api/invoices/${id}`)).body.data;

  const renew = async (changes = { dlNo: "DL-NEW" }) => {
    const res = await api("put", `/api/customers/${customer._id}`, changes);
    expect(res.status).toBe(200);
  };

  beforeEach(async () => {
    ({ token } = await createTestUser());
    customer = await createTestCustomer({ dlNo: "DL-OLD", gstin: "07AAAAA1111A1Z5" });
    medicine = await createTestMedicine();
  });

  test("renewing a licence changes new bills only", async () => {
    const old = await bill();
    await renew();
    const fresh = await bill();

    expect((await getBill(old._id)).customer).toMatchObject({
      _id: String(customer._id),
      dlNo: "DL-OLD",
    });
    expect((await getBill(fresh._id)).customer.dlNo).toBe("DL-NEW");

    const list = await api("get", "/api/invoices");
    const listed = list.body.data.items.find((item) => item._id === old._id);
    expect(listed.customer.dlNo).toBe("DL-OLD");
  });

  test("editing an old bill keeps its details", async () => {
    const old = await bill();
    await renew();
    const res = await api("put", `/api/invoices/${old._id}`, {
      customer: customer._id,
      notes: "edited",
      customerDetails: { dlNo: "FORGED" },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.customer.dlNo).toBe("DL-OLD");
  });

  test("moving a bill to another customer takes that customer's details", async () => {
    const old = await bill();
    const other = await createTestCustomer({ dlNo: "DL-OTHER" });
    const res = await api("put", `/api/invoices/${old._id}`, { customer: other._id });

    expect(res.body.data.customer).toMatchObject({
      _id: String(other._id),
      name: other.name,
      dlNo: "DL-OTHER",
    });
  });

  test("refreshCustomerDetails updates that bill alone", async () => {
    const first = await bill();
    const second = await bill();
    await renew();
    const res = await api("put", `/api/invoices/${first._id}`, {
      refreshCustomerDetails: true,
    });

    expect(res.body.data.customer.dlNo).toBe("DL-NEW");
    expect((await getBill(second._id)).customer.dlNo).toBe("DL-OLD");
  });

  test("details in a create request are ignored", async () => {
    const created = await bill({ customerDetails: { name: "X", dlNo: "FORGED" } });
    expect(created.customer.dlNo).toBe("DL-OLD");
  });

  test("a detail the customer lacked when billed stays blank", async () => {
    await Customer.updateOne({ _id: customer._id }, { $unset: { dlNo: "" } });
    const old = await bill();
    await renew();
    expect((await getBill(old._id)).customer.dlNo).toBeUndefined();
  });

  describe("bills issued before details were saved", () => {
    let old;

    beforeEach(async () => {
      old = await bill();
      await Invoice.collection.updateMany({}, { $unset: { customerDetails: "" } });
    });

    test("keep the old licence when the customer is edited", async () => {
      await renew();
      expect((await getBill(old._id)).customer.dlNo).toBe("DL-OLD");
    });

    test("keep the customer's details when the customer is deleted", async () => {
      await api("delete", `/api/customers/${customer._id}`);
      expect((await getBill(old._id)).customer).toMatchObject({
        name: customer.name,
        dlNo: "DL-OLD",
      });
    });
  });

  test("GST returns use the GSTIN printed on the bill", async () => {
    const old = await bill();
    await renew({ gstin: "07BBBBB2222B1Z5" });

    const res = await api("get", "/api/gst/quarterly-summary?financialYear=2026&quarter=1");
    expect(res.status).toBe(200);
    const row = res.body.data.invoices.find((item) => item._id === old._id);
    expect(row.customerGstin).toBe("07AAAAA1111A1Z5");
  });

  test("a bill can be found by the name it was issued under", async () => {
    const old = await bill();
    const originalName = customer.name;
    await renew({ name: "Renamed Store" });
    const res = await api(
      "get",
      `/api/invoices?search=${encodeURIComponent(originalName)}`,
    );
    expect(res.body.data.items.map((item) => item._id)).toEqual([old._id]);
  });

  test("the service used by the Telegram bot returns saved details", async () => {
    const created = await createInvoiceRecord({
      customer: customer._id,
      paymentType: "credit",
      items: [
        { medicine: medicine._id, medicineName: medicine.name, quantity: 1, rate: 80 },
      ],
    });
    await renew();
    const edited = await updateInvoiceRecord(created._id, { notes: "x" });
    expect(edited.customer.dlNo).toBe("DL-OLD");
  });
});
