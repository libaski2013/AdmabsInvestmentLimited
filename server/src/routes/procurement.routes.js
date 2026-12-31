import PurchaseOrder from '../models/PurchaseOrder.js';
import Supplier from '../models/Supplier.js';
import Outlet from '../models/Outlet.js';
import mongoose from 'mongoose';

async function nextPoNumber() {
  const count = await PurchaseOrder.countDocuments();
  return `PO-${String(440 + count).padStart(4, '0')}`;
}

export default async function procurementRoutes(fastify) {
  const companyWide = request => ['super_admin', 'ceo', 'gm'].includes(request.user.role);
  // A user may pick any branch/outlet only within their own assignment.
  const inScope = (request, branch, outlet) => companyWide(request)
    || ((!branch || request.user.branchIds?.includes(String(branch))) && (!outlet || !request.user.outletIds?.length || request.user.outletIds.includes(String(outlet))));

  fastify.get('/api/purchase-orders', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const { branch, outlet } = request.query || {};
    if (branch && !mongoose.isValidObjectId(branch)) return reply.code(400).send({ error: 'Invalid branch' });
    if (outlet && !mongoose.isValidObjectId(outlet)) return reply.code(400).send({ error: 'Invalid outlet' });
    if (!inScope(request, branch, outlet)) return reply.code(403).send({ error: 'That branch or outlet is outside your assignment' });
    const filter = { ...fastify.scopeFilter(request), ...(branch ? { branch } : {}), ...(outlet ? { outlet } : {}) };
    return PurchaseOrder.find(filter).populate('supplier', 'name type').populate('branch', 'name code').populate('outlet', 'name code division').sort({ createdAt: -1 });
  });

  fastify.post('/api/purchase-orders', { preHandler: [fastify.authenticate, fastify.requirePermission('procurement.manage', 'ceo', 'gm', 'procurement', 'branch', 'sub_manager')] }, async (request, reply) => {
    const { supplier, items } = request.body || {};
    if (!supplier || !Array.isArray(items) || items.length === 0) {
      return reply.code(400).send({ error: 'supplier and items are required' });
    }
    if (!mongoose.isValidObjectId(supplier) || !(await Supplier.exists({ _id: supplier }))) return reply.code(400).send({ error: 'Select a valid supplier' });
    const lines = [];
    for (const line of items) {
      const description = typeof line?.description === 'string' ? line.description.trim().slice(0, 300) : '';
      const qty = Number(line?.qty), unitCost = Number(line?.unitCost);
      if (!description || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitCost) || unitCost < 0) return reply.code(400).send({ error: 'Each order line needs a description, a quantity above zero and a unit cost' });
      lines.push({ description, qty, unitCost: Math.round(unitCost * 100) / 100 });
    }
    const amount = Math.round(lines.reduce((s, l) => s + l.qty * l.unitCost, 0) * 100) / 100;
    let branch = request.body?.branch || (request.body?.outlet ? undefined : request.user.branchIds?.[0]);
    let outlet = request.body?.outlet || (companyWide(request) ? undefined : request.user.outletIds?.[0]);
    if (outlet) {
      const found = mongoose.isValidObjectId(outlet) && await Outlet.findById(outlet).select('branch').lean();
      if (!found) return reply.code(400).send({ error: 'Select a valid outlet' });
      if (branch && String(found.branch) !== String(branch)) return reply.code(400).send({ error: 'That outlet does not belong to the selected branch' });
      branch = found.branch;
    }
    if (branch && !mongoose.isValidObjectId(branch)) return reply.code(400).send({ error: 'Select a valid branch' });
    if (!companyWide(request) && (!branch || !outlet)) return reply.code(400).send({ error: 'A branch and outlet assignment are required' });
    if (!inScope(request, branch, outlet)) return reply.code(403).send({ error: 'Purchase orders can only be raised for your assigned branch and outlet' });
    const po = await PurchaseOrder.create({
      poNumber: await nextPoNumber(),
      supplier,
      items: lines,
      amount,
      branch: branch || undefined,
      outlet: outlet || undefined,
    });
    return reply.code(201).send(po);
  });

  fastify.patch(
    '/api/purchase-orders/:id',
    { preHandler: [fastify.authenticate, fastify.requireRole('ceo', 'gm', 'finance')] },
    async (request, reply) => {
      const { status } = request.body || {};
      if (!['pending', 'approved', 'delivered'].includes(status)) return reply.code(400).send({ error: 'Status must be pending, approved or delivered' });
      // Orders move forward only (pending -> approved -> delivered), so a delivery
      // is added to the supplier balance exactly once.
      const from = { approved: 'pending', delivered: 'approved' }[status];
      if (!from) return reply.code(400).send({ error: 'A purchase order can only be approved or marked delivered' });
      const po = await PurchaseOrder.findOneAndUpdate(
        { _id: request.params.id, status: from, ...fastify.scopeFilter(request) },
        { status },
        { new: true }
      );
      if (!po) {
        const exists = await PurchaseOrder.findOne({ _id: request.params.id, ...fastify.scopeFilter(request) }).select('status').lean();
        return exists ? reply.code(409).send({ error: `This purchase order is already ${exists.status}` }) : reply.code(404).send({ error: 'Purchase order not found' });
      }
      if (status === 'delivered') {
        await Supplier.findByIdAndUpdate(po.supplier, { $inc: { balance: po.amount, ordersCount: 1 } });
      }
      return po;
    }
  );
}
