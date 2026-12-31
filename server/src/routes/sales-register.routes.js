import mongoose from 'mongoose';
import Sale from '../models/Sale.js';
import Branch from '../models/Branch.js';
import Outlet from '../models/Outlet.js';
import User from '../models/User.js';
import Customer from '../models/Customer.js';
import { FuelSale } from '../fuel/models.js';
import { LINES, resolveRange, excludedOutlets } from './cashflow.routes.js';

// General sales register: every posted sale in one list (shop, supermarket,
// restaurant, guest house and fuel station), filtered, sorted and paged on the
// server, with totals and breakdowns for the whole filtered set.

const { ObjectId } = mongoose.Types;
const oid = v => (v instanceof ObjectId ? v : new ObjectId(String(v)));
const ids = list => list.map(oid);
const round = n => Math.round(Number(n || 0) * 100) / 100;
const SUPERMARKET = ['Grocery', 'Beverages', 'Snacks', 'Household', 'Bakery', 'Dairy'];
export const REGISTER_METHODS = ['cash', 'momo', 'card', 'bank', 'cheque', 'credit', 'other'];
const SORTS = { date: 'at', amount: 'total', invoice: 'number', line: 'line', method: 'method', qty: 'qty', branch: 'branchName', outlet: 'outletName', cashier: 'cashierName' };

// Same mapping as cashflow's lineKey/methodKey, as aggregation expressions.
const lineOf = category => ({ $switch: { branches: [
  { case: { $eq: [category, 'Fuel'] }, then: 'fuel' },
  { case: { $eq: [category, 'Tyre'] }, then: 'tyres' },
  { case: { $eq: [category, 'Rim'] }, then: 'rims' },
  { case: { $eq: [category, 'Battery'] }, then: 'batteries' },
  { case: { $eq: [category, 'Lubricant'] }, then: 'lubricants' },
  { case: { $eq: [category, 'Service'] }, then: 'services' },
  { case: { $in: [category, SUPERMARKET] }, then: 'supermarket' },
  { case: { $eq: [category, 'Restaurant'] }, then: 'restaurant' },
  { case: { $eq: [category, 'Hotel'] }, then: 'hotel' },
], default: 'other' } });
const methodOf = raw => {
  const m = { $toLower: { $ifNull: [raw, ''] } };
  const has = regex => ({ $regexMatch: { input: m, regex } });
  return { $switch: { branches: [
    { case: has('^\\s*cash\\s*$'), then: 'cash' },
    { case: has('momo|mobile'), then: 'momo' },
    { case: has('card|^pos$|visa|master'), then: 'card' },
    { case: has('bank|transfer'), then: 'bank' },
    { case: has('cheque|check'), then: 'cheque' },
    { case: has('credit|account'), then: 'credit' },
  ], default: 'other' } };
};

function scopeMatch(fastify, request) {
  const scope = fastify.scopeFilter(request);
  const out = {};
  for (const [k, v] of Object.entries(scope)) out[k] = v && v.$in ? { $in: ids(v.$in) } : v;
  return out;
}

export default async function salesRegisterRoutes(fastify) {
  const guard = { preHandler: [fastify.authenticate, fastify.requirePermission('sales.view', 'ceo', 'gm', 'finance', 'accountant', 'auditor', 'branch', 'sub_manager')] };

  fastify.get('/api/sales/register', guard, async (request, reply) => {
    const q = request.query || {};
    let range;
    try { range = resolveRange(q); } catch (e) { return reply.code(e.statusCode || 400).send({ error: e.message }); }
    for (const key of ['branch', 'outlet', 'cashier']) if (q[key] && !mongoose.isValidObjectId(q[key])) return reply.code(400).send({ error: `Invalid ${key}` });
    const companyWide = ['super_admin', 'ceo', 'gm'].includes(request.user.role);
    if (!companyWide && q.branch && !request.user.branchIds?.includes(String(q.branch))) return reply.code(403).send({ error: 'That branch is outside your assignment' });
    if (!companyWide && q.outlet && request.user.outletIds?.length && !request.user.outletIds.includes(String(q.outlet))) return reply.code(403).send({ error: 'That outlet is outside your assignment' });
    if (q.line && !LINES.includes(q.line) && q.line !== 'mixed') return reply.code(400).send({ error: 'Unknown business line' });
    if (q.method && !REGISTER_METHODS.includes(q.method)) return reply.code(400).send({ error: 'Unknown payment method' });

    const exporting = q.export === '1';
    const limit = Math.min(exporting ? 5000 : 200, Math.max(1, Number(q.limit) || 50));
    const page = Math.max(1, Number(q.page) || 1);
    const sortField = SORTS[q.sort] || 'at';
    const dir = q.dir === 'asc' ? 1 : -1;
    const status = ['posted', 'cancelled', 'all'].includes(q.status) ? q.status : 'posted';

    const excluded = await excludedOutlets();
    const where = { ...scopeMatch(fastify, request), ...(q.branch ? { branch: oid(q.branch) } : {}) };
    if (q.outlet) where.outlet = oid(q.outlet);
    const outletRule = where.outlet ? { $and: [{ outlet: where.outlet }, { outlet: { $nin: excluded } }] } : { outlet: { $nin: excluded } };
    delete where.outlet;
    const time = field => ({ [field]: { $gte: range.from, $lt: range.to } });

    const saleStatus = status === 'posted' ? { status: 'posted' } : status === 'cancelled' ? { status: { $in: ['returned', 'voided'] } } : { status: { $in: ['posted', 'returned', 'voided'] } };
    const salePipeline = [
      { $match: { ...time('createdAt'), ...where, ...outletRule, ...saleStatus, channel: { $ne: 'quotation' } } },
      { $project: {
        kind: 'sale', number: '$invoiceNumber', at: '$createdAt', branch: 1, outlet: 1, cashier: 1, customer: 1, status: 1,
        subtotal: 1, tax: 1, discount: { $ifNull: ['$discount', 0] }, total: 1,
        qty: { $sum: '$items.qty' },
        items: { $map: { input: { $ifNull: ['$items', []] }, as: 'i', in: { name: '$$i.name', qty: '$$i.qty', price: '$$i.price', category: '$$i.category' } } },
        lines: { $setUnion: [{ $map: { input: { $ifNull: ['$items', []] }, as: 'i', in: lineOf('$$i.category') } }] },
        payments: { $cond: [{ $gt: [{ $size: { $ifNull: ['$payments', []] } }, 0] },
          { $map: { input: '$payments', as: 'p', in: { method: methodOf('$$p.method'), amount: '$$p.amount', reference: '$$p.reference' } } },
          [{ method: methodOf('$paymentMethod'), amount: '$total' }]] },
      } },
    ];
    const fuelStatus = status === 'posted' ? { status: 'posted' } : status === 'cancelled' ? { status: 'reversed' } : {};
    const fuelPipeline = [
      { $match: { ...time('transactionAt'), ...where, ...outletRule, ...fuelStatus } },
      { $project: {
        kind: 'fuel', number: 1, at: '$transactionAt', branch: 1, outlet: 1, cashier: '$attendant', customer: 1,
        status: { $cond: [{ $eq: ['$status', 'reversed'] }, 'voided', 'posted'] },
        qty: { $divide: ['$litresMl', 1000] },
        subtotal: { $divide: ['$amountCents', 100] }, tax: { $literal: 0 }, discount: { $literal: 0 }, total: { $divide: ['$amountCents', 100] },
        items: [{ name: { $concat: [{ $ifNull: ['$fuelType', 'Fuel'] }, { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$registration', ''] } }, 0] }, { $concat: [' · ', '$registration'] }, ''] }] }, qty: { $divide: ['$litresMl', 1000] }, price: { $cond: [{ $gt: ['$litresMl', 0] }, { $divide: [{ $multiply: ['$amountCents', 10] }, '$litresMl'] }, 0] }, category: 'Fuel' }],
        lines: ['fuel'],
        payments: { $concatArrays: [
          { $map: { input: { $ifNull: ['$payments', []] }, as: 'p', in: { method: methodOf('$$p.method'), amount: { $divide: ['$$p.amountCents', 100] }, reference: '$$p.reference' } } },
          { $cond: [{ $gt: ['$creditCents', 0] }, [{ method: 'credit', amount: { $divide: ['$creditCents', 100] } }], []] },
          { $cond: [{ $gt: ['$prepaidCents', 0] }, [{ method: 'other', amount: { $divide: ['$prepaidCents', 100] } }], []] },
        ] },
      } },
    ];

    const after = { $match: {} };
    if (q.line) after.$match.line = q.line;
    if (q.method) after.$match['payments.method'] = q.method;
    if (q.cashier) after.$match.cashier = oid(q.cashier);
    if (q.q) {
      const rx = new RegExp(String(q.q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      after.$match.$or = [{ number: rx }, { 'items.name': rx }];
    }
    const withFuel = !q.line || q.line === 'fuel';
    const nameLookup = (from, local, as) => [{ $lookup: { from, localField: local, foreignField: '_id', as: `${as}Doc`, pipeline: [{ $project: { name: 1 } }] } }, { $set: { [as]: { $ifNull: [{ $first: `$${as}Doc.name` }, ''] } } }, { $unset: `${as}Doc` }];
    const sortStage = { $sort: { [sortField]: dir, at: -1, _id: 1 } };
    const nameSort = ['branchName', 'outletName', 'cashierName'].includes(sortField)
      ? nameLookup({ branchName: 'branches', outletName: 'outlets', cashierName: 'users' }[sortField], { branchName: 'branch', outletName: 'outlet', cashierName: 'cashier' }[sortField], sortField)
      : [];
    const dayFormat = range.to - range.from > 62 * 86400000 ? '%Y-%m' : '%Y-%m-%d';

    const [result] = await Sale.aggregate([
      ...salePipeline,
      ...(withFuel ? [{ $unionWith: { coll: FuelSale.collection.name, pipeline: fuelPipeline } }] : []),
      { $set: {
        line: { $cond: [{ $gt: [{ $size: '$lines' }, 1] }, 'mixed', { $ifNull: [{ $first: '$lines' }, 'other'] }] },
        method: { $let: { vars: { m: { $setUnion: ['$payments.method'] } }, in: { $cond: [{ $gt: [{ $size: '$$m' }, 1] }, 'split', { $ifNull: [{ $first: '$$m' }, 'other'] }] } } },
      } },
      after,
      { $facet: {
        rows: [...nameSort, sortStage, { $skip: (page - 1) * limit }, { $limit: limit }],
        count: [{ $count: 'n' }],
        summary: [{ $group: { _id: null, total: { $sum: '$total' }, subtotal: { $sum: '$subtotal' }, tax: { $sum: '$tax' }, discount: { $sum: '$discount' }, count: { $sum: 1 }, refunds: { $sum: { $cond: [{ $lt: ['$total', 0] }, 1, 0] } } } }],
        byBranch: [{ $group: { _id: '$branch', total: { $sum: '$total' }, count: { $sum: 1 } } }],
        byOutlet: [{ $group: { _id: '$outlet', total: { $sum: '$total' }, count: { $sum: 1 } } }],
        byCashier: [{ $group: { _id: '$cashier', total: { $sum: '$total' }, count: { $sum: 1 } } }],
        byLine: [{ $group: { _id: '$line', total: { $sum: '$total' }, count: { $sum: 1 } } }],
        byMethod: [{ $unwind: '$payments' }, { $group: { _id: '$payments.method', total: { $sum: '$payments.amount' }, count: { $sum: 1 } } }],
        byDay: [{ $group: { _id: { $dateToString: { date: '$at', format: dayFormat } }, total: { $sum: '$total' }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      } },
    ]).allowDiskUse(true);

    // Names for the page and for the breakdowns, in a few small lookups.
    const want = (key, extra = []) => [...new Set([...result.rows.map(r => r[key]), ...extra].filter(Boolean).map(String))];
    const [branches, outlets, people, customers] = await Promise.all([
      Branch.find({ _id: { $in: want('branch', result.byBranch.map(x => x._id)) } }).select('name').lean(),
      Outlet.find({ _id: { $in: want('outlet', result.byOutlet.map(x => x._id)) } }).select('name division branch').lean(),
      User.find({ _id: { $in: want('cashier', result.byCashier.map(x => x._id)) } }).select('name').lean(),
      Customer.find({ _id: { $in: want('customer') } }).select('name phone').lean(),
    ]);
    const nameMap = list => new Map(list.map(x => [String(x._id), x]));
    const B = nameMap(branches), O = nameMap(outlets), U = nameMap(people), C = nameMap(customers);
    const named = (list, map, fallback) => list.map(x => ({ id: x._id ? String(x._id) : null, name: map.get(String(x._id))?.name || fallback, total: round(x.total), count: x.count })).sort((a, b) => b.total - a.total);
    const s = result.summary[0] || { total: 0, subtotal: 0, tax: 0, discount: 0, count: 0, refunds: 0 };

    return {
      range: { from: range.from, to: range.to, label: range.label },
      page, limit, total: result.count[0]?.n || 0,
      summary: { total: round(s.total), subtotal: round(s.subtotal), tax: round(s.tax), discount: round(s.discount), count: s.count, refunds: s.refunds, average: s.count ? round(s.total / s.count) : 0 },
      breakdown: {
        branch: named(result.byBranch, B, 'No branch'),
        outlet: named(result.byOutlet, O, 'No outlet'),
        cashier: named(result.byCashier, U, 'Unknown'),
        line: result.byLine.map(x => ({ id: x._id, name: x._id, total: round(x.total), count: x.count })).sort((a, b) => b.total - a.total),
        method: result.byMethod.map(x => ({ id: x._id, name: x._id, total: round(x.total), count: x.count })).sort((a, b) => b.total - a.total),
        day: result.byDay.map(x => ({ id: x._id, name: x._id, total: round(x.total), count: x.count })),
      },
      rows: result.rows.map(r => ({
        id: String(r._id), kind: r.kind, number: r.number, at: r.at, status: r.status,
        branch: r.branch ? { id: String(r.branch), name: B.get(String(r.branch))?.name || '' } : null,
        outlet: r.outlet ? { id: String(r.outlet), name: O.get(String(r.outlet))?.name || '', division: O.get(String(r.outlet))?.division } : null,
        cashier: r.cashier ? { id: String(r.cashier), name: U.get(String(r.cashier))?.name || '' } : null,
        customer: r.customer ? { id: String(r.customer), name: C.get(String(r.customer))?.name || '', phone: C.get(String(r.customer))?.phone } : null,
        line: r.line, method: r.method, qty: round(r.qty), subtotal: round(r.subtotal), tax: round(r.tax), discount: round(r.discount), total: round(r.total),
        items: (r.items || []).map(i => ({ name: i.name, qty: round(i.qty), price: round(i.price), category: i.category })),
        payments: (r.payments || []).map(p => ({ method: p.method, amount: round(p.amount), reference: p.reference })),
      })),
    };
  });
}
