import branchRoutes from "../src/routes/branches.routes.js";
import inventoryRoutes from "../src/routes/inventory.routes.js";
import workforceRoutes from "../src/routes/workforce.routes.js";
import restaurantRoutes from "../src/routes/restaurant.routes.js";
import hotelRoutes from "../src/routes/hotel.routes.js";
import cashflowRoutes, { lineKey } from "../src/routes/cashflow.routes.js";
import Product from "../src/models/Product.js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import posRoutes from "../src/routes/pos.routes.js";
import dashboardRoutes from "../src/routes/dashboard.routes.js";
import analyticsRoutes from "../src/routes/analytics.routes.js";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Fastify from "fastify";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import authPlugin from "../src/plugins/auth.js";
import operations from "../src/routes/fuel-operations.routes.js";
import controllerRoutes from "../src/fuel/controller.js";
import legacyRoutes from "../src/routes/fuel.routes.js";
import "../src/models/Branch.js";
import User from "../src/models/User.js";
import Outlet from "../src/models/Outlet.js";
import Customer from "../src/models/Customer.js";
import Journal from "../src/models/JournalEntry.js";
import {
  models,
  Tank,
  Nozzle,
  Period,
  Company,
  FuelSale,
  Payment,
  Audit,
  Adjustment,
} from "../src/fuel/models.js";
let repl, app, token, station, tank, nozzle, other, company;
async function req(
  path,
  body,
  expected = 200,
  key = randomUUID(),
  auth = token,
) {
  const r = await app.inject({
    method: body === undefined ? "GET" : "POST",
    url: "/api/fuel/operations" + path,
    headers: { authorization: `Bearer ${auth}`, "idempotency-key": key },
    ...(body === undefined ? {} : { payload: body }),
  });
  assert.equal(r.statusCode, expected, `${path}: ${r.body}`);
  return r.json();
}
const open = (mode = "summary", n = nozzle, opening = "0") =>
  req("/periods", { nozzle: n._id, mode, opening });
const sale = (p, litres, extra = {}) =>
  req("/sales", {
    period: p._id,
    litres,
    sourceRef: randomUUID(),
    eventKey: randomUUID(),
    ...extra,
  });
const close = (p, closing, cash, extra = {}) =>
  req(`/periods/${p._id}/close`, {
    closing,
    collections: { cash, momo: "0", card: "0" },
    ...extra,
  });
async function post(p) {
  await req(`/periods/${p._id}/submit`, {});
  await req(`/periods/${p._id}/approve`, { reason: "TEST FIXTURE reviewed" });
  return req(`/periods/${p._id}/post`, { reason: "TEST FIXTURE approved" });
}
async function setup(code) {
  const branch = await mongoose
    .model("Branch")
    .create({
      name: `TEST ONLY ${code}`,
      code: `TEST-${code}`,
      city: "TEST ONLY",
      type: "Filling Station",
    });
  const outlet = await Outlet.create({
    branch: branch._id,
    name: `TEST ONLY ${code}`,
    code: `TEST-${code}`,
    division: "fuel",
    runs24Hours: true,
  });
  const station = await req("/stations", {
    outlet: String(outlet._id),
    code: `TEST-${code}`,
    name: "TEST ONLY",
    timeZone: "Africa/Accra",
    confirmLegacyReviewed: true,
    reason: "TEST FIXTURE CUTOVER",
  });
  const tank = await req(`/stations/${station._id}/tanks`, {
    code: "TEST-T1",
    name: "TEST ONLY",
    fuelType: "diesel",
    capacity: "10000",
  });
  await req(`/stations/${station._id}/stock`, {
    tank: tank._id,
    kind: "opening",
    litres: "1000",
    confirmReviewed: true,
    reference: "TEST ONLY",
    reason: "TEST FIXTURE OPENING",
  });
  const nozzle = await req(`/stations/${station._id}/nozzles`, {
    pumpCode: "TEST-P1",
    code: "TEST-N1",
    tank: tank._id,
    meterPrecision: 3,
    rollover: "10000",
  });
  await req(`/nozzles/${nozzle._id}/meter-event`, {
    kind: "baseline",
    reading: "0",
    reason: "TEST FIXTURE BASELINE",
  });
  await req(`/stations/${station._id}/prices`, {
    fuelType: "diesel",
    price: "10",
    reason: "TEST FIXTURE PRICE",
  });
  return { station, tank, nozzle };
}
before(
  async () => {
    process.env.JWT_SECRET = "TEST-ONLY-SECRET-NOT-PRODUCTION-12345678";
    repl = await MongoMemoryReplSet.create({
      binary: { version: process.env.TEST_MONGO_VERSION || "7.0.14" },
      replSet: {
        count: 1,
        storageEngine: "wiredTiger",
        args: [
          "--nounixsocket",
          "--setParameter",
          "diagnosticDataCollectionEnabled=false",
        ],
      },
    });
    await mongoose.connect(repl.getUri("admabs_fuel_TEST_ONLY"));
    for (const m of Object.values(models)) await m.init();
    await Promise.all([Journal.init(), User.init(), Outlet.init()]);
    app = Fastify();
    await app.register(authPlugin);
    await app.register(operations);
    await app.register(controllerRoutes);
    await app.register(legacyRoutes);
    await app.register(dashboardRoutes);
    await app.register(posRoutes);
    await app.register(branchRoutes);
    await app.register(inventoryRoutes);
    await app.register(workforceRoutes);
    await app.register(restaurantRoutes);
    await app.register(hotelRoutes);
    await app.register(cashflowRoutes);
    await app.register(analyticsRoutes);
    await app.ready();
  },
  { timeout: 180000 },
);
after(async () => {
  if (app) await app.close();
  await mongoose.disconnect();
  if (repl) await repl.stop();
});
beforeEach(async () => {
  for (const c of Object.values(mongoose.connection.collections))
    await c.deleteMany({});
  const user = await User.create({
    name: "TEST ONLY ADMIN",
    username: "test-only-admin",
    passwordHash: "TEST ONLY",
    role: "super_admin",
  });
  token = app.jwt.sign({ id: String(user._id), role: "super_admin" });
  ({ station, tank, nozzle } = await setup("A"));
  other = await setup("B");
  company = await req("/companies", {
    accountCode: "TEST-CO",
    name: "TEST ONLY COMPANY",
    stations: [station._id, other.station._id],
    fuelTypes: ["diesel"],
    termsDays: 30,
    creditLimit: "1000",
    reason: "TEST FIXTURE ACCOUNT",
  });
});
test("summary posts stock and revenue exactly once", async () => {
  const p = await open();
  const c = await close(p, "100", "1000");
  assert.equal(c.reconciliation.derivedMl, 100000);
  await post(p);
  assert.equal((await Tank.findById(tank._id)).bookMl, 900000);
  assert.equal(await FuelSale.countDocuments(), 0);
  assert.equal(await Journal.countDocuments({ sourceId: p._id }), 1);
  await req(`/periods/${p._id}/post`, { reason: "TEST duplicate" }, 409);
  assert.equal((await Tank.findById(tank._id)).bookMl, 900000);
  assert.equal((await open("summary", nozzle, "100")).openingMl, 100000);
});
test("individual sale deduction is not repeated at shift posting", async () => {
  const p = await open("individual");
  await sale(p, "100", { payments: [{ method: "cash", amount: "1000" }] });
  await close(p, "100", "1000");
  await post(p);
  assert.equal((await Tank.findById(tank._id)).bookMl, 900000);
  assert.equal(await Journal.countDocuments(), 1);
});
test("mixed prepaid/credit/walk-in and partial/manual allocations", async () => {
  const receipt = await req(`/companies/${company._id}/payments`, {
    station: station._id,
    amount: "200",
    method: "bank",
    allocationMode: "on_account",
  });
  const p = await open();
  const inv = await sale(p, "50", {
    company: company._id,
    prepaid: "100",
    payments: [{ method: "momo", amount: "100" }],
  });
  assert.equal(inv.creditCents, 30000);
  assert.equal((await Payment.findById(receipt._id)).unappliedCents, 10000);
  await close(p, "100", "600");
  await post(p);
  await req(`/companies/${company._id}/payments`, {
    station: station._id,
    amount: "150",
    method: "cash",
    allocationMode: "oldest",
  });
  await req(`/payments/${receipt._id}/allocate`, {
    allocationMode: "manual",
    allocations: [{ invoice: inv._id, amount: "50" }],
    reason: "TEST allocation",
  });
  const co = await Company.findById(company._id);
  assert.equal(co.debtCents, 10000);
  assert.equal(co.advanceCents, 5000);
  const revenue = (await Journal.find())
    .flatMap((j) => j.lines)
    .filter((l) => l.accountCode === "4100")
    .reduce((n, l) => n + l.credit - l.debit, 0);
  assert.equal(revenue, 1000);
});
test("concurrent purchases across stations enforce one global credit limit", async () => {
  await Company.updateOne(
    { _id: company._id },
    { $set: { limitCents: 10000 } },
  );
  const a = await open();
  const b = await open("summary", other.nozzle);
  const results = await Promise.all(
    [a, b].map((p) =>
      app.inject({
        method: "POST",
        url: "/api/fuel/operations/sales",
        headers: {
          authorization: `Bearer ${token}`,
          "idempotency-key": randomUUID(),
        },
        payload: {
          period: p._id,
          litres: "8",
          company: company._id,
          sourceRef: randomUUID(),
          eventKey: randomUUID(),
        },
      }),
    ),
  );
  assert.equal(results.filter((r) => r.statusCode === 200).length, 1);
  assert.equal((await Company.findById(company._id)).debtCents, 8000);
  assert.equal(await FuelSale.countDocuments(), 1);
});
test("price boundary required; both prices value their own litres", async () => {
  const p = await open();
  await req(
    `/stations/${station._id}/prices`,
    { fuelType: "diesel", price: "12", reason: "TEST price" },
    409,
  );
  await req(`/stations/${station._id}/prices`, {
    fuelType: "diesel",
    price: "12",
    boundaries: [{ period: p._id, reading: "50" }],
    reason: "TEST price",
  });
  const c = await close(p, "100", "1100");
  assert.equal(c.reconciliation.expectedCents, 110000);
  await post(p);
});
test("rollover, reset, replacement and overlap protection", async () => {
  await req(`/nozzles/${nozzle._id}/meter-event`, {
    kind: "replacement",
    reading: "9990",
    reason: "TEST replacement",
  });
  const p = await open("summary", nozzle, "9990");
  await req(
    "/periods",
    { nozzle: nozzle._id, mode: "summary", opening: "9990" },
    409,
  );
  await req(
    `/periods/${p._id}/close`,
    { closing: "10", collections: { cash: "200", momo: "0", card: "0" } },
    400,
  );
  const c = await close(p, "10", "200", {
    rollover: true,
    reason: "TEST supervised rollover",
  });
  assert.equal(c.reconciliation.grossMl, 20000);
  await post(p);
  await req(`/nozzles/${nozzle._id}/meter-event`, {
    kind: "reset",
    reading: "0",
    reason: "TEST reset after posting",
  });
});
test("approved calibration and linked tank return", async () => {
  const p = await open();
  const m = await req(`/periods/${p._id}/non-sale`, {
    kind: "calibration",
    litres: "5",
    reason: "TEST calibration",
  });
  await req(`/movements/${m._id}/approve`, { reason: "TEST verified" });
  await close(p, "100", "950");
  await post(p);
  assert.equal((await Tank.findById(tank._id)).bookMl, 900000);
  await req(`/stations/${station._id}/stock`, {
    tank: tank._id,
    kind: "return",
    linkedMovement: m._id,
    litres: "5",
    reference: "TEST return",
    reason: "TEST fuel returned",
  });
  assert.equal((await Tank.findById(tank._id)).bookMl, 905000);
  await req(
    `/stations/${station._id}/stock`,
    {
      tank: tank._id,
      kind: "return",
      linkedMovement: m._id,
      litres: "1",
      reference: "TEST duplicate",
      reason: "TEST extra return",
    },
    400,
  );
});
test("idempotency and cross-source event reference prevent duplicate stock/revenue", async () => {
  const p = await open("individual");
  const key = randomUUID();
  const body = {
    period: p._id,
    litres: "1",
    payments: [{ method: "cash", amount: "10" }],
    sourceRef: "TEST-REF",
    eventKey: "TEST-EVENT",
  };
  const a = await req("/sales", body, 200, key);
  const b = await req("/sales", body, 200, key);
  assert.equal(a._id, b._id);
  await req("/sales", { ...body, litres: "2" }, 409, key);
  await req("/sales", { ...body, sourceRef: "TEST-REF-OTHER" }, 409);
  assert.equal(await FuelSale.countDocuments(), 1);
  assert.equal((await Tank.findById(tank._id)).bookMl, 999000);
});
test("unexplained litres block submission", async () => {
  const p = await open("individual");
  await sale(p, "1", { payments: [{ method: "cash", amount: "10" }] });
  await close(p, "2", "10");
  await req(`/periods/${p._id}/submit`, {}, 409);
});
test("correction audit and financial period reversal preserve meter/stock", async () => {
  const p = await open();
  await close(p, "10", "100");
  await req(`/periods/${p._id}/reopen`, { reason: "TEST correct closing" });
  await close(p, "20", "200");
  await post(p);
  await req(`/periods/${p._id}/reverse`, { reason: "TEST financial reversal" });
  assert.equal(await Audit.countDocuments({ action: "closing_correction" }), 1);
  assert.equal((await Tank.findById(tank._id)).bookMl, 980000);
  assert.equal((await Period.findById(p._id)).status, "reversed");
});
test("current DB permissions and branch restrictions override stale JWT grants", async () => {
  const u = await User.create({
    name: "TEST ONLY FUEL",
    username: "test-only-fuel",
    passwordHash: "TEST ONLY",
    role: "fuel",
    branches: [station.branch],
    outlets: [station.outlet],
  });
  const t = app.jwt.sign({ id: String(u._id), role: "super_admin" });
  await req(`/stations/${other.station._id}`, undefined, 404, undefined, t);
  await req(
    `/stations/${station._id}/tanks`,
    { code: "BAD", name: "BAD", fuelType: "diesel", capacity: "1000" },
    403,
    undefined,
    t,
  );
  await User.updateOne(
    { _id: u._id },
    { $set: { permissions: ["fuel.equipment.configure"] } },
  );
  await req(
    `/stations/${station._id}/tanks`,
    {
      code: "TEST-NEW",
      name: "TEST ONLY",
      fuelType: "diesel",
      capacity: "1000",
    },
    200,
    undefined,
    t,
  );
});
test("reviewed opening debt allocation and receipt reversal", async () => {
  const a = await req(`/companies/${company._id}/adjustments`, {
    station: station._id,
    kind: "opening_debt",
    amount: "100",
    dueAt: "2026-01-01",
    reference: "TEST opening",
    confirmReviewed: true,
    reason: "TEST reviewed debt",
  });
  const p = await req(`/companies/${company._id}/payments`, {
    station: station._id,
    amount: "40",
    method: "bank",
    allocationMode: "oldest",
  });
  assert.equal((await Adjustment.findById(a._id)).dueCents, 6000);
  await req(`/payments/${p._id}/reverse`, { reason: "TEST receipt reversal" });
  assert.equal((await Adjustment.findById(a._id)).dueCents, 10000);
  assert.equal((await Company.findById(company._id)).debtCents, 10000);
});
test("physical dip never overwrites book stock; legacy writes locked after cutover", async () => {
  await req(`/stations/${station._id}/dips`, { tank: tank._id, litres: "990" });
  assert.equal((await Tank.findById(tank._id)).bookMl, 1000000);
  const r = await app.inject({
    method: "POST",
    url: "/api/fuel/tanks",
    headers: { authorization: `Bearer ${token}` },
    payload: { outlet: station.outlet },
  });
  assert.equal(r.statusCode, 409);
});
test("equipment authentication and disabled live ingestion", async () => {
  const c = await req(`/stations/${station._id}/connections`, {
    code: "TEST-CONTROLLER",
  });
  let r = await app.inject({
    method: "POST",
    url: `/api/fuel/controller/${c.connection._id}/events`,
    payload: {},
  });
  assert.equal(r.statusCode, 401);
  r = await app.inject({
    method: "POST",
    url: `/api/fuel/controller/${c.connection._id}/events`,
    headers: { "x-equipment-secret": c.secret },
    payload: { sourceRef: "TEST-EVENT", eventKey: "TEST-EVENT" },
  });
  assert.equal(r.statusCode, 423);
  assert.equal(await FuelSale.countDocuments(), 0);
});
test("sale entry-error reversal restores only erroneous stock and permits corrected reconciliation", async () => {
  const p = await open("individual");
  const bad = await sale(p, "20", {
    payments: [{ method: "cash", amount: "200" }],
  });
  await req(`/sales/${bad._id}/reverse`, {
    entryError: true,
    reason: "TEST incorrect entry; dispensing did not occur",
  });
  assert.equal((await Tank.findById(tank._id)).bookMl, 1000000);
  await sale(p, "10", { payments: [{ method: "cash", amount: "100" }] });
  await close(p, "10", "100");
  await post(p);
  assert.equal((await Tank.findById(tank._id)).bookMl, 990000);
  const revenue = (await Journal.find())
    .flatMap((j) => j.lines)
    .filter((l) => l.accountCode === "4100")
    .reduce((n, l) => n + l.credit - l.debit, 0);
  assert.equal(revenue, 100);
});
test("prepaid reversal restores receipt advance with an allocation history", async () => {
  const receipt = await req(`/companies/${company._id}/payments`, {
    station: station._id,
    amount: "100",
    method: "cash",
    allocationMode: "on_account",
  });
  const p = await open("individual");
  const inv = await sale(p, "10", { company: company._id, prepaid: "100" });
  await req(`/sales/${inv._id}/reverse`, {
    entryError: true,
    reason: "TEST prepaid entry error",
  });
  assert.equal((await Company.findById(company._id)).advanceCents, 10000);
  assert.equal((await Payment.findById(receipt._id)).unappliedCents, 10000);
  await req(`/payments/${receipt._id}/reverse`, {
    reason: "TEST payment reversed after prepaid correction",
  });
  assert.equal((await Company.findById(company._id)).advanceCents, 0);
});
test("overdue reviewed debt blocks credit without a reasoned override", async () => {
  await req(`/companies/${company._id}/adjustments`, {
    station: station._id,
    kind: "opening_debt",
    amount: "100",
    dueAt: "2020-01-01",
    reference: "TEST opening",
    confirmReviewed: true,
    reason: "TEST reviewed debt",
  });
  const p = await open();
  await req(
    "/sales",
    {
      period: p._id,
      litres: "1",
      company: company._id,
      sourceRef: "TEST overdue",
      eventKey: "TEST overdue",
    },
    400,
  );
  const inv = await sale(p, "1", {
    company: company._id,
    reason: "TEST override approved against reviewed authorisation",
  });
  assert.equal(inv.creditCents, 1000);
  assert.equal(await Audit.countDocuments({ action: "credit_override" }), 1);
});
test("report aggregates, accounting revenue and linked stock return remain separate", async () => {
  const p = await open("individual");
  const inv = await sale(p, "10", {
    payments: [{ method: "cash", amount: "100" }],
  });
  await close(p, "10", "100");
  await post(p);
  const report = await req(`/reports?station=${station._id}`);
  assert.equal(report.salesByNozzleShift[0].litresMl, 10000);
  await req(`/stations/${station._id}/stock`, {
    tank: tank._id,
    kind: "return",
    linkedSale: inv._id,
    litres: "2",
    reference: "TEST physical return",
    reason: "TEST returned fuel received",
  });
  assert.equal((await Tank.findById(tank._id)).bookMl, 992000);
  const { fuelFinancials } = await import("../src/fuel/reporting.js");
  const financial = await fuelFinancials(
    {},
    new Date("2000-01-01"),
    new Date("2100-01-01"),
  );
  assert.equal(financial.revenue, 100);
});
test("verified test adapter queues duplicate events once and quarantines out-of-order retry", async () => {
  const { Connection, Inbox } = await import("../src/fuel/models.js");
  const p = await open("individual");
  const c = await req(`/stations/${station._id}/connections`, {
    code: "TEST ADAPTER ONLY",
  });
  await Connection.updateOne(
    { _id: c.connection._id },
    {
      $set: {
        enabled: true,
        verifiedModel: "TEST ONLY SIMULATOR",
        mapping: { "TEST-NOZZLE": { period: p._id } },
      },
    },
  );
  const event = {
    sourceRef: "TEST-CONTROLLER-1",
    eventKey: "TEST-CROSS-SOURCE-1",
    equipmentId: "TEST-NOZZLE",
    payload: {
      litres: "1",
      payments: [{ method: "cash", amount: "10" }],
      transactionAt: new Date().toISOString(),
    },
  };
  const inject = (body) =>
    app.inject({
      method: "POST",
      url: `/api/fuel/controller/${c.connection._id}/events`,
      headers: { "x-equipment-secret": c.secret },
      payload: body,
    });
  let r = await inject(event);
  assert.equal(r.statusCode, 202, r.body);
  const inbox = r.json();
  r = await inject(event);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(await Inbox.countDocuments(), 1);
  r = await inject({ ...event, payload: { ...event.payload, litres: "2" } });
  assert.equal(r.statusCode, 409);
  await req(`/inbox/${inbox._id}/retry`, {});
  assert.equal(await FuelSale.countDocuments(), 1);
  r = await inject({
    ...event,
    sourceRef: "TEST-LATE",
    eventKey: "TEST-LATE",
    payload: { ...event.payload, transactionAt: "2020-01-01T00:00:00Z" },
  });
  assert.equal(r.statusCode, 202);
  await req(`/inbox/${r.json()._id}/retry`, {}, 409);
  assert.equal((await Inbox.findById(r.json()._id)).status, "failed");
  assert.equal(await FuelSale.countDocuments(), 1);
});
test("additive migration dry run and repeat application preserve customer balances and transactions", async () => {
  const existing = await Customer.create({
    name: "TEST ONLY LEGACY CUSTOMER",
    balance: 42,
  });
  const env = {
    ...process.env,
    MONGODB_URI: repl.getUri("admabs_fuel_TEST_ONLY"),
  };
  const run = (args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ["src/utils/migrate-fuel-operations.js", ...args],
        { env, encoding: "utf8" },
      ),
    );
  assert.equal(run([]).mode, "READ-ONLY REVIEW");
  assert.equal(run(["--apply"]).historicalRecordsChanged, false);
  assert.equal(run(["--apply"]).openingBalancesCopied, false);
  assert.equal((await Customer.findById(existing._id)).balance, 42);
  assert.equal(await FuelSale.countDocuments(), 0);
});
test("existing dashboard includes fuel revenue once and preserves retail costs and legacy balances", async () => {
  const Sale = (await import("../src/models/Sale.js")).default;
  await Sale.create({
    invoiceNumber: "TEST-RETAIL",
    branch: station.branch,
    outlet: station.outlet,
    subtotal: 100,
    tax: 0,
    total: 100,
    items: [
      {
        name: "TEST ONLY TYRE",
        category: "Tyre",
        price: 100,
        cost: 60,
        qty: 1,
      },
    ],
    status: "posted",
  });
  await Customer.create({ name: "TEST ONLY LEGACY BALANCE", balance: 30 });
  const p = await open("individual");
  await sale(p, "10", { payments: [{ method: "cash", amount: "100" }] });
  let r = await app.inject({
    method: "GET",
    url: "/api/dashboard",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(r.statusCode, 200, r.body);
  const dash = r.json();
  assert.equal(dash.revenue, 200);
  assert.equal(dash.grossProfit, 40);
  assert.equal(dash.receivables, 30);
  assert.equal(dash.fuelRevenue, 100);
  assert.equal(dash.profitExcludesFuel, true);
  r = await app.inject({
    method: "GET",
    url: "/api/analytics/financial",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().summary.revenue, 200);
  assert.equal(r.json().summary.grossProfit, 40);
});
test("production writes fail closed if idempotency unique index has not been migrated", async () => {
  const { RequestKey } = models;
  await RequestKey.collection.dropIndex("key_1");
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const check = Fastify();
  try {
    await check.register(authPlugin);
    await check.register(operations);
    await check.ready();
    const r = await check.inject({
      method: "POST",
      url: `/api/fuel/operations/stations/${station._id}/tanks`,
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": randomUUID(),
      },
      payload: {
        code: "TEST FAIL CLOSED",
        name: "TEST ONLY",
        fuelType: "diesel",
        capacity: "1",
      },
    });
    assert.equal(r.statusCode, 503, r.body);
    const prepared = await check.inject({ method: "POST", url: "/api/fuel/operations/prepare", headers: { authorization: `Bearer ${token}` }, payload: {} });
    assert.equal(prepared.statusCode, 200, prepared.body);
    const boot = await check.inject({ method: "GET", url: "/api/fuel/operations/bootstrap", headers: { authorization: `Bearer ${token}` } });
    assert.equal(boot.json().schemaReady, true);
    assert.equal((await Tank.findById(tank._id)).bookMl, 1000000);
  } finally {
    if (prior === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prior;
    await check.close();
    await RequestKey.createIndexes();
  }
});
test("authorised vehicle/driver policy and daily limits are enforced on the server", async () => {
  await req(`/companies/${company._id}/configure`, {
    station: station._id,
    requireVehicle: true,
    requireDriver: true,
    requireAuthorisation: true,
    reason: "TEST vehicle controls",
  });
  const vehicle = await req(`/companies/${company._id}/vehicles`, {
    station: station._id,
    registration: "TEST VEHICLE",
    dailyLitres: "5",
  });
  const driver = await req(`/companies/${company._id}/drivers`, {
    station: station._id,
    name: "TEST ONLY DRIVER",
  });
  const p = await open();
  await req(
    "/sales",
    {
      period: p._id,
      litres: "1",
      company: company._id,
      sourceRef: "TEST missing vehicle",
      eventKey: "TEST missing vehicle",
    },
    400,
  );
  await sale(p, "5", {
    company: company._id,
    vehicle: vehicle._id,
    driver: driver._id,
    authorisation: "TEST PO",
  });
  await req(
    "/sales",
    {
      period: p._id,
      litres: "1",
      company: company._id,
      vehicle: vehicle._id,
      driver: driver._id,
      authorisation: "TEST PO",
      sourceRef: "TEST over daily",
      eventKey: "TEST over daily",
    },
    409,
  );
  assert.equal((await Company.findById(company._id)).debtCents, 5000);
  assert.equal(await FuelSale.countDocuments(), 1);
});
test("fuel cutover locks generic POS dispensing while preserving retail checkout", async () => {
  const Product = (await import("../src/models/Product.js")).default;
  const fuel = await Product.create({
    name: "TEST ONLY LEGACY FUEL",
    code: "TEST-FUEL",
    category: "Fuel",
    branch: station.branch,
    outlet: station.outlet,
    qty: 100,
    price: 10,
    cost: 5,
  });
  const tyre = await Product.create({
    name: "TEST ONLY TYRE",
    code: "TEST-TYRE",
    category: "Tyre",
    branch: station.branch,
    outlet: station.outlet,
    qty: 10,
    price: 100,
    cost: 60,
  });
  const buy = (product) =>
    app.inject({
      method: "POST",
      url: "/api/sales",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        branch: station.branch,
        outlet: station.outlet,
        taxRate: 0,
        items: [
          {
            product: String(product._id),
            name: product.name,
            qty: 1,
            price: product.price,
          },
        ],
        paymentMethod: "Cash",
      },
    });
  let r = await buy(fuel);
  assert.equal(r.statusCode, 409, r.body);
  assert.equal((await Product.findById(fuel._id)).qty, 100);
  r = await buy(tyre);
  assert.equal(r.statusCode, 201, r.body);
  assert.equal((await Product.findById(tyre._id)).qty, 9);
});
test("cutover refuses in-flight legacy writes and succeeds after they drain", async () => {
  const outlet = await Outlet.create({
    branch: station.branch,
    name: "TEST ONLY CUTOVER",
    code: "TEST-CUTOVER",
    division: "fuel",
    runs24Hours: true,
    fuelLegacyWrites: 1,
  });
  const body = {
    outlet: String(outlet._id),
    code: "TEST-CUTOVER",
    name: "TEST ONLY CUTOVER",
    timeZone: "Africa/Accra",
    confirmLegacyReviewed: true,
    reason: "TEST operator reviewed cutover",
  };
  const key = randomUUID();
  await req("/stations", body, 409, key);
  assert.equal((await Outlet.findById(outlet._id)).fuelCutoverAt, undefined);
  await Outlet.updateOne(
    { _id: outlet._id },
    { $set: { fuelLegacyWrites: 0 } },
  );
  await req("/stations", body, 200, key);
  assert.ok((await Outlet.findById(outlet._id)).fuelCutoverAt);
});

test("station loans track litres, partial repayment, idempotency and atomic stock", async () => {
  const dest = await setup("LOAN-DEST");
  const body = { kind: "loan", fromTank: tank._id, toTank: dest.tank._id,
    litres: "100", reference: "TEST loan", reason: "TEST shortage", confirmReceived: true };
  await req("/interstation", { ...body, confirmReceived: false }, 400);
  const limited = await User.create({ name: "TEST scoped", username: "test-scoped-loans", passwordHash: "TEST ONLY", role: "branch", branch: station.branch, branches: [station.branch], outlets: [station.outlet] });
  const limitedToken = app.jwt.sign({ id: String(limited._id), role: "branch" });
  // A source station manager cannot debit an unassigned receiving station.
  const denied = await app.inject({ method: "POST", url: "/api/fuel/operations/interstation",
    headers: { authorization: `Bearer ${limitedToken}`, "idempotency-key": randomUUID() }, payload: body });
  assert.ok([403, 404].includes(denied.statusCode), denied.body);
  const key = randomUUID();
  const first = await req("/interstation", body, 200, key);
  await req("/interstation", body, 200, key);
  assert.equal((await Tank.findById(tank._id)).bookMl, 900000);
  assert.equal((await Tank.findById(dest.tank._id)).bookMl, 1100000);
  const repayment = { ...body, kind: "repayment", loan: first.loan._id,
    fromTank: dest.tank._id, toTank: tank._id, litres: "40" };
  await req("/interstation", repayment);
  await req("/interstation", { ...repayment, litres: "61" }, 409);
  const report = await req(`/stations/${station._id}/interstation`);
  assert.equal(report.loans[0].outstandingMl, 60000);
  assert.equal(report.transfers.length, 2);
  assert.equal((await Tank.findById(tank._id)).bookMl, 940000);
  await req("/interstation", { ...repayment, fromTank: tank._id, toTank: dest.tank._id }, 400);
  await req("/interstation", { ...body, litres: "10000" }, 409);
  assert.equal((await req(`/stations/${station._id}/interstation`)).loans.length, 1);
  await req("/interstation", { ...repayment, litres: "60" });
  assert.equal((await req(`/stations/${station._id}/interstation`)).loans[0].outstandingMl, 0);
});


test("supermarket outlets are back: listed, stocked, sold and shift-run", async () => {
  const mart = await Outlet.create({ branch: station.branch, code: "TEST-MART", name: "TEST supermarket", division: "supermarket", runs24Hours: true });
  const product = await Product.create({ code: "TEST-GROCERY", name: "TEST groceries", category: "Grocery", qty: 10, price: 5, cost: 2, branch: station.branch, outlet: mart._id });
  const call = async (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  const outlets = (await call("GET", "/api/outlets")).json();
  assert.ok(outlets.some(o => o.division === "supermarket"));
  assert.ok((await call("GET", "/api/products?category=Grocery")).json().some(p => p.code === "TEST-GROCERY"));
  const sale = await call("POST", "/api/sales", { outlet: String(mart._id), workShift: "day", items: [{ product: String(product._id), name: product.name, category: "Grocery", qty: 2, price: 5 }] });
  assert.equal(sale.statusCode, 201, sale.body);
  assert.equal((await Product.findById(product._id)).qty, 8);
  const shift = await call("POST", "/api/work-shifts/start", { outlet: String(mart._id), openingFloat: 50 });
  assert.equal(shift.statusCode, 201, shift.body);
  assert.equal(shift.json().division, "supermarket");
  const closed = await call("PATCH", `/api/work-shifts/${shift.json()._id}/close`, { actualCash: 50 });
  assert.equal(closed.json().status, "submitted");
  const tyreInMart = await call("POST", "/api/products", { code: "TEST-TYRE-M", name: "TEST tyre", category: "Tyre", price: 1, branch: String(station.branch), outlet: String(mart._id) });
  assert.equal(tyreInMart.statusCode, 400);
});

test("restaurant: menu, table, order, kitchen and payment post a sale", async () => {
  const call = async (method, url, payload, auth = token) => app.inject({ method, url, headers: { authorization: `Bearer ${auth}` }, ...(payload ? { payload } : {}) });
  const ok = async (method, url, payload, expected = 200, auth) => { const r = await call(method, url, payload, auth); assert.equal(r.statusCode, expected, `${url}: ${r.body}`); return r.status === 204 ? null : r.json(); };
  const rest = await Outlet.create({ branch: station.branch, code: "TEST-REST", name: "TEST restaurant", division: "restaurant" });
  const outlet = String(rest._id);
  assert.ok((await ok("GET", "/api/restaurant/outlets")).some(o => o.code === "TEST-REST"));
  const jollof = await ok("POST", "/api/restaurant/menu", { outlet, name: "Jollof & chicken", category: "Mains", price: 60 }, 201);
  const sobolo = await ok("POST", "/api/restaurant/menu", { outlet, name: "Sobolo", category: "Drinks", price: 10, station: "bar" }, 201);
  const table = await ok("POST", "/api/restaurant/tables", { outlet, name: "T1", seats: 4 }, 201);
  await ok("POST", "/api/restaurant/tables", { outlet, name: "T1" }, 409);

  const order = await ok("POST", "/api/restaurant/orders", { outlet, type: "dine_in", table: table._id, items: [{ menuItem: jollof._id, qty: 2 }, { menuItem: sobolo._id, qty: 2, notes: "cold" }] }, 201);
  await ok("POST", "/api/restaurant/orders", { outlet, type: "dine_in", table: table._id, items: [] }, 409); // table busy
  assert.equal(order.items[0].price, 60);
  await ok("POST", `/api/restaurant/orders/${order._id}/send`, {});
  let kitchen = await ok("GET", `/api/restaurant/kitchen?outlet=${outlet}`);
  assert.equal(kitchen[0].items.length, 2);
  await ok("POST", `/api/restaurant/orders/${order._id}/items/${order.items[1]._id}/status`, { status: "ready" });
  await ok("POST", `/api/restaurant/orders/${order._id}/items/${order.items[1]._id}/status`, { status: "ready" }, 409);
  await ok("PATCH", `/api/restaurant/orders/${order._id}/items/${order.items[0]._id}`, { qty: 5 }, 409); // already cooking

  const extra = await ok("POST", `/api/restaurant/orders/${order._id}/items`, { items: [{ menuItem: sobolo._id, qty: 1 }] });
  await ok("PATCH", `/api/restaurant/orders/${order._id}/items/${extra.items[2]._id}`, { status: "void" });

  // 2×60 + 2×10 = 140, +15% VAT = 161
  await ok("POST", `/api/restaurant/orders/${order._id}/pay`, { payments: [{ method: "Cash", amount: 100 }] }, 400);
  const paid = await ok("POST", `/api/restaurant/orders/${order._id}/pay`, { payments: [{ method: "Cash", amount: 100 }, { method: "Mobile Money", amount: 61 }] });
  assert.equal(paid.sale.total, 161);
  assert.equal(paid.sale.items.length, 2);
  assert.ok(paid.sale.items.every(i => i.category === "Restaurant"));
  assert.equal(paid.order.status, "paid");
  await ok("POST", `/api/restaurant/orders/${order._id}/pay`, { paymentMethod: "Cash" }, 404); // not twice
  assert.ok(await Journal.exists({ sourceId: paid.sale._id }));
  const summary = await ok("GET", `/api/restaurant/summary?outlet=${outlet}`);
  assert.equal(summary.revenue, 161);
  assert.equal(summary.openOrders, 0);

  // Staff at another outlet cannot see this restaurant.
  const waiter = await User.create({ name: "TEST waiter", username: "test-waiter", passwordHash: "TEST ONLY", role: "staff" });
  const waiterToken = app.jwt.sign({ id: String(waiter._id), role: "staff", outletIds: [String(station.outlet)], branchIds: [] });
  await ok("GET", `/api/restaurant/menu?outlet=${outlet}`, undefined, 404, waiterToken);
  await ok("POST", "/api/restaurant/menu", { outlet, name: "x", price: 1 }, 403, waiterToken);
});

test("guest house: rooms, reservations, check-in, folio and check-out post a sale", async () => {
  const call = async (method, url, payload, auth = token) => app.inject({ method, url, headers: { authorization: `Bearer ${auth}` }, ...(payload ? { payload } : {}) });
  const ok = async (method, url, payload, expected = 200, auth) => { const r = await call(method, url, payload, auth); assert.equal(r.statusCode, expected, `${method} ${url}: ${r.body}`); return r.statusCode === 204 ? null : r.json(); };
  const day = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const hotel = await Outlet.create({ branch: station.branch, code: "TEST-HOTEL", name: "TEST guest house", division: "hotel" });
  const outlet = String(hotel._id);
  assert.ok((await ok("GET", "/api/hotel/outlets")).some(o => o.code === "TEST-HOTEL"));
  const deluxe = await ok("POST", "/api/hotel/room-types", { outlet, name: "Deluxe", rate: 200, capacity: 2 }, 201);
  const r101 = await ok("POST", "/api/hotel/rooms", { outlet, number: "101", roomType: deluxe._id }, 201);
  const r102 = await ok("POST", "/api/hotel/rooms", { outlet, number: "102", roomType: deluxe._id }, 201);
  await ok("POST", "/api/hotel/rooms", { outlet, number: "101", roomType: deluxe._id }, 409);

  // Reservation with a deposit; the same room cannot be double-booked.
  const res = await ok("POST", "/api/hotel/bookings", { outlet, room: r101._id, guestName: "TEST Ama", checkIn: day(1), checkOut: day(4), source: "phone", deposit: { method: "Cash", amount: 100 } }, 201);
  assert.equal(res.status, "reserved");
  assert.ok(await Journal.exists({ "lines.accountCode": "2200", description: /Guest deposit/ }));
  await ok("POST", "/api/hotel/bookings", { outlet, room: r101._id, guestName: "TEST Kofi", checkIn: day(2), checkOut: day(3) }, 409);
  await ok("POST", "/api/hotel/bookings", { outlet, room: r101._id, guestName: "TEST Kofi", checkIn: day(-1), checkOut: day(1) }, 400);
  const free = await ok("GET", `/api/hotel/availability?outlet=${outlet}&from=${day(1)}&to=${day(4)}`);
  assert.deepEqual(free.map(r => r.number), ["102"]);

  // Walk-in, folio charges and a mid-stay deposit.
  const stay = await ok("POST", "/api/hotel/bookings", { outlet, room: r102._id, guestName: "TEST Yaw", checkInNow: true, checkOut: day(1) }, 201);
  assert.equal(stay.status, "checked_in");
  const rooms = await ok("GET", `/api/hotel/rooms?outlet=${outlet}`);
  assert.equal(rooms.find(r => r.number === "102").state, "occupied");
  await ok("POST", `/api/hotel/bookings/${stay._id}/charges`, { kind: "laundry", description: "Laundry", amount: 20, qty: 2 });
  const withBar = await ok("POST", `/api/hotel/bookings/${stay._id}/charges`, { kind: "minibar", description: "Minibar", amount: 15 });
  await ok("POST", `/api/hotel/bookings/${stay._id}/charges/${withBar.charges[1]._id}/void`, {}, 400);
  await ok("POST", `/api/hotel/bookings/${stay._id}/charges/${withBar.charges[1]._id}/void`, { reason: "not taken" });
  await ok("POST", `/api/hotel/bookings/${stay._id}/payments`, { method: "Cash", amount: 50 });
  // 1 night × 200 + laundry 2×20 = 240, +15% VAT = 276; 50 already paid.
  const folio = (await ok("GET", `/api/hotel/bookings/${stay._id}`)).folio;
  assert.equal(folio.total, 276); assert.equal(folio.balance, 226);
  await ok("POST", `/api/hotel/bookings/${stay._id}/checkout`, { payments: [{ method: "Mobile Money", amount: 200 }] }, 400);
  const out = await ok("POST", `/api/hotel/bookings/${stay._id}/checkout`, { payments: [{ method: "Mobile Money", amount: 226 }] });
  assert.equal(out.sale.total, 276);
  assert.equal(out.sale.payments.length, 2);
  assert.ok(out.sale.items.every(i => i.category === "Hotel"));
  assert.equal(out.booking.status, "checked_out");
  assert.equal(out.booking.checkOut.slice(0, 10), day(1)); // the night actually billed
  await ok("POST", `/api/hotel/bookings/${stay._id}/checkout`, {}, 404); // not twice
  const je = await Journal.findOne({ sourceId: out.sale._id }).lean();
  assert.equal(je.lines.find(l => l.accountCode === "2200").debit, 50);
  assert.equal(lineKey("Hotel"), "hotel");

  // The room needs housekeeping before the next guest.
  await ok("POST", "/api/hotel/bookings", { outlet, room: r102._id, guestName: "TEST Esi", checkInNow: true, checkOut: day(1) }, 409);
  await ok("PATCH", `/api/hotel/rooms/${r102._id}/housekeeping`, { status: "out_of_order" }, 400);
  await ok("PATCH", `/api/hotel/rooms/${r102._id}/housekeeping`, { status: "clean" });

  // Cancelling a reservation with a deposit: refund it or keep it as a fee.
  await ok("POST", `/api/hotel/bookings/${res._id}/cancel`, {}, 400);
  await ok("POST", `/api/hotel/bookings/${res._id}/cancel`, { reason: "plans changed" }, 409);
  const cancelled = await ok("POST", `/api/hotel/bookings/${res._id}/cancel`, { reason: "plans changed", keepDeposit: true });
  assert.equal(cancelled.sale.total, 100);
  assert.equal(cancelled.booking.status, "cancelled");
  await ok("POST", `/api/hotel/bookings/${res._id}/payments/${res.payments[0]._id}/refund`, { reason: "x" }, 404);

  const summary = await ok("GET", `/api/hotel/summary?outlet=${outlet}`);
  assert.equal(summary.revenueToday, 376);
  assert.equal(summary.occupied, 0);
  assert.equal(summary.roomNights, 1);
  assert.equal(summary.forecast.length, 14);

  // Staff at another outlet cannot see this guest house.
  const clerk = await User.create({ name: "TEST clerk", username: "test-clerk", passwordHash: "TEST ONLY", role: "staff" });
  const clerkToken = app.jwt.sign({ id: String(clerk._id), role: "staff", outletIds: [String(station.outlet)], branchIds: [] });
  await ok("GET", `/api/hotel/rooms?outlet=${outlet}`, undefined, 404, clerkToken);
  await ok("POST", "/api/hotel/room-types", { outlet, name: "x", rate: 1 }, 403, clerkToken);
});

test("cash flow monitor: CEO always, others only with the live cashflow.view privilege", async () => {
  const get = auth => app.inject({ method: "GET", url: "/api/cashflow?period=today", headers: { authorization: `Bearer ${auth}` } });
  const ceo = await User.create({ name: "TEST CEO cf", username: "test-ceo-cf", passwordHash: "TEST ONLY", role: "ceo" });
  assert.equal((await get(app.jwt.sign({ id: String(ceo._id), role: "ceo" }))).statusCode, 200);
  const manager = await User.create({ name: "TEST manager cf", username: "test-manager-cf", passwordHash: "TEST ONLY", role: "branch" });
  const managerToken = app.jwt.sign({ id: String(manager._id), role: "branch", permissions: [] });
  assert.equal((await get(managerToken)).statusCode, 403);
  await User.updateOne({ _id: manager._id }, { $set: { permissions: ["cashflow.view"] } });
  const granted = await get(managerToken); // takes effect without signing in again
  assert.equal(granted.statusCode, 200, granted.body);
  assert.ok(Array.isArray(granted.json().lines));
  await User.updateOne({ _id: manager._id }, { $set: { permissions: [] } });
  const stale = app.jwt.sign({ id: String(manager._id), role: "branch", permissions: ["cashflow.view"] });
  assert.equal((await get(stale)).statusCode, 403); // removal wins over an old token
});

test("CEO can prepare additive schema and configure a station; attendants cannot", async () => {
  const ceo = await User.create({ name: "TEST CEO", username: "test-ceo", passwordHash: "TEST ONLY", role: "ceo" });
  const ceoToken = app.jwt.sign({ id: String(ceo._id), role: "ceo" });
  const boot = await req("/bootstrap", undefined, 200, randomUUID(), ceoToken);
  assert.equal(boot.permissions["fuel.equipment.configure"], true);
  assert.equal(boot.permissions["fuel.accounts.adjust"], true);
  assert.equal(boot.permissions["fuel.credit.override"], false);
  assert.equal((await req("/prepare", {}, 200, randomUUID(), ceoToken)).ready, true);
  assert.equal((await Tank.findById(tank._id)).bookMl, 1000000);
  const attendant = await User.create({ name: "TEST attendant", username: "test-no-setup", passwordHash: "TEST ONLY", role: "fuel" });
  const denied = app.jwt.sign({ id: String(attendant._id), role: "fuel" });
  await req("/prepare", {}, 403, randomUUID(), denied);
  await req("/demo/seed", { confirmation: "CREATE TEST FUEL DATA" }, 403, randomUUID(), denied);
});

test("tracked fuel demo seeds twenty purchases, isolates finances, and removes only its own records", async () => {
  const { Station, StationLoan, DemoRun } = models;
  const { fuelFinancials } = await import("../src/fuel/reporting.js");
  await req("/demo/seed", {}, 400);
  const body = { confirmation: "\u00a0create\u00a0test  fuel data \n" }, key = randomUUID();
  // Bound database round trips, independent of local database speed. This
  // prevents the production timeout caused by replaying twenty interactive sales.
  let databaseCalls = 0;
  const oldDebug = mongoose.get("debug");
  mongoose.set("debug", () => { databaseCalls++; });
  let demo;
  try { demo = await req("/demo/seed", body, 200, key); }
  finally { mongoose.set("debug", oldDebug); }
  assert.ok(databaseCalls < 160, `training creation used ${databaseCalls} database calls`);
  assert.equal(demo.purchases, 20);
  await req("/demo/seed", body, 200, key);
  assert.equal((await req("/demo/seed", body)).existing, true);
  const testStations = await Station.find({ demoBatch: demo.batch }).lean();
  assert.equal(testStations.length, 3);
  assert.equal(await FuelSale.countDocuments({ station: { $in: demo.stations } }), 20);
  const demoSales = await FuelSale.find({ station: { $in: demo.stations } }).lean();
  assert.equal(demoSales.reduce((sum, row) => sum + row.amountCents, 0), 390000);
  assert.equal(demoSales.reduce((sum, row) => sum + row.paidCents, 0), 200000);
  assert.equal(demoSales.reduce((sum, row) => sum + row.dueCents, 0), 180000);
  const demoCompany = await Company.findOne({ demoBatch: demo.batch });
  assert.equal(demoCompany.debtCents, 180000);
  assert.equal(demoCompany.advanceCents, 0);
  const receipt = await Payment.findOne({ company: demoCompany._id });
  assert.equal(receipt.unappliedCents, 0);
  assert.equal(receipt.allocations.reduce((sum, row) => sum + row.amountCents, 0), 10000);
  const demoLedger = await models.Ledger.find({ company: demoCompany._id }).lean();
  assert.equal(demoLedger.reduce((sum, row) => sum + row.debitCents - row.creditCents, 0), demoCompany.debtCents);
  assert.equal(demoLedger.reduce((sum, row) => sum + row.advanceDeltaCents, 0), 0);
  assert.equal(await Audit.countDocuments({ station: { $in: demo.stations }, entity: "FuelSale", action: "posted" }), 20);
  for (const [i, expected] of [11067000, 8660000, 9883000].entries()) {
    const t = await Tank.findOne({ station: demo.stations[i] });
    assert.equal(t.bookMl, expected);
    const moves = await models.Movement.find({ tank: t._id }).lean();
    assert.equal(moves.reduce((sum, row) => sum + row.stockDeltaMl, 0), expected);
  }

  assert.equal((await StationLoan.findOne({ borrower: demo.stations[0] })).outstandingMl, 1200000);
  const finance = await fuelFinancials({}, new Date(0), new Date(Date.now() + 60000));
  assert.equal(finance.revenue, 0);
  assert.equal(finance.receivables, 0);
  assert.equal(await Journal.countDocuments(), 0, "demo transactions must not enter the business general ledger");
  const demoTank = await Tank.findOne({ station: demo.stations[0] });
  await req("/interstation", { kind: "loan", fromTank: demoTank._id, toTank: tank._id, litres: "10", reference: "TEST ONLY", reason: "TEST boundary", confirmReceived: true }, 409);
  await req("/companies", { accountCode: "TEST-MIXED", name: "TEST MIXED", stations: [station._id, demo.stations[0]], termsDays: 30, creditLimit: "1000", fuelTypes: ["diesel"], reason: "TEST boundary" }, 409);
  const external = await Product.create({ code: "TEST-DEMO-DEPENDENCY", name: "TEST outside fuel", category: "Tyre", price: 10, branch: testStations[0].branch, outlet: testStations[0].outlet });
  await req("/demo/remove", { confirmation: "REMOVE TEST FUEL DATA" }, 409);
  assert.equal(await FuelSale.countDocuments({ station: { $in: demo.stations } }), 20);
  await Product.deleteOne({ _id: external._id });
  await req("/demo/remove", { confirmation: "REMOVE TEST FUEL DATA" });
  assert.equal(await FuelSale.countDocuments({ station: { $in: demo.stations } }), 0);
  assert.equal(await Station.countDocuments({ demoBatch: demo.batch }), 0);
  assert.equal(await Journal.countDocuments(), 0);
  assert.equal((await Tank.findById(tank._id)).bookMl, 1000000);
  assert.ok(await Company.findById(company._id));
  assert.equal((await DemoRun.findOne({ key: "fuel-flow" })).active, false);
});

test("demo failure exposes a safe owner diagnostic and rolls back a live database validation rejection", async () => {
  const collection = mongoose.model("Branch").collection.name;
  await mongoose.connection.db.command({ collMod: collection, validator: { $jsonSchema: { required: ["TEST_ONLY_required_field"] } }, validationLevel: "strict", validationAction: "error" });
  try {
    const response = await req("/demo/seed", { confirmation: "CREATE TEST FUEL DATA" }, 500);
    assert.equal(response.diagnostic.databaseCode, "121");
    assert.equal(response.diagnostic.step, "create training branch");
    assert.match(response.error, /collection validation rules/);
    assert.doesNotMatch(JSON.stringify(response), /TEST_ONLY_required_field/);
    assert.equal(await models.Station.countDocuments({ demoBatch: { $exists: true } }), 0);
    assert.equal(await models.DemoRun.countDocuments(), 0);
  } finally {
    await mongoose.connection.db.command({ collMod: collection, validator: {} });
  }
  assert.equal((await req("/demo/seed", { confirmation: "CREATE TEST FUEL DATA" })).purchases, 20);
});

test("training payment rejection rolls back batched sales, stock and audit records", async () => {
  const collection = Payment.collection.name;
  const tankBefore = (await Tank.findById(tank._id)).bookMl;
  await mongoose.connection.db.command({ collMod: collection, validator: { $jsonSchema: { required: ["TEST_ONLY_required_field"] } }, validationLevel: "strict", validationAction: "error" });
  try {
    const response = await req("/demo/seed", { confirmation: "CREATE TEST FUEL DATA" }, 500);
    assert.equal(response.diagnostic.databaseCode, "121");
    assert.equal(response.diagnostic.step, "record training payment");
    assert.equal(await models.Station.countDocuments({ demoBatch: { $exists: true } }), 0);
    assert.equal(await models.DemoRun.countDocuments(), 0);
    assert.equal(await FuelSale.countDocuments(), 0);
    assert.equal(await Audit.countDocuments({ entity: "FuelSale" }), 0);
    assert.equal(await models.Ledger.countDocuments(), 0);
    assert.equal((await Tank.findById(tank._id)).bookMl, tankBefore);
  } finally {
    await mongoose.connection.db.command({ collMod: collection, validator: {} });
  }
  assert.equal((await req("/demo/seed", { confirmation: "CREATE TEST FUEL DATA" })).purchases, 20);
});

test("expanded scenarios add fifty posted purchases per training station and reconcile every ledger and tank", async () => {
  const body = { confirmation: "CREATE TEST FUEL DATA" };
  await req("/demo/scenarios", body, 409);
  const starter = await req("/demo/seed", body);
  const originalTank = await Tank.findOne({ station: starter.stations[0] }).lean();
  let calls = 0; const oldDebug = mongoose.get("debug");
  mongoose.set("debug", () => { calls++; });
  let result;
  try { result = await req("/demo/scenarios", body); }
  finally { mongoose.set("debug", oldDebug); }
  assert.ok(calls < 50, `scenario expansion used ${calls} database calls`);
  assert.equal(result.addedPurchases, 153);
  assert.equal(result.postedPurchases, 150);
  assert.equal(result.stations.length, 3);
  const repeated = await req("/demo/scenarios", body);
  assert.equal(repeated.existing, true);
  const restrictedOwner = await User.create({ name: "TEST scenario owner", username: "test-scenario-owner", passwordHash: "TEST ONLY", role: "ceo" });
  const restrictedToken = app.jwt.sign({ id: String(restrictedOwner._id), role: "ceo" });
  for (const summary of result.stations) {
    const sales = await FuelSale.find({ station: summary.station, sourceRef: /^SCENARIO-/ }).lean();
    assert.equal(sales.length, 51);
    assert.equal(sales.filter(sale => sale.status === "posted").length, 50);
    assert.equal(sales.filter(sale => sale.status === "reversed").length, 1);
    const tanks = await Tank.find({ station: summary.station, code: /^SCENARIO-/ }).lean();
    assert.equal(tanks.length, 2);
    for (const t of tanks) {
      const moves = await models.Movement.find({ tank: t._id }).lean();
      assert.equal(moves.reduce((sum, row) => sum + row.stockDeltaMl, 0), t.bookMl);
      assert.equal(t.bookMl / 1000, t.fuelType === "diesel" ? summary.dieselStockLitres : summary.petrolStockLitres);
    }
    const periods = await Period.find({ station: summary.station, number: /^SC-PERIOD-/ }).lean();
    assert.equal(periods.length, 5);
    assert.equal(periods.filter(period => period.status === "posted").length, 3);
    for (const period of periods.filter(period => period.status === "posted")) assert.deepEqual(period.reconciliation.flags, []);
    assert.equal(periods.find(period => period.status === "submitted").reconciliation.moneyVarianceCents, -2000);
    assert.equal(periods.find(period => period.mode === "summary").reconciliation.derivedMl, 50000);
    const companies = await Company.find({ stations: summary.station, accountCode: /^SCENARIO-/ }).lean();
    assert.equal(companies.length, 5);
    for (const c of companies) {
      const invoices = await FuelSale.find({ company: c._id, status: "posted" }).lean();
      const ledger = await models.Ledger.find({ company: c._id }).lean();
      const receipts = await Payment.find({ company: c._id }).lean();
      assert.equal(invoices.reduce((sum, invoice) => sum + invoice.dueCents, 0), c.debtCents);
      assert.equal(ledger.reduce((sum, row) => sum + row.debitCents - row.creditCents, 0), c.debtCents);
      assert.equal(ledger.reduce((sum, row) => sum + row.advanceDeltaCents, 0), c.advanceCents);
      assert.equal(receipts.reduce((sum, row) => sum + row.unappliedCents, 0), c.advanceCents);
      for (const receipt of receipts) assert.equal(receipt.amountCents, receipt.unappliedCents + receipt.allocations.reduce((sum, allocation) => sum + allocation.amountCents, 0));
    }
    const p = periods.find(period => period.status === "draft");
    for (const suffix of ["limit", "suspended", "overdue"]) {
      const c = companies.find(c => c.accountCode.endsWith("-" + suffix));
      const v = await models.Vehicle.findOne({ company: c._id });
      const d = await models.Driver.findOne({ company: c._id });
      await req("/sales", { period: p._id, litres: "100", sourceRef: randomUUID(), eventKey: randomUUID(), company: c._id, vehicle: v._id, driver: d._id, authorisation: "TEST ONLY" }, 409, randomUUID(), restrictedToken);
    }
  }
  assert.equal((await Tank.findById(originalTank._id)).bookMl, originalTank.bookMl);
  assert.equal(await Journal.countDocuments(), 0);
  const finance = await (await import("../src/fuel/reporting.js")).fuelFinancials({}, new Date(0), new Date(Date.now() + 60000));
  assert.equal(finance.revenue, 0); assert.equal(finance.receivables, 0);
  const loans = await models.StationLoan.find({ number: /^SC-LOAN-/ }).lean();
  assert.deepEqual(loans.map(loan => loan.outstandingMl).sort((a, b) => a - b), [0, 400000]);
  const boot = await req("/bootstrap"); assert.equal(boot.demoSummary.version, 1);
  await req("/demo/remove", { confirmation: "REMOVE TEST FUEL DATA" });
  assert.equal(await FuelSale.countDocuments({ sourceRef: /^SCENARIO-/ }), 0);
  await req("/demo/seed", body);
  assert.equal((await req("/bootstrap")).demoSummary, null);
});

test("expanded scenario database rejection rolls back new fixtures and permits retry", async () => {
  const body = { confirmation: "CREATE TEST FUEL DATA" };
  await req("/demo/seed", body);
  const collection = Payment.collection.name;
  await mongoose.connection.db.command({ collMod: collection, validator: { $jsonSchema: { required: ["TEST_ONLY_required_field"] } }, validationLevel: "strict", validationAction: "error" });
  try {
    const response = await req("/demo/scenarios", body, 500);
    assert.equal(response.diagnostic.databaseCode, "121");
    assert.equal(await Company.countDocuments({ accountCode: /^SCENARIO-/ }), 0);
    assert.equal(await Tank.countDocuments({ code: /^SCENARIO-/ }), 0);
    assert.equal(await FuelSale.countDocuments({ sourceRef: /^SCENARIO-/ }), 0);
    assert.equal((await req("/bootstrap")).demoSummary, null);
  } finally {
    await mongoose.connection.db.command({ collMod: collection, validator: {} });
  }
  assert.equal((await req("/demo/scenarios", body)).postedPurchases, 150);
});
