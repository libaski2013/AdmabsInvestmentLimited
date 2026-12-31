import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Fastify from "fastify";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import securityPlugin, { loginThrottle, findUnsafeKey } from "../src/plugins/security.js";
import authPlugin from "../src/plugins/auth.js";
import authRoutes from "../src/routes/auth.routes.js";
import userRoutes from "../src/routes/users.routes.js";
import expenseRoutes from "../src/routes/expenses.routes.js";
import approvalRoutes from "../src/routes/approvals.routes.js";
import posRoutes from "../src/routes/pos.routes.js";
import workforceRoutes from "../src/routes/workforce.routes.js";
import customerRoutes from "../src/routes/customers.routes.js";
import procurementRoutes from "../src/routes/procurement.routes.js";
import salesRegisterRoutes from "../src/routes/sales-register.routes.js";
import Sale from "../src/models/Sale.js";
import { FuelSale } from "../src/fuel/models.js";
import Supplier from "../src/models/Supplier.js";
import User from "../src/models/User.js";
import Branch from "../src/models/Branch.js";
import Outlet from "../src/models/Outlet.js";
import Product from "../src/models/Product.js";
import Expense from "../src/models/Expense.js";
import { passwordProblem } from "../src/utils/password-policy.js";

process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-123";
let mongo, app;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("admabs_security_TEST_ONLY"));
  await User.init();
  app = Fastify();
  await app.register(securityPlugin);
  await app.register(authPlugin);
  for (const routes of [authRoutes, userRoutes, expenseRoutes, approvalRoutes, posRoutes, workforceRoutes, customerRoutes, procurementRoutes, salesRegisterRoutes]) await app.register(routes);
  await app.ready();
}, { timeout: 180000 });
after(async () => {
  if (app) await app.close();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});
beforeEach(async () => {
  for (const c of Object.values(mongoose.connection.collections)) await c.deleteMany({});
  loginThrottle.reset();
});

const call = (method, url, payload, token, ip = "10.0.0.1") => app.inject({ method, url, remoteAddress: ip, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload === undefined ? {} : { payload }) });
const makeUser = async (username, password, extra = {}) => User.create({ name: `TEST ${username}`, username, passwordHash: await bcrypt.hash(password, 4), role: "staff", ...extra });
const login = async (username, password, ip) => call("POST", "/api/auth/login", { username, password }, undefined, ip);

test("operator keys and prototype keys are rejected before any route runs", async () => {
  assert.equal(findUnsafeKey({ a: [{ b: { $ne: null } }] }), "$ne");
  assert.equal(findUnsafeKey({ ok: "value with $ inside", n: 1 }), null);
  await makeUser("victim.user", "Correct1Pass");
  const r = await call("POST", "/api/auth/login", { username: "victim.user", password: { $ne: null } });
  assert.equal(r.statusCode, 400);
  const r2 = await call("POST", "/api/auth/login", { username: { $gt: "" }, password: "x" });
  assert.equal(r2.statusCode, 400);
  const r3 = await app.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: '{"username":"a","password":"b","constructor":{"prototype":{"admin":true}}}' });
  assert.equal(r3.statusCode, 400);
});

test("security headers are sent and errors do not leak internals", async () => {
  const r = await call("GET", "/api/auth/me");
  assert.equal(r.statusCode, 401);
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  assert.equal(r.headers["x-frame-options"], "DENY");
  assert.equal(r.headers["cache-control"], "no-store");
  const admin = await makeUser("owner.cast", "Owner1Pass!", { role: "super_admin" });
  const token = app.jwt.sign({ id: String(admin._id), role: "super_admin" });
  const bad = await call("PATCH", "/api/users/not-an-id", { name: "x" }, token);
  assert.equal(bad.statusCode, 400);
  assert.doesNotMatch(bad.body, /stack|mongoose|Cast to ObjectId/i);
});

test("repeated wrong passwords lock that account for this address only", async () => {
  await makeUser("locked.user", "Correct1Pass");
  for (let i = 0; i < 5; i++) assert.equal((await login("locked.user", "wrong-guess", "10.0.0.9")).statusCode, 401);
  const blocked = await login("locked.user", "Correct1Pass", "10.0.0.9");
  assert.equal(blocked.statusCode, 429);
  assert.match(blocked.json().error, /Too many failed sign-in attempts/);
  assert.equal((await login("locked.user", "Correct1Pass", "10.0.0.10")).statusCode, 200);
  // Unknown usernames answer exactly like wrong passwords.
  assert.equal((await login("nobody.here", "whatever1")).json().error, "Invalid username or password");
});

test("a default password (same as username) must be replaced before any other work", async () => {
  const user = await makeUser("kofi.mensah", "kofi.mensah");
  const r = await login("kofi.mensah", "kofi.mensah");
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().mustChangePassword, true);
  const temp = r.json().token;
  const blocked = await call("GET", "/api/expenses", undefined, temp);
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().code, "PASSWORD_CHANGE_REQUIRED");
  assert.equal((await call("GET", "/api/auth/me", undefined, temp)).json().mustChangePassword, true);

  const weak = await call("POST", "/api/auth/change-password", { currentPassword: "kofi.mensah", newPassword: "kofi.mensah1" }, temp);
  assert.equal(weak.statusCode, 400);
  const wrong = await call("POST", "/api/auth/change-password", { currentPassword: "nope", newPassword: "Strong2026pass" }, temp);
  assert.equal(wrong.statusCode, 400);
  const changed = await call("POST", "/api/auth/change-password", { currentPassword: "kofi.mensah", newPassword: "Strong2026pass" }, temp);
  assert.equal(changed.statusCode, 200, changed.body);
  const fresh = changed.json().token;
  assert.equal((await call("GET", "/api/expenses", undefined, fresh)).statusCode, 200);
  assert.equal((await call("GET", "/api/auth/me", undefined, temp)).statusCode, 401); // the old session is closed
  assert.equal((await login("kofi.mensah", "kofi.mensah")).statusCode, 401);
  const again = await login("kofi.mensah", "Strong2026pass");
  assert.equal(again.json().mustChangePassword, false);
  assert.equal((await User.findById(user._id)).requiresPasswordReset, false);

  assert.match(passwordProblem("password", "x"), /too easy/);
  assert.match(passwordProblem("abcdefgh", "x"), /letters and numbers/);
  assert.equal(passwordProblem("Good2026pass", "kofi"), null);
});

test("logout, deactivation and a demotion take effect on existing tokens", async () => {
  const admin = await makeUser("owner.one", "Owner1Pass!", { role: "super_admin" });
  const adminToken = (await login("owner.one", "Owner1Pass!")).json().token;
  const staff = await makeUser("ama.staff", "Ama12345pass", { role: "finance" });
  const staffToken = (await login("ama.staff", "Ama12345pass")).json().token;
  assert.equal((await call("GET", "/api/expenses", undefined, staffToken)).statusCode, 200);

  // A role change applies immediately, even though the token still says "finance".
  await call("PATCH", `/api/users/${staff._id}`, { role: "cashier" }, adminToken);
  const expense = await Expense.create({ description: "TEST", amount: 10, category: "Admin", status: "pending" });
  assert.equal((await call("PATCH", `/api/expenses/${expense._id}`, { status: "approved" }, staffToken)).statusCode, 403);

  // Deactivation shuts the open session out straight away.
  await call("PATCH", `/api/users/${staff._id}`, { active: false }, adminToken);
  assert.equal((await call("GET", "/api/expenses", undefined, staffToken)).statusCode, 401);

  // Logging out kills the token.
  assert.equal((await call("POST", "/api/auth/logout", undefined, adminToken)).statusCode, 204);
  assert.equal((await call("GET", "/api/auth/me", undefined, adminToken)).statusCode, 401);
  assert.ok(admin);
});

test("an administrator-set password is temporary and new staff cannot be given unknown privileges", async () => {
  await makeUser("owner.two", "Owner1Pass!", { role: "super_admin" });
  const adminToken = (await login("owner.two", "Owner1Pass!")).json().token;
  const created = await call("POST", "/api/users", { name: "TEST New", username: "new.hire", password: "Temp1234pass", role: "cashier", permissions: ["pos.sale.create", "god.mode"], requiresPasswordReset: false, passwordHash: "x" }, adminToken);
  assert.equal(created.statusCode, 201, created.body);
  assert.deepEqual(created.json().permissions, ["pos.sale.create"]);
  const first = await login("new.hire", "Temp1234pass");
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().mustChangePassword, true);
});

test("expenses: always submitted as pending, only approvers decide, never their own, never twice", async () => {
  const branch = await Branch.create({ name: "TEST Branch", code: "TB1", type: "Restaurant" });
  const outlet = await Outlet.create({ name: "TEST Outlet", code: "TO1", branch: branch._id, division: "restaurant" });
  const scope = { branch: branch._id, branches: [branch._id], outlets: [outlet._id] };
  await makeUser("cash.ier", "Cashier1pass", { role: "cashier", ...scope });
  await makeUser("mgr.one", "Manager1pass", { role: "branch", ...scope });
  await makeUser("mgr.two", "Manager2pass", { role: "branch", ...scope });
  const cashier = (await login("cash.ier", "Cashier1pass")).json().token;
  const mgr1 = (await login("mgr.one", "Manager1pass")).json().token;
  const mgr2 = (await login("mgr.two", "Manager2pass")).json().token;

  const submitted = await call("POST", "/api/expenses", { description: "Fuel for generator", amount: 120, category: "Utilities", status: "approved" }, cashier);
  assert.equal(submitted.statusCode, 201, submitted.body);
  assert.equal(submitted.json().status, "pending");
  assert.equal((await call("POST", "/api/expenses", { description: "x", amount: -5, category: "Admin" }, cashier)).statusCode, 400);
  const id = submitted.json()._id;
  assert.equal((await call("PATCH", `/api/expenses/${id}`, { status: "approved" }, cashier)).statusCode, 403);

  const own = (await call("POST", "/api/expenses", { description: "My taxi", amount: 30, category: "Admin" }, mgr1)).json();
  assert.equal((await call("PATCH", `/api/expenses/${own._id}`, { status: "approved" }, mgr1)).statusCode, 403);
  assert.equal((await call("PATCH", `/api/expenses/${own._id}`, { status: "whatever" }, mgr2)).statusCode, 400);

  const ok = await call("PATCH", `/api/expenses/${id}`, { status: "approved" }, mgr1);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().status, "approved");
  assert.equal((await call("PATCH", `/api/expenses/${id}`, { status: "rejected" }, mgr2)).statusCode, 409);

  const approval = await call("POST", "/api/approvals", { type: "Discount", description: "TEST", amount: 50, status: "approved", requestedBy: "Someone Else" }, cashier);
  assert.equal(approval.json().status, "pending");
  assert.equal(approval.json().requestedBy, "TEST cash.ier");
});

test("POS rejects malformed quantities, foreign outlets and a cashier-chosen tax rate", async () => {
  const branch = await Branch.create({ name: "TEST Shop", code: "TS1", type: "Retail" });
  const outlet = await Outlet.create({ name: "TEST Mart", code: "TM1", branch: branch._id, division: "supermarket" });
  const otherOutlet = await Outlet.create({ name: "TEST Other", code: "TM2", branch: branch._id, division: "supermarket" });
  const product = await Product.create({ name: "TEST Rice", code: "RICE", category: "Grocery", branch: branch._id, outlet: outlet._id, qty: 10, price: 50, cost: 30 });
  await makeUser("till.one", "Till1234pass", { role: "cashier", branch: branch._id, branches: [branch._id], outlets: [outlet._id] });
  const token = (await login("till.one", "Till1234pass")).json().token;
  const line = extra => ({ items: [{ product: String(product._id), name: "TEST Rice", price: 50, qty: 1, ...extra }], paymentMethod: "Cash" });

  assert.equal((await call("POST", "/api/sales", line({ qty: "abc" }), token)).statusCode, 400);
  assert.equal((await call("POST", "/api/sales", line({ qty: -2 }), token)).statusCode, 400);
  assert.equal((await call("POST", "/api/sales", { ...line(), outlet: String(otherOutlet._id) }, token)).statusCode, 403);
  assert.equal((await call("POST", "/api/sales", { ...line(), discount: 500 }, token)).statusCode, 400);
  const sold = await call("POST", "/api/sales", { ...line(), taxRate: 0, payments: [{ method: "Cash", amount: 57.5 }] }, token);
  assert.equal(sold.statusCode, 201, sold.body);
  assert.equal(sold.json().taxRate ?? sold.json().sale?.taxRate, 0.15);
});

test("customer search treats symbols as text, not as a pattern", async () => {
  await makeUser("owner.three", "Owner1Pass!", { role: "super_admin" });
  const token = (await login("owner.three", "Owner1Pass!")).json().token;
  const r = await call("GET", `/api/customers?q=${encodeURIComponent("(a+)+$")}`, undefined, token);
  assert.equal(r.statusCode, 200, r.body);
});

test("procurement: orders belong to a chosen branch/outlet inside the user's scope, filter by location, deliver once", async () => {
  const north = await Branch.create({ name: "TEST North", code: "TN1", type: "Retail" });
  const south = await Branch.create({ name: "TEST South", code: "TS9", type: "Retail" });
  const mart = await Outlet.create({ name: "TEST North Mart", code: "NM1", branch: north._id, division: "supermarket" });
  const tyres = await Outlet.create({ name: "TEST North Tyres", code: "NT1", branch: north._id, division: "tyres" });
  const away = await Outlet.create({ name: "TEST South Mart", code: "SM1", branch: south._id, division: "supermarket" });
  const supplier = await Supplier.create({ name: "TEST Supplier", type: "Goods" });
  await makeUser("proc.mgr", "Procure1pass", { role: "branch", branch: north._id, branches: [north._id], outlets: [mart._id, tyres._id] });
  await makeUser("owner.proc", "Owner1Pass!", { role: "ceo" });
  const mgr = (await login("proc.mgr", "Procure1pass")).json().token;
  const ceo = (await login("owner.proc", "Owner1Pass!")).json().token;
  const po = (outlet, token = mgr, extra = {}) => call("POST", "/api/purchase-orders", { supplier: String(supplier._id), outlet: outlet && String(outlet), items: [{ description: "TEST tyres", qty: 2, unitCost: 100 }], ...extra }, token);

  const second = await po(tyres._id); // not just the first assigned outlet
  assert.equal(second.statusCode, 201, second.body);
  assert.equal(String(second.json().outlet), String(tyres._id));
  assert.equal(String(second.json().branch), String(north._id));
  assert.equal((await po(away._id)).statusCode, 403);
  assert.equal((await po(mart._id, mgr, { branch: String(south._id) })).statusCode, 400);
  assert.equal((await po(mart._id, mgr, { items: [{ description: "x", qty: -1, unitCost: 5 }] })).statusCode, 400);
  assert.equal((await po(away._id, ceo)).statusCode, 201);

  const listed = (await call("GET", `/api/purchase-orders?outlet=${tyres._id}`, undefined, ceo)).json();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].branch.name, "TEST North");
  assert.equal(listed[0].outlet.name, "TEST North Tyres");
  assert.equal((await call("GET", "/api/purchase-orders", undefined, mgr)).json().length, 1); // manager never sees South
  assert.equal((await call("GET", `/api/purchase-orders?branch=${south._id}`, undefined, mgr)).statusCode, 403);

  const id = second.json()._id;
  assert.equal((await call("PATCH", `/api/purchase-orders/${id}`, { status: "delivered" }, ceo)).statusCode, 409); // must be approved first
  assert.equal((await call("PATCH", `/api/purchase-orders/${id}`, { status: "approved" }, ceo)).statusCode, 200);
  assert.equal((await call("PATCH", `/api/purchase-orders/${id}`, { status: "delivered" }, ceo)).statusCode, 200);
  assert.equal((await call("PATCH", `/api/purchase-orders/${id}`, { status: "delivered" }, ceo)).statusCode, 409);
  assert.equal((await Supplier.findById(supplier._id)).balance, 200); // counted once
});

test("all sales register: one list across shop and fuel, scoped, filtered, sorted and totalled", async () => {
  const north = await Branch.create({ name: "TEST North", code: "RN1", type: "Retail" });
  const south = await Branch.create({ name: "TEST South", code: "RS1", type: "Retail" });
  const mart = await Outlet.create({ name: "TEST Mart", code: "RM1", branch: north._id, division: "supermarket" });
  const tyres = await Outlet.create({ name: "TEST Tyres", code: "RT1", branch: north._id, division: "tyres" });
  const far = await Outlet.create({ name: "TEST Far Mart", code: "RF1", branch: south._id, division: "supermarket" });
  const pump = await Outlet.create({ name: "TEST Pump", code: "RP1", branch: north._id, division: "fuel" });
  const ama = await makeUser("ama.till", "AmaTill2026", { role: "cashier", branch: north._id, branches: [north._id], outlets: [mart._id] });
  await makeUser("reg.mgr", "Manager3pass", { role: "branch", branch: north._id, branches: [north._id] });
  await makeUser("reg.owner", "Owner1Pass!", { role: "ceo" });
  const sale = (n, outlet, branch, category, total, method, extra = {}) => Sale.create({ invoiceNumber: n, branch, outlet, cashier: ama._id, items: [{ name: `${category} item`, category, price: total, qty: 1 }], subtotal: total, tax: 0, total, paymentMethod: method, ...extra });
  await sale("R-1", mart._id, north._id, "Grocery", 100, "Cash");
  await sale("R-2", tyres._id, north._id, "Tyre", 900, "Mobile Money");
  await sale("R-3", far._id, south._id, "Grocery", 40, "Card");
  await sale("R-4", mart._id, north._id, "Grocery", 60, "Cash", { status: "voided" });
  await sale("R-5", mart._id, north._id, "Grocery", 70, "Cash", { channel: "quotation" });
  await FuelSale.collection.insertOne({ number: "FS-1", branch: north._id, outlet: pump._id, station: new mongoose.Types.ObjectId(), fuelType: "Diesel", litresMl: 20000, amountCents: 30000, creditCents: 0, prepaidCents: 0, payments: [{ method: "momo", amountCents: 30000 }], transactionAt: new Date(), status: "posted" });
  const owner = (await login("reg.owner", "Owner1Pass!")).json().token;
  const mgr = (await login("reg.mgr", "Manager3pass")).json().token;
  const till = (await login("ama.till", "AmaTill2026")).json().token;
  const get = (qs, token = owner) => call("GET", `/api/sales/register?period=today&${qs}`, undefined, token);

  const all = (await get("")).json();
  assert.equal(all.total, 4); // voided and quotations are left out by default
  assert.equal(all.summary.total, 1340);
  assert.deepEqual(all.rows.map(r => r.number).sort(), ["FS-1", "R-1", "R-2", "R-3"]);
  assert.equal(all.breakdown.line.find(x => x.id === "fuel").total, 300);
  assert.equal(all.breakdown.method.find(x => x.id === "momo").total, 1200);
  assert.equal(all.breakdown.branch[0].name, "TEST North");

  const byAmount = (await get("sort=amount&dir=asc")).json();
  assert.deepEqual(byAmount.rows.map(r => r.total), [40, 100, 300, 900]);
  const byOutlet = (await get("sort=outlet&dir=asc")).json();
  assert.deepEqual(byOutlet.rows.map(r => r.outlet.name), ["TEST Far Mart", "TEST Mart", "TEST Pump", "TEST Tyres"]);
  assert.equal((await get(`outlet=${mart._id}`)).json().total, 1);
  assert.equal((await get("line=supermarket")).json().summary.total, 140);
  assert.equal((await get("method=cash")).json().total, 1);
  assert.equal((await get("status=cancelled")).json().rows[0].number, "R-4");
  assert.equal((await get("q=tyre")).json().rows[0].number, "R-2");
  const paged = (await get("limit=2&page=2&sort=amount&dir=desc")).json();
  assert.deepEqual(paged.rows.map(r => r.total), [100, 40]);

  const mine = (await get("", mgr)).json(); // a branch manager sees only their branch
  assert.equal(mine.total, 3);
  assert.ok(mine.rows.every(r => r.branch.name === "TEST North"));
  assert.equal((await get(`branch=${south._id}`, mgr)).statusCode, 403);
  assert.equal((await get("", till)).statusCode, 403); // cashiers need the sales.view privilege
  assert.equal((await get("line=nonsense")).statusCode, 400);
});
