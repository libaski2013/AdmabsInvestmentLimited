// Cash Flow monitor for the owner (super_admin), CEO and anyone they grant
// the "cashflow.view" privilege: money received at every
// cash point (outlet) across the integrated system, by payment type, for any period.
//
// Sources
//   Shop sales        Sale (posted, not quotations): each payment line by method;
//                     negative-total returns with no payment lines count as refunds.
//   Fuel shifts       FuelPeriodV2.collections {cash, momo, card} in cents — the money
//                     actually collected at shift close (draft shifts excluded).
//   Fuel credit       FuelSaleV2.creditCents — fuel issued on company account (not cash).
//   Debt collections  CustomerPayment (shop) and FuelPaymentV2 (fuel companies), by method.
//   Expenses          Expense (approved) — money paid out.
//   Sales by line     Value of goods and services sold (Sale items by category,
//                     each sale's total shared across its items; fuel from FuelSaleV2).
// Test/training stations and "[TEST ONLY]" outlets are always excluded.

import mongoose from 'mongoose';
import Sale from '../models/Sale.js';
import User from '../models/User.js';
import Outlet from '../models/Outlet.js';
import Branch from '../models/Branch.js';
import Expense from '../models/Expense.js';
import CustomerPayment from '../models/CustomerPayment.js';
import { Period, FuelSale, Payment as FuelPayment, Station } from '../fuel/models.js';

export const METHODS = ['cash', 'momo', 'card', 'bank', 'cheque', 'other'];
const DAY = 86400000;

export function methodKey(raw) {
  const m = String(raw || '').toLowerCase().replace(/[^a-z]/g, '');
  if (m === 'cash') return 'cash';
  if (['momo', 'mobilemoney', 'mobile'].includes(m)) return 'momo';
  if (['card', 'pos', 'visa', 'mastercard', 'debitcard', 'creditcard'].includes(m)) return 'card';
  if (['banktransfer', 'bank', 'transfer'].includes(m)) return 'bank';
  if (m === 'cheque' || m === 'check') return 'cheque';
  if (['customercredit', 'credit', 'oncredit', 'account'].includes(m)) return 'credit';
  return 'other';
}

const empty = () => ({ cash: 0, momo: 0, card: 0, bank: 0, cheque: 0, other: 0, credit: 0, refunds: 0, debt: 0, expenses: 0, transactions: 0 });
const round = n => Math.round(n * 100) / 100;

// Ghana is UTC+0 all year, so UTC calendar boundaries are Ghana boundaries.
export function resolveRange(q = {}, now = new Date()) {
  const startOfDay = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const today = startOfDay(now);
  let from, to = new Date(today.getTime() + DAY), label;
  switch (q.period) {
    case 'yesterday': from = new Date(today.getTime() - DAY); to = today; label = 'Yesterday'; break;
    case 'week': { const dow = (today.getUTCDay() + 6) % 7; from = new Date(today.getTime() - dow * DAY); label = 'This week'; break; }
    case 'month': from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)); label = 'This month'; break;
    case 'year': from = new Date(Date.UTC(today.getUTCFullYear(), 0, 1)); label = 'This year'; break;
    case 'all': from = new Date(Date.UTC(2015, 0, 1)); label = 'All time'; break;
    case 'custom': {
      const a = Date.parse(q.from), b = Date.parse(q.to);
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) throw Object.assign(new Error('Choose a valid start and end date'), { statusCode: 400 });
      if (b - a > 20 * 366 * DAY) throw Object.assign(new Error('Choose a range of at most 20 years'), { statusCode: 400 });
      from = startOfDay(new Date(a)); to = new Date(startOfDay(new Date(b)).getTime() + DAY); label = 'Custom range'; break;
    }
    default: from = today; label = 'Today';
  }
  const span = to - from;
  const bucket = ['day', 'week', 'month', 'year'].includes(q.bucket) ? q.bucket
    : span <= 2 * DAY ? 'hour' : span <= 62 * DAY ? 'day' : span <= 2 * 366 * DAY ? 'month' : 'year';
  return { from, to, label, bucket, previous: { from: new Date(from.getTime() - span), to: from } };
}

// Bucket key in Ghana time (UTC).
export function bucketKey(date, bucket) {
  const d = new Date(date);
  const y = d.getUTCFullYear(), mo = String(d.getUTCMonth() + 1).padStart(2, '0'), da = String(d.getUTCDate()).padStart(2, '0');
  if (bucket === 'hour') return `${y}-${mo}-${da}T${String(d.getUTCHours()).padStart(2, '0')}`;
  if (bucket === 'day') return `${y}-${mo}-${da}`;
  if (bucket === 'week') { const t = Date.UTC(y, d.getUTCMonth(), d.getUTCDate()); const monday = new Date(t - ((d.getUTCDay() + 6) % 7) * DAY); return monday.toISOString().slice(0, 10); }
  if (bucket === 'month') return `${y}-${mo}`;
  return String(y);
}

export async function excludedOutlets() {
  const [testStations, testNamed] = await Promise.all([
    Station.find({ demoBatch: { $exists: true } }).distinct('outlet'),
    Outlet.find({ name: /^\[TEST ONLY\]/i }).distinct('_id'),
  ]);
  return [...testStations, ...testNamed];
}

export async function cashflow({ from, to, bucket }) {
  const excluded = await excludedOutlets();
  const notTest = { $nin: excluded };
  const testStations = await Station.find({ demoBatch: { $exists: true } }).distinct('_id');

  const [salesLines, refunds, fuelPeriods, fuelCredit, debtShop, debtFuel, expenses] = await Promise.all([
    Sale.aggregate([
      { $match: { createdAt: { $gte: from, $lt: to }, status: 'posted', channel: { $ne: 'quotation' }, outlet: notTest } },
      { $project: { outlet: 1, createdAt: 1, lines: { $cond: [{ $gt: [{ $size: { $ifNull: ['$payments', []] } }, 0] }, '$payments', { $cond: [{ $gt: ['$total', 0] }, [{ method: '$paymentMethod', amount: '$total' }], []] }] } } },
      { $unwind: { path: '$lines', includeArrayIndex: 'i' } },
      { $project: { outlet: 1, createdAt: 1, method: '$lines.method', amount: '$lines.amount', first: { $eq: ['$i', 0] } } },
    ]).allowDiskUse(true),
    Sale.find({ createdAt: { $gte: from, $lt: to }, status: 'posted', total: { $lt: 0 }, outlet: notTest }).select('outlet total createdAt').lean(),
    Period.find({ closedAt: { $gte: from, $lt: to }, status: { $in: ['submitted', 'approved', 'posted'] }, station: { $nin: testStations } }).select('outlet closedAt collections').lean(),
    FuelSale.find({ transactionAt: { $gte: from, $lt: to }, status: 'posted', creditCents: { $gt: 0 }, station: { $nin: testStations } }).select('outlet transactionAt creditCents').lean(),
    CustomerPayment.find({ receivedAt: { $gte: from, $lt: to }, status: 'posted', outlet: notTest }).select('outlet receivedAt amount method').lean(),
    FuelPayment.find({ receivedAt: { $gte: from, $lt: to }, status: 'posted', station: { $nin: testStations } }).select('outlet receivedAt amountCents method').lean(),
    Expense.find({ createdAt: { $gte: from, $lt: to }, status: 'approved', outlet: notTest }).select('outlet amount createdAt').lean(),
  ]);

  const totals = empty(), outlets = new Map(), timeline = new Map();
  const at = (outlet) => { const k = outlet ? String(outlet) : 'unassigned'; if (!outlets.has(k)) outlets.set(k, empty()); return outlets.get(k); };
  const tl = (date) => { const k = bucketKey(date, bucket); if (!timeline.has(k)) timeline.set(k, empty()); return timeline.get(k); };
  const add = (outlet, date, field, amount, countTxn = false) => {
    if (!amount) return;
    for (const row of [totals, at(outlet), tl(date)]) { row[field] += amount; if (countTxn) row.transactions += 1; }
  };

  for (const l of salesLines) add(l.outlet, l.createdAt, methodKey(l.method), Number(l.amount) || 0, l.first);
  for (const r of refunds) add(r.outlet, r.createdAt, 'refunds', -Number(r.total) || 0);
  for (const p of fuelPeriods) {
    const c = p.collections || {};
    let first = true;
    for (const [m, cents] of Object.entries(c)) { add(p.outlet, p.closedAt, methodKey(m), (Number(cents) || 0) / 100, first); first = false; }
  }
  for (const s of fuelCredit) add(s.outlet, s.transactionAt, 'credit', s.creditCents / 100);
  for (const p of debtShop) { add(p.outlet, p.receivedAt, methodKey(p.method), p.amount); add(p.outlet, p.receivedAt, 'debt', p.amount); }
  for (const p of debtFuel) { const v = p.amountCents / 100; add(p.outlet, p.receivedAt, methodKey(p.method), v); add(p.outlet, p.receivedAt, 'debt', v); }
  for (const e of expenses) add(e.outlet, e.createdAt, 'expenses', e.amount);

  const finish = row => {
    const received = METHODS.reduce((n, m) => n + row[m], 0);
    const out = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, k === 'transactions' ? v : round(v)]));
    return { ...out, received: round(received), net: round(received - row.refunds - row.expenses) };
  };

  const ids = [...outlets.keys()].filter(k => k !== 'unassigned' && mongoose.isValidObjectId(k));
  const docs = await Outlet.find({ _id: { $in: ids } }).select('name code division branch active').populate({ path: 'branch', model: Branch, select: 'name' }).lean();
  const byId = new Map(docs.map(o => [String(o._id), o]));
  const points = [...outlets.entries()].map(([k, row]) => {
    const o = byId.get(k);
    return { id: k, name: o?.name || 'Unassigned', code: o?.code || '', division: o?.division || 'other', branch: o?.branch?.name || '', active: o?.active !== false, ...finish(row) };
  }).sort((a, b) => b.received - a.received);

  const divisions = {};
  for (const p of points) {
    const d = (divisions[p.division] ||= { division: p.division, received: 0, credit: 0, outlets: 0, transactions: 0 });
    d.received = round(d.received + p.received); d.credit = round(d.credit + p.credit); d.outlets += 1; d.transactions += p.transactions;
  }

  return {
    totals: finish(totals),
    points,
    divisions: Object.values(divisions).sort((a, b) => b.received - a.received),
    timeline: [...timeline.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, row]) => ({ key, ...finish(row) })),
  };
}

// Business lines shown as "what was sold" cards. Keys are stable API names.
export const LINES = ['fuel', 'tyres', 'rims', 'batteries', 'lubricants', 'services', 'supermarket', 'restaurant', 'hotel', 'other'];
const SUPERMARKET = ['Grocery', 'Beverages', 'Snacks', 'Household', 'Bakery', 'Dairy'];
export function lineKey(category) {
  const c = String(category || '');
  if (c === 'Fuel') return 'fuel';
  if (c === 'Tyre') return 'tyres';
  if (c === 'Rim') return 'rims';
  if (c === 'Battery') return 'batteries';
  if (c === 'Lubricant') return 'lubricants';
  if (c === 'Service') return 'services';
  if (SUPERMARKET.includes(c)) return 'supermarket';
  if (c === 'Restaurant') return 'restaurant';
  if (c === 'Hotel') return 'hotel';
  return 'other';
}

// Sales value per business line. Each sale's total (after discount and VAT) is
// shared across its items by item value, so the lines add up to the sales total.
export async function salesByLine({ from, to }) {
  const excluded = await excludedOutlets();
  const testStations = await Station.find({ demoBatch: { $exists: true } }).distinct('_id');
  const [items, fuel] = await Promise.all([
    Sale.aggregate([
      { $match: { createdAt: { $gte: from, $lt: to }, status: 'posted', channel: { $ne: 'quotation' }, total: { $gt: 0 }, outlet: { $nin: excluded } } },
      { $project: { total: 1, items: 1, gross: { $sum: { $map: { input: { $ifNull: ['$items', []] }, as: 'i', in: { $multiply: [{ $ifNull: ['$$i.price', 0] }, { $ifNull: ['$$i.qty', 0] }] } } } } } },
      { $unwind: '$items' },
      { $group: {
        _id: { category: '$items.category', sale: '$_id' },
        qty: { $sum: '$items.qty' },
        value: { $sum: { $cond: [{ $gt: ['$gross', 0] }, { $divide: [{ $multiply: ['$total', '$items.price', '$items.qty'] }, '$gross'] }, 0] } },
      } },
      { $group: { _id: '$_id.category', qty: { $sum: '$qty' }, value: { $sum: '$value' }, sales: { $sum: 1 } } },
    ]).allowDiskUse(true),
    FuelSale.aggregate([
      { $match: { transactionAt: { $gte: from, $lt: to }, status: 'posted', station: { $nin: testStations } } },
      { $group: { _id: null, value: { $sum: '$amountCents' }, litres: { $sum: '$litresMl' }, sales: { $sum: 1 } } },
    ]),
  ]);
  const lines = Object.fromEntries(LINES.map(k => [k, { key: k, value: 0, qty: 0, sales: 0 }]));
  for (const row of items) { const l = lines[lineKey(row._id)]; l.value += row.value; l.qty += row.qty; l.sales += row.sales; }
  if (fuel[0]) { lines.fuel.value += fuel[0].value / 100; lines.fuel.qty += fuel[0].litres / 1000; lines.fuel.sales += fuel[0].sales; }
  return LINES.map(k => ({ ...lines[k], value: round(lines[k].value), qty: round(lines[k].qty) }));
}

export default async function cashflowRoutes(fastify) {
  // Super Admin and CEO always see the company-wide monitor. Anyone else needs
  // the "cashflow.view" privilege, checked against the live account so a grant
  // or removal by the Super Admin takes effect at once.
  const canView = async (request, reply) => {
    if (['super_admin', 'ceo'].includes(request.user?.role)) return;
    const account = mongoose.isValidObjectId(request.user?.id) && await User.findById(request.user.id).select('permissions active').lean();
    if (!account || account.active === false || !account.permissions?.includes('cashflow.view')) {
      return reply.code(403).send({ error: 'Ask the Super Admin for the Cash Flow monitor privilege' });
    }
  };
  const ownerOnly = { preHandler: [fastify.authenticate, canView] };

  fastify.get('/api/cashflow', ownerOnly, async (request, reply) => {
    let range;
    try { range = resolveRange(request.query || {}); } catch (e) { return reply.code(e.statusCode || 400).send({ error: e.message }); }
    const [current, previous, lines, previousLines] = await Promise.all([
      cashflow(range),
      cashflow({ ...range.previous, bucket: range.bucket }).then(r => r.totals),
      salesByLine(range),
      salesByLine(range.previous),
    ]);
    const before = new Map(previousLines.map(l => [l.key, l.value]));
    const lastSale = await Sale.findOne({ status: 'posted' }).sort({ createdAt: -1 }).select('createdAt').lean();
    return {
      range: { from: range.from, to: range.to, label: range.label, bucket: range.bucket },
      ...current,
      previous,
      lines: lines.map(l => ({ ...l, previous: before.get(l.key) || 0 })),
      lastActivityAt: lastSale?.createdAt || null,
      generatedAt: new Date(),
    };
  });
}
