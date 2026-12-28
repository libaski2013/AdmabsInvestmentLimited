// Restaurant management: menu, tables, orders, kitchen tickets and billing.
// Paying an order posts an ordinary Sale (category "Restaurant") with its
// journal entry, so restaurant takings flow into the dashboard, reports and
// Cash Flow like every other outlet.
import mongoose from 'mongoose';
import Outlet from '../models/Outlet.js';
import Sale from '../models/Sale.js';
import JournalEntry from '../models/JournalEntry.js';
import Customer from '../models/Customer.js';
import { MenuItem, DiningTable, RestaurantOrder } from '../restaurant/models.js';

const MANAGERS = ['ceo', 'gm', 'branch', 'sub_manager'];
const FLOOR = [...MANAGERS, 'staff', 'cashier'];
const TAX_RATE = 0.15; // same VAT treatment as the shop POS
const DAY = 864e5;
const round = n => Math.round(Number(n || 0) * 100) / 100;
const bad = (reply, code, error) => reply.code(code).send({ error });
const isId = id => mongoose.isValidObjectId(id);
const stamp = prefix => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
const ghanaHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const billable = order => order.items.filter(i => i.status !== 'void');
const orderTotals = (order, discount = 0) => {
  const gross = round(billable(order).reduce((s, i) => s + i.price * i.qty, 0));
  const subtotal = round(Math.max(0, gross - Number(discount || 0)));
  const tax = round(subtotal * TAX_RATE);
  return { gross, subtotal, tax, total: round(subtotal + tax) };
};
const pick = (body, keys) => Object.fromEntries(keys.filter(k => body?.[k] !== undefined).map(k => [k, body[k]]));

export default async function restaurantRoutes(fastify) {
  const manage = { preHandler: [fastify.authenticate, fastify.requirePermission('restaurant.manage', ...MANAGERS)] };
  const floor = { preHandler: [fastify.authenticate, fastify.requirePermission('restaurant.order', ...FLOOR)] };
  const kitchen = { preHandler: [fastify.authenticate, fastify.requirePermission('restaurant.kitchen', ...FLOOR)] };
  const anyStaff = { preHandler: [fastify.authenticate] };

  // A restaurant outlet the signed-in user may work at.
  const outletFor = (request, id) => isId(id)
    ? Outlet.findOne({ _id: id, division: 'restaurant', active: true, ...fastify.scopeFilter(request, 'branch', '_id') }).lean()
    : null;
  const withOutlet = async (request, reply, id) => {
    const outlet = await outletFor(request, id);
    if (!outlet) { bad(reply, 404, 'Restaurant outlet not found in your assignment'); return null; }
    return outlet;
  };
  const scoped = request => fastify.scopeFilter(request);
  const loadOrder = (request, id, extra = {}) => isId(id) ? RestaurantOrder.findOne({ _id: id, ...scoped(request), ...extra }) : null;

  fastify.get('/api/restaurant/outlets', anyStaff, async request =>
    Outlet.find({ division: 'restaurant', active: true, ...fastify.scopeFilter(request, 'branch', '_id') }).populate('branch', 'name code').sort({ name: 1 }).lean());

  // ─── Menu ───
  fastify.get('/api/restaurant/menu', anyStaff, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    return MenuItem.find({ outlet: outlet._id, active: true }).sort({ category: 1, name: 1 }).lean();
  });
  fastify.post('/api/restaurant/menu', manage, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.body?.outlet); if (!outlet) return;
    if (!String(request.body?.name || '').trim()) return bad(reply, 400, 'Enter the dish name');
    if (!(Number(request.body?.price) >= 0)) return bad(reply, 400, 'Enter a valid price');
    const item = await MenuItem.create({ ...pick(request.body, ['name', 'category', 'price', 'icon', 'description', 'station', 'prepMinutes', 'available']), outlet: outlet._id, branch: outlet.branch });
    return reply.code(201).send(item);
  });
  fastify.patch('/api/restaurant/menu/:id', manage, async (request, reply) => {
    const item = isId(request.params.id) && await MenuItem.findOne({ _id: request.params.id, active: true, ...scoped(request) });
    if (!item) return bad(reply, 404, 'Menu item not found');
    Object.assign(item, pick(request.body, ['name', 'category', 'price', 'icon', 'description', 'station', 'prepMinutes', 'available']));
    try { await item.save(); } catch (e) { return bad(reply, 400, e.message); }
    return item;
  });
  fastify.delete('/api/restaurant/menu/:id', manage, async (request, reply) => {
    const item = isId(request.params.id) && await MenuItem.findOneAndUpdate({ _id: request.params.id, ...scoped(request) }, { active: false });
    if (!item) return bad(reply, 404, 'Menu item not found');
    return reply.code(204).send();
  });

  // ─── Tables ───
  fastify.get('/api/restaurant/tables', anyStaff, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    return DiningTable.find({ outlet: outlet._id, active: true }).sort({ area: 1, name: 1 }).lean();
  });
  fastify.post('/api/restaurant/tables', manage, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.body?.outlet); if (!outlet) return;
    if (!String(request.body?.name || '').trim()) return bad(reply, 400, 'Enter the table name');
    if (await DiningTable.exists({ outlet: outlet._id, active: true, name: String(request.body.name).trim() })) return bad(reply, 409, 'A table with that name already exists');
    return reply.code(201).send(await DiningTable.create({ ...pick(request.body, ['name', 'seats', 'area']), outlet: outlet._id, branch: outlet.branch }));
  });
  fastify.patch('/api/restaurant/tables/:id', manage, async (request, reply) => {
    const table = isId(request.params.id) && await DiningTable.findOne({ _id: request.params.id, active: true, ...scoped(request) });
    if (!table) return bad(reply, 404, 'Table not found');
    Object.assign(table, pick(request.body, ['name', 'seats', 'area'])); await table.save(); return table;
  });
  fastify.delete('/api/restaurant/tables/:id', manage, async (request, reply) => {
    if (!isId(request.params.id)) return bad(reply, 404, 'Table not found');
    if (await RestaurantOrder.exists({ table: request.params.id, status: { $in: ['open', 'paying'] } })) return bad(reply, 409, 'This table has an open order');
    const table = await DiningTable.findOneAndUpdate({ _id: request.params.id, ...scoped(request) }, { active: false });
    if (!table) return bad(reply, 404, 'Table not found');
    return reply.code(204).send();
  });

  // ─── Orders ───
  // Builds order lines from menu ids so prices always come from the menu.
  async function linesFrom(outletId, items, reply) {
    if (!Array.isArray(items)) return [];
    const ids = items.map(i => i.menuItem).filter(isId);
    const menu = new Map((await MenuItem.find({ _id: { $in: ids }, outlet: outletId, active: true }).lean()).map(m => [String(m._id), m]));
    const lines = [];
    for (const i of items) {
      const m = menu.get(String(i.menuItem));
      if (!m) { bad(reply, 400, 'A dish is not on this restaurant\'s menu'); return null; }
      if (!m.available) { bad(reply, 409, `${m.name} is not available right now`); return null; }
      const qty = Math.floor(Number(i.qty || 1));
      if (!(qty >= 1 && qty <= 500)) { bad(reply, 400, `Enter a valid quantity for ${m.name}`); return null; }
      lines.push({ menuItem: m._id, name: m.name, category: m.category, icon: m.icon, station: m.station, price: m.price, qty, notes: i.notes ? String(i.notes).slice(0, 200) : undefined });
    }
    return lines;
  }

  fastify.get('/api/restaurant/orders', floor, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const filter = { outlet: outlet._id };
    if (request.query?.status === 'open') filter.status = { $in: ['open', 'paying'] };
    else filter.createdAt = { $gte: new Date(Date.now() - DAY) };
    return RestaurantOrder.find(filter).populate('waiter', 'name').sort({ createdAt: -1 }).limit(300).lean();
  });

  fastify.post('/api/restaurant/orders', floor, async (request, reply) => {
    const body = request.body || {};
    const outlet = await withOutlet(request, reply, body.outlet); if (!outlet) return;
    const type = ['dine_in', 'takeaway', 'delivery'].includes(body.type) ? body.type : 'dine_in';
    let table = null;
    if (type === 'dine_in') {
      table = isId(body.table) && await DiningTable.findOne({ _id: body.table, outlet: outlet._id, active: true }).lean();
      if (!table) return bad(reply, 400, 'Choose a table for a dine-in order');
      if (await RestaurantOrder.exists({ table: table._id, status: { $in: ['open', 'paying'] } })) return bad(reply, 409, `${table.name} already has an open order`);
    }
    const items = await linesFrom(outlet._id, body.items, reply); if (!items) return;
    const order = await RestaurantOrder.create({
      number: stamp('ORD'), outlet: outlet._id, branch: outlet.branch, type, table: table?._id, tableName: table?.name,
      guests: Math.max(1, Number(body.guests || 1)), customerName: body.customerName, customerPhone: body.customerPhone,
      notes: body.notes, waiter: request.user.id, items,
    });
    return reply.code(201).send(order);
  });

  fastify.post('/api/restaurant/orders/:id/items', floor, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: 'open' });
    if (!order) return bad(reply, 404, 'Open order not found');
    const items = await linesFrom(order.outlet, request.body?.items, reply); if (!items) return;
    order.items.push(...items); await order.save(); return order;
  });

  fastify.patch('/api/restaurant/orders/:id', floor, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: 'open' });
    if (!order) return bad(reply, 404, 'Open order not found');
    Object.assign(order, pick(request.body, ['guests', 'customerName', 'customerPhone', 'notes']));
    await order.save(); return order;
  });

  // Change one line: quantity/notes while still new; void any time before billing.
  fastify.patch('/api/restaurant/orders/:id/items/:itemId', floor, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: 'open' });
    const item = order?.items.id(request.params.itemId);
    if (!item) return bad(reply, 404, 'Order line not found');
    const { qty, notes, status, reason } = request.body || {};
    if (status === 'void') {
      if (item.status !== 'new' && !String(reason || '').trim()) return bad(reply, 400, 'Give a reason for voiding a dish the kitchen has started');
      item.status = 'void'; item.voidReason = reason;
    } else {
      if (item.status !== 'new') return bad(reply, 409, 'This dish is already in the kitchen; void it instead');
      if (qty !== undefined) { const q = Math.floor(Number(qty)); if (!(q >= 1 && q <= 500)) return bad(reply, 400, 'Enter a valid quantity'); item.qty = q; }
      if (notes !== undefined) item.notes = String(notes).slice(0, 200);
    }
    await order.save(); return order;
  });

  fastify.post('/api/restaurant/orders/:id/send', floor, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: 'open' });
    if (!order) return bad(reply, 404, 'Open order not found');
    const now = new Date(); let sent = 0;
    for (const item of order.items) if (item.status === 'new') { item.status = 'sent'; item.sentAt = now; sent += 1; }
    if (!sent) return bad(reply, 409, 'There are no new dishes to send');
    await order.save(); return order;
  });

  fastify.post('/api/restaurant/orders/:id/cancel', floor, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: 'open' });
    if (!order) return bad(reply, 404, 'Open order not found');
    const started = order.items.some(i => ['sent', 'ready', 'served'].includes(i.status));
    if (started && !String(request.body?.reason || '').trim()) return bad(reply, 400, 'Give a reason for cancelling an order the kitchen has started');
    order.status = 'cancelled'; order.cancelledAt = new Date(); order.cancelReason = request.body?.reason;
    await order.save(); return order;
  });

  // Bill the order: posts a Sale with journal entry, then closes the order.
  fastify.post('/api/restaurant/orders/:id/pay', floor, async (request, reply) => {
    if (!isId(request.params.id)) return bad(reply, 404, 'Open order not found');
    const order = await RestaurantOrder.findOneAndUpdate({ _id: request.params.id, status: 'open', ...scoped(request) }, { $set: { status: 'paying' } }, { new: true });
    if (!order) return bad(reply, 404, 'Open order not found (it may already be paid)');
    const release = () => RestaurantOrder.updateOne({ _id: order._id, status: 'paying' }, { $set: { status: 'open' } });
    try {
      const { payments, paymentMethod = 'Cash', customer, discount = 0 } = request.body || {};
      const lines = billable(order);
      if (!lines.length) { await release(); return bad(reply, 400, 'This order has no dishes to bill'); }
      const { gross, subtotal, tax, total } = orderTotals(order, discount);
      if (Number(discount) < 0 || Number(discount) > gross) { await release(); return bad(reply, 400, 'Discount cannot be more than the bill'); }
      const normalized = payments?.length ? payments.map(p => ({ method: String(p.method || 'Cash'), amount: round(p.amount), reference: p.reference })) : [{ method: paymentMethod, amount: total }];
      if (normalized.some(p => !(p.amount > 0))) { await release(); return bad(reply, 400, 'Each payment must be more than zero'); }
      const paid = round(normalized.reduce((s, p) => s + p.amount, 0));
      if (Math.abs(paid - total) > 0.01) { await release(); return bad(reply, 400, `Payments (${paid.toFixed(2)}) must equal the bill (${total.toFixed(2)})`); }
      const creditAmount = round(normalized.filter(p => p.method === 'Customer Credit').reduce((s, p) => s + p.amount, 0));
      if (creditAmount && !customer) { await release(); return bad(reply, 400, 'Select a customer before using Customer Credit'); }
      if (customer && !(isId(customer) && await Customer.exists({ _id: customer, active: { $ne: false }, ...scoped(request) }))) { await release(); return bad(reply, 404, 'Customer not found in your assigned location'); }
      const outlet = await Outlet.findById(order.outlet).select('runs24Hours').lean();
      const hour = ghanaHour();
      const workShift = outlet?.runs24Hours && (hour >= 18 || hour < 6) ? 'night' : 'day';

      const sale = await Sale.create({
        invoiceNumber: stamp('RST'), cashier: request.user.id, customer: customer || undefined, branch: order.branch, outlet: order.outlet,
        items: lines.map(i => ({ name: i.name, category: 'Restaurant', price: i.price, cost: 0, qty: i.qty })),
        subtotal, tax, total, paymentMethod: normalized.length > 1 ? 'Split' : normalized[0].method, payments: normalized,
        discount: Number(discount || 0), taxRate: TAX_RATE, channel: 'pos', workShift,
        notes: `Restaurant order ${order.number}${order.tableName ? ` · ${order.tableName}` : ''}`,
      });
      const settled = round(total - creditAmount);
      await JournalEntry.create({
        number: `JE-${sale.invoiceNumber}`, date: sale.postedAt, description: `Restaurant sale ${sale.invoiceNumber}`,
        source: 'sale', sourceId: sale._id, branch: order.branch, outlet: order.outlet, createdBy: request.user.id,
        lines: [
          ...(settled > 0 ? [{ accountCode: '1000', accountName: 'Cash and Payment Clearing', debit: settled }] : []),
          ...(creditAmount > 0 ? [{ accountCode: '1100', accountName: 'Accounts Receivable', debit: creditAmount }] : []),
          { accountCode: '4000', accountName: 'Sales Revenue', credit: subtotal },
          ...(tax > 0 ? [{ accountCode: '2100', accountName: 'VAT Payable', credit: tax }] : []),
        ],
      });
      if (customer) await Customer.findByIdAndUpdate(customer, { $inc: { balance: creditAmount, visits: 1, loyaltyPoints: Math.floor(total) }, $set: { lastVisit: sale.postedAt } });

      const now = new Date();
      for (const item of order.items) if (['new', 'sent', 'ready'].includes(item.status)) { item.status = 'served'; item.servedAt = item.servedAt || now; }
      Object.assign(order, { status: 'paid', paidAt: now, sale: sale._id, invoiceNumber: sale.invoiceNumber, total });
      await order.save();
      return { order, sale };
    } catch (error) {
      await release();
      throw error;
    }
  });

  // ─── Kitchen display ───
  fastify.get('/api/restaurant/kitchen', kitchen, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const orders = await RestaurantOrder.find({ outlet: outlet._id, status: { $in: ['open', 'paying'] }, 'items.status': { $in: ['sent', 'ready'] } }).populate('waiter', 'name').sort({ createdAt: 1 }).lean();
    return orders.map(o => ({ ...o, items: o.items.filter(i => ['sent', 'ready'].includes(i.status)) }));
  });

  // Kitchen marks a line (or every sent line of the order) ready; floor marks it served.
  fastify.post('/api/restaurant/orders/:id/items/:itemId/status', kitchen, async (request, reply) => {
    const order = await loadOrder(request, request.params.id, { status: { $in: ['open', 'paying'] } });
    if (!order) return bad(reply, 404, 'Order not found');
    const next = request.body?.status;
    const flow = { ready: 'sent', served: 'ready', sent: 'ready' }; // "sent" moves a ready dish back to cooking
    if (!flow[next]) return bad(reply, 400, 'Status must be ready, served or sent');
    const targets = request.params.itemId === 'all' ? order.items.filter(i => i.status === flow[next]) : [order.items.id(request.params.itemId)].filter(Boolean);
    if (!targets.length || targets.some(i => i.status !== flow[next])) return bad(reply, 409, 'That dish has already moved on; refresh the screen');
    const now = new Date();
    for (const item of targets) { item.status = next; if (next === 'ready') item.readyAt = now; if (next === 'served') item.servedAt = now; if (next === 'sent') item.readyAt = undefined; }
    await order.save(); return order;
  });

  // ─── Today at a glance ───
  fastify.get('/api/restaurant/summary', floor, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const now = new Date(); const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); // Ghana = UTC
    const [sales, orders] = await Promise.all([
      Sale.find({ outlet: outlet._id, status: 'posted', createdAt: { $gte: from } }).select('total payments items createdAt').lean(),
      RestaurantOrder.find({ outlet: outlet._id, createdAt: { $gte: from } }).select('status type items createdAt paidAt').lean(),
    ]);
    const byMethod = {}; const dishes = new Map(); const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, total: 0, orders: 0 }));
    for (const s of sales) {
      for (const p of s.payments || []) byMethod[p.method] = round((byMethod[p.method] || 0) + p.amount);
      for (const i of s.items || []) { const d = dishes.get(i.name) || { name: i.name, qty: 0, value: 0 }; d.qty += i.qty; d.value = round(d.value + i.price * i.qty); dishes.set(i.name, d); }
      const h = hours[new Date(s.createdAt).getUTCHours()]; h.total = round(h.total + s.total); h.orders += 1;
    }
    const prep = orders.flatMap(o => o.items).filter(i => i.sentAt && i.readyAt).map(i => (new Date(i.readyAt) - new Date(i.sentAt)) / 60000);
    const revenue = round(sales.reduce((s, x) => s + x.total, 0));
    return {
      outlet: { _id: outlet._id, name: outlet.name },
      revenue, bills: sales.length, averageBill: sales.length ? round(revenue / sales.length) : 0,
      openOrders: orders.filter(o => ['open', 'paying'].includes(o.status)).length,
      cancelled: orders.filter(o => o.status === 'cancelled').length,
      inKitchen: orders.filter(o => ['open', 'paying'].includes(o.status)).flatMap(o => o.items).filter(i => i.status === 'sent').length,
      averagePrepMinutes: prep.length ? round(prep.reduce((a, b) => a + b, 0) / prep.length) : null,
      byType: ['dine_in', 'takeaway', 'delivery'].map(type => ({ type, orders: orders.filter(o => o.type === type && o.status === 'paid').length })),
      byMethod, topDishes: [...dishes.values()].sort((a, b) => b.value - a.value).slice(0, 8), hours,
    };
  });
}
