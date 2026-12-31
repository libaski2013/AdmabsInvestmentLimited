import { acquireLegacyFuelLease, releaseLegacyFuelLeases } from '../fuel/legacy-lock.js';
import { Station as FuelStationV2 } from '../fuel/models.js';
import Sale from '../models/Sale.js';
import Product from '../models/Product.js';
import JournalEntry from '../models/JournalEntry.js';
import Outlet from '../models/Outlet.js';
import Customer from '../models/Customer.js';
import CustomerPayment from '../models/CustomerPayment.js';

async function nextInvoiceNumber() {
  return `INV-${Date.now()}-${Math.floor(Math.random() * 100).toString().padStart(2, '0')}`;
}

export default async function posRoutes(fastify) {
  fastify.addHook('onSend',async(request,reply,payload)=>{await releaseLegacyFuelLeases(request);return payload;});
  fastify.get('/api/verify/receipt/:reference', async (request, reply) => {
    const reference=String(request.params.reference||'').trim();
    const sale=await Sale.findOne({invoiceNumber:reference}).select('invoiceNumber total status createdAt postedAt paymentMethod branch outlet').populate('branch','name code city').populate('outlet','name code division').lean();
    if(sale)return {verified:true,type:'sale',reference:sale.invoiceNumber,amount:sale.total,status:sale.status,date:sale.postedAt||sale.createdAt,branch:sale.branch,outlet:sale.outlet,paymentMethod:sale.paymentMethod};
    const payment=await CustomerPayment.findOne({receiptNumber:reference}).select('receiptNumber amount status receivedAt method branch outlet').populate('branch','name code city').populate('outlet','name code division').lean();
    if(payment)return {verified:true,type:'customer_payment',reference:payment.receiptNumber,amount:payment.amount,status:payment.status,date:payment.receivedAt,branch:payment.branch,outlet:payment.outlet,paymentMethod:payment.method};
    return reply.code(404).send({verified:false,error:'ADMABS receipt not found'});
  });

  fastify.get('/api/sales', { preHandler: [fastify.authenticate] }, async (request) => {
    const { limit } = request.query || {};
    return Sale.find(fastify.scopeFilter(request))
      .sort({ createdAt: -1 })
      .limit(limit ? Number(limit) : 50);
  });

  fastify.post('/api/sales', { preHandler: [fastify.authenticate, fastify.requirePermission('pos.sale.create', 'ceo', 'gm', 'branch', 'sub_manager', 'staff', 'cashier', 'fuel')] }, async (request, reply) => {
    const { items, paymentMethod, payments, customer, branch, outlet, discount = 0, taxRate = 0.15, channel = 'pos', workShift } = request.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return reply.code(400).send({ error: 'items are required' });
    }
    if (items.length > 500) return reply.code(400).send({ error: 'A sale can contain at most 500 lines' });
    for (const item of items) {
      if (!item || typeof item !== 'object') return reply.code(400).send({ error: 'Each sale line must be an item' });
      item.qty = Number(item.qty); item.price = Number(item.price);
      if (!Number.isFinite(item.qty) || item.qty <= 0) return reply.code(400).send({ error: `Enter a quantity greater than zero for ${item.name || 'each item'}` });
      if (!Number.isFinite(item.price) || item.price < 0) return reply.code(400).send({ error: `Enter a valid price for ${item.name || 'each item'}` });
    }
    const companyWide = ['super_admin', 'ceo', 'gm'].includes(request.user.role);
    if (!companyWide) {
      if (outlet && request.user.outletIds?.length && !request.user.outletIds.includes(String(outlet))) return reply.code(403).send({ error: 'Sales can only be recorded for your assigned outlet' });
      if (branch && request.user.branchIds?.length && !request.user.branchIds.includes(String(branch))) return reply.code(403).send({ error: 'Sales can only be recorded for your assigned branch' });
    }
    // VAT is fixed by the company; only owners may record a different (e.g. exempt) rate.
    const appliedTaxRate = companyWide && Number.isFinite(Number(taxRate)) ? Math.min(0.3, Math.max(0, Number(taxRate))) : 0.15;
    if (!Number.isFinite(Number(discount || 0)) || Number(discount || 0) < 0) return reply.code(400).send({ error: 'Discount must be zero or more' });
    if (payments !== undefined && (!Array.isArray(payments) || payments.some(p => !p || !Number.isFinite(Number(p.amount)) || Number(p.amount) < 0))) return reply.code(400).send({ error: 'Each payment amount must be zero or more' });

    const productIds = items.filter((i) => i.product).map((i) => i.product);
    const products = await Product.find({ _id: { $in: productIds }, ...fastify.scopeFilter(request) }).lean();
    if (products.length !== productIds.length) return reply.code(403).send({ error: 'One or more products are outside your assigned outlet' });
    const productById = new Map(products.map(p => [String(p._id), p]));
    for (const item of items) {
      const product = productById.get(String(item.product));
      if (!product || item.qty <= 0 || product.qty < item.qty) return reply.code(409).send({ error: `Insufficient stock for ${item.name || 'product'}` });
      if (Number(item.price) !== Number(product.price)) return reply.code(400).send({ error: `Price changed for ${product.name}; refresh the product list` });
    }
    // A cut-over fuel outlet has one dispensing/stock/revenue source of truth.
    // Other retail categories continue through their existing POS workflow.
    const fuelProducts=products.filter(p=>p.category==='Fuel');
    for(const product of fuelProducts){
      const station=await FuelStationV2.exists(product.outlet?{outlet:product.outlet}:product.branch?{branch:product.branch}:{outlet:outlet||null});
      if(station)return reply.code(409).send({error:'Record this dispensing in Fuel Operations. Generic POS fuel sales are locked after station cutover.'});
      let fuelOutlet=product.outlet||outlet;
      if(!fuelOutlet&&product.branch){const matches=await Outlet.find({branch:product.branch,division:'fuel'}).select('_id').lean();if(matches.length===1)fuelOutlet=matches[0]._id;else if(matches.length>1)return reply.code(409).send({error:'Map this fuel product to its station outlet before selling.'});}
      await acquireLegacyFuelLease(request,fuelOutlet);
    }
    const costById = new Map(products.map((p) => [String(p._id), p.cost || 0]));
    const itemsWithCost = items.map((i) => ({
      ...i,
      cost: i.product ? costById.get(String(i.product)) || 0 : 0,
    }));

    const subtotalBeforeDiscount = items.reduce((s, i) => s + i.price * i.qty, 0);
    if (Number(discount || 0) > subtotalBeforeDiscount) return reply.code(400).send({ error: 'Discount cannot be more than the sale value' });
    const subtotal = Math.max(0, subtotalBeforeDiscount - Number(discount || 0));
    const tax = +(subtotal * appliedTaxRate).toFixed(2);
    const total = +(subtotal + tax).toFixed(2);
    const normalizedPayments = payments?.length ? payments : [{ method: paymentMethod || 'Cash', amount: total }];
    const paid = normalizedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    if (Math.abs(paid - total) > 0.01) return reply.code(400).send({ error: 'Payment total must equal the sale total' });
    if (normalizedPayments.some(p => p.method === 'Customer Credit') && !customer) return reply.code(400).send({ error: 'Select a customer before using Customer Credit' });
    const resolvedBranch = branch || products[0]?.branch;
    const resolvedOutlet = outlet || products[0]?.outlet;
    if (customer) {
      const allowedCustomer = await Customer.findOne({ _id: customer, active: { $ne: false }, ...fastify.scopeFilter(request) }).select('_id').lean();
      if (!allowedCustomer) return reply.code(404).send({ error: 'Customer not found in your assigned location' });
    }
    const shift = ['day', 'night'].includes(workShift) ? workShift : (new Date().getHours() >= 18 || new Date().getHours() < 6 ? 'night' : 'day');
    const outletRecord = resolvedOutlet ? await Outlet.findById(resolvedOutlet).select('runs24Hours').lean() : null;
    if (shift === 'night' && !outletRecord?.runs24Hours) return reply.code(409).send({ error: 'Night-shift sales are disabled for this outlet. Enable 24-hour operation in Company & Branches.' });

    const sale = await Sale.create({
      invoiceNumber: await nextInvoiceNumber(),
      cashier: request.user.id,
      customer: customer || undefined,
      branch: resolvedBranch,
      outlet: resolvedOutlet,
      items: itemsWithCost,
      subtotal,
      tax,
      total,
      paymentMethod: paymentMethod || 'Cash',
      payments: normalizedPayments,
      discount: Number(discount || 0),
      taxRate: appliedTaxRate,
      channel,
      workShift: shift,
    });

    // Decrement stock for items that reference a real product.
    const stockUpdates = await Promise.all(
      items
        .filter((i) => i.product)
        .map((i) => Product.findOneAndUpdate({ _id: i.product, qty: { $gte: i.qty } }, { $inc: { qty: -i.qty } }))
    );
    if (stockUpdates.some(result => !result)) {
      await Promise.all(stockUpdates.map((result, index) => result ? Product.findByIdAndUpdate(result._id, { $inc: { qty: items[index].qty } }) : null));
      sale.status = 'voided';
      sale.notes = 'Automatically voided: stock changed during checkout';
      await sale.save();
      return reply.code(409).send({ error: 'Stock changed during checkout. The sale was voided; please refresh and try again.' });
    }

    const creditAmount = normalizedPayments.filter(p => p.method === 'Customer Credit').reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const settledAmount = total - creditAmount;
    const cogs = itemsWithCost.reduce((sum, i) => sum + i.cost * i.qty, 0);
    await JournalEntry.create({
      number: `JE-${sale.invoiceNumber}`, date: sale.postedAt, description: `Sale ${sale.invoiceNumber}`,
      source: 'sale', sourceId: sale._id, branch: resolvedBranch, outlet: resolvedOutlet, createdBy: request.user.id,
      lines: [
        ...(settledAmount > 0 ? [{ accountCode: '1000', accountName: 'Cash and Payment Clearing', debit: settledAmount }] : []),
        ...(creditAmount > 0 ? [{ accountCode: '1100', accountName: 'Accounts Receivable', debit: creditAmount }] : []),
        { accountCode: '4000', accountName: 'Sales Revenue', credit: subtotal },
        ...(tax > 0 ? [{ accountCode: '2100', accountName: 'VAT Payable', credit: tax }] : []),
        ...(cogs > 0 ? [{ accountCode: '5000', accountName: 'Cost of Goods Sold', debit: cogs }, { accountCode: '1200', accountName: 'Inventory', credit: cogs }] : []),
      ],
    });

    if (customer) {
      await Customer.findByIdAndUpdate(customer, {
        $inc: { balance: creditAmount, visits: 1, loyaltyPoints: Math.floor(total) },
        $set: { lastVisit: sale.postedAt },
      });
    }

    return reply.code(201).send(sale);
  });
}
