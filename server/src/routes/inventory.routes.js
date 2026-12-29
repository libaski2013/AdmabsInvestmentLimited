import Product from '../models/Product.js';
import StockMovement from '../models/StockMovement.js';
import Outlet from '../models/Outlet.js';
import PriceAdjustment from '../models/PriceAdjustment.js';
import mongoose from 'mongoose';

const SUPERMARKET_CATEGORIES = ['Grocery', 'Beverages', 'Snacks', 'Household', 'Bakery', 'Dairy'];
const TYRE_CATEGORIES = ['Tyre', 'Rim', 'Battery', 'Lubricant', 'Service'];
const PRICE_CATEGORIES = ['Tyre', 'Rim', 'Battery', 'Lubricant'];
const money = value => Math.round(Number(value || 0) * 100) / 100;
const normalizeSearch = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digitsOnly = value => String(value ?? '').replace(/\D/g, '');
const productMatchesSearch = (product, query) => {
  const values = [
    product.name, product.code, product.barcode, product.qrCode,
    product.attributes?.brand, product.attributes?.model, product.attributes?.tyreSize,
    product.attributes?.width, product.attributes?.profile, product.attributes?.rimSize,
    product.attributes?.loadIndex, product.attributes?.speedRating,
  ];
  const normalizedValues = values.map(normalizeSearch).filter(Boolean);
  const digitValues = values.map(digitsOnly).filter(Boolean);
  return String(query).trim().split(/\s+/).filter(Boolean).every(token => {
    const normalizedToken = normalizeSearch(token);
    const digitToken = digitsOnly(token);
    return normalizedValues.some(value => value.includes(normalizedToken))
      || (digitToken.length >= 3 && digitValues.some(value => value.includes(digitToken)));
  });
};
const adjustedPrice = (price, mode, value, rounding) => {
  const raw = mode === 'percentage' ? price * (1 + value / 100) : mode === 'fixed' ? price + value : value;
  const step = Number(rounding) || 0.01;
  return money(Math.round(raw / step) * step);
};
async function validateOutletCategory(body, reply) {
  if (!body.outlet) return reply.code(400).send({ error: 'Select the specific outlet that owns this stock' });
  const outlet = await Outlet.findById(body.outlet).lean();
  if (!outlet || String(outlet.branch) !== String(body.branch)) return reply.code(400).send({ error: 'Outlet does not belong to the selected branch' });
  if (outlet.division === 'supermarket' && !SUPERMARKET_CATEGORIES.includes(body.category)) return reply.code(400).send({ error: 'Tyres, rims and batteries cannot be stored in a supermarket outlet' });
  if (outlet.division === 'tyres' && !TYRE_CATEGORIES.includes(body.category)) return reply.code(400).send({ error: 'Supermarket products cannot be stored in a tyre, rim and battery outlet' });
  if (!['supermarket', 'tyres', 'warehouse'].includes(outlet.division)) return reply.code(400).send({ error: outlet.division === 'restaurant' ? 'Restaurant dishes are managed in Restaurant → Menu, not in inventory' : outlet.division === 'hotel' ? 'Guest house rooms are managed in Guest House → Rooms & Rates, not in inventory' : 'This outlet type does not hold retail product inventory' });
  return outlet;
}

export default async function inventoryRoutes(fastify) {
  fastify.get('/api/store/products', async (request) => {
    const { category, q } = request.query || {};
    const filter = { active: true, websiteVisible: { $ne: false }, category: { $in: ['Tyre', 'Rim', 'Battery'] } };
    if (category && !SUPERMARKET_CATEGORIES.includes(category)) filter.category = category;
    if (q) { const rx = new RegExp(String(q).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); filter.$or = [{ name: rx }, { code: rx }, { 'attributes.brand': rx }]; }
    return Product.find(filter).select('code name category price qty icon imageUrl description attributes branch outlet').populate('branch', 'name code').populate('outlet', 'name code').lean();
  });
  fastify.get('/api/products', { preHandler: [fastify.authenticate] }, async (request) => {
    const { category, low, q, branch, outlet, allOutlets } = request.query || {};
    const filter = { active: true };
    const maySearchAll = ['super_admin', 'ceo', 'gm'].includes(request.user.role) || request.user.permissions?.includes('inventory.search_all');
    Object.assign(filter, allOutlets === 'true' && maySearchAll ? {} : fastify.scopeFilter(request));
    if (category) filter.category = category;
    if (branch) filter.branch = branch;
    if (outlet) filter.outlet = outlet;
    let products = await Product.find(filter).populate('branch', 'name code').populate('outlet', 'name code division').sort({ name: 1 }).lean();
    if (q) products = products.filter(product => productMatchesSearch(product, q));
    if (low === 'true') products = products.filter((p) => p.qty <= p.reorderLevel);
    return products;
  });

  fastify.get('/api/products/scan/:code', { preHandler: [fastify.authenticate] }, async (request, reply) => {
    const code = decodeURIComponent(request.params.code).trim();
    const product = await Product.findOne({ active: true, ...fastify.scopeFilter(request), $or: [{ barcode: code }, { qrCode: code }, { code }] }).lean();
    if (!product) return reply.code(404).send({ error: 'No product matches this barcode or QR code in your assigned outlet' });
    return product;
  });

  fastify.get('/api/stock-transfers', { preHandler: [fastify.authenticate] }, async request => {
    const outgoing = await StockMovement.find({ ...fastify.scopeFilter(request), type: 'transfer_out' })
      .populate('product', 'code name category')
      .populate('branch', 'name code')
      .populate('outlet', 'name code')
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 }).limit(200).lean();
    const incomingNumbers = outgoing.map(row => String(row.number).replace(/-OUT$/, '-IN'));
    const incoming = await StockMovement.find({ number: { $in: incomingNumbers }, type: 'transfer_in' })
      .populate('product', 'code name category')
      .populate('branch', 'name code')
      .populate('outlet', 'name code')
      .lean();
    const incomingByNumber = new Map(incoming.map(row => [row.number, row]));
    return outgoing.map(row => {
      const destination = incomingByNumber.get(String(row.number).replace(/-OUT$/, '-IN'));
      return {
        number: String(row.number).replace(/-OUT$/, ''),
        createdAt: row.createdAt,
        quantity: row.quantity,
        reference: row.reference,
        notes: row.notes,
        product: row.product,
        sourceBranch: row.branch,
        sourceOutlet: row.outlet,
        destinationBranch: destination?.branch,
        destinationOutlet: destination?.outlet,
        createdBy: row.createdBy,
      };
    });
  });

  fastify.post('/api/stock-transfers', {
    preHandler: [fastify.authenticate, fastify.requirePermission('inventory.transfer', 'ceo', 'gm', 'branch', 'sub_manager', 'storekeeper')],
  }, async (request, reply) => {
    const { sourceProduct, destinationOutlet, reference, notes } = request.body || {};
    const quantity = Number(request.body?.quantity);
    if (!sourceProduct || !destinationOutlet) return reply.code(400).send({ error: 'Select a product and destination outlet' });
    if (!Number.isInteger(quantity) || quantity <= 0) return reply.code(400).send({ error: 'Transfer quantity must be a whole number greater than zero' });

    const source = await Product.findOne({ _id: sourceProduct, active: true, ...fastify.scopeFilter(request) }).lean();
    if (!source) return reply.code(404).send({ error: 'Source product was not found in your assigned inventory' });
    if (source.category === 'Service') return reply.code(400).send({ error: 'Services cannot be transferred as stock' });
    if (String(source.outlet) === String(destinationOutlet)) return reply.code(400).send({ error: 'Choose a different destination outlet' });

    const destination = await Outlet.findById(destinationOutlet).lean();
    if (!destination) return reply.code(404).send({ error: 'Destination outlet not found' });
    if (!['super_admin', 'ceo', 'gm'].includes(request.user.role)) {
      if (request.user.outletIds?.length && !request.user.outletIds.includes(String(destination._id))) return reply.code(403).send({ error: 'You can only transfer stock to an assigned outlet' });
      if (request.user.branchIds?.length && !request.user.branchIds.includes(String(destination.branch))) return reply.code(403).send({ error: 'You can only transfer stock within assigned branches' });
    }
    if (destination.division === 'supermarket' && !SUPERMARKET_CATEGORIES.includes(source.category)) return reply.code(400).send({ error: 'This product cannot be stored in a supermarket outlet' });
    if (destination.division === 'tyres' && !TYRE_CATEGORIES.includes(source.category)) return reply.code(400).send({ error: 'This product cannot be stored in an automotive outlet' });
    if (!['supermarket', 'tyres', 'warehouse'].includes(destination.division)) return reply.code(400).send({ error: 'The selected destination does not hold retail inventory' });

    const transferNumber = `TRF-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const session = await mongoose.startSession();
    let destinationProductId;
    try {
      await session.withTransaction(async () => {
        const updatedSource = await Product.findOneAndUpdate(
          { _id: source._id, active: true, qty: { $gte: quantity } },
          { $inc: { qty: -quantity } },
          { new: false, session }
        );
        if (!updatedSource) throw Object.assign(new Error('Insufficient stock at the source outlet'), { statusCode: 409 });

        let destinationProduct = await Product.findOneAndUpdate(
          { outlet: destination._id, code: source.code },
          { $inc: { qty: quantity }, $set: { active: true } },
          { new: false, session }
        );
        let destinationBefore = destinationProduct?.qty || 0;
        if (!destinationProduct) {
          const clone = { ...source };
          delete clone._id; delete clone.__v; delete clone.createdAt; delete clone.updatedAt; delete clone.legacySource;
          clone.branch = destination.branch; clone.outlet = destination._id; clone.qty = quantity;
          [destinationProduct] = await Product.create([clone], { session });
          destinationProductId = destinationProduct._id;
        } else {
          destinationProductId = destinationProduct._id;
        }

        await StockMovement.create([{
          number: `${transferNumber}-OUT`,
          product: source._id, branch: source.branch, outlet: source.outlet, type: 'transfer_out', quantity,
          quantityBefore: updatedSource.qty, quantityAfter: updatedSource.qty - quantity,
          reference: String(reference || '').trim() || transferNumber,
          notes: String(notes || '').trim(),
          createdBy: request.user.id,
        }, {
          number: `${transferNumber}-IN`,
          product: destinationProductId, branch: destination.branch, outlet: destination._id, type: 'transfer_in', quantity,
          quantityBefore: destinationBefore, quantityAfter: destinationBefore + quantity,
          reference: String(reference || '').trim() || transferNumber,
          notes: String(notes || '').trim(),
          createdBy: request.user.id,
        }], { session });
      });
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.code(500).send({ error: 'Stock transfer could not be completed. No stock was moved.' });
    } finally {
      await session.endSession();
    }

    const [sourceProductResult, destinationProductResult] = await Promise.all([
      Product.findById(source._id).populate('branch', 'name code').populate('outlet', 'name code'),
      Product.findById(destinationProductId).populate('branch', 'name code').populate('outlet', 'name code'),
    ]);
    return reply.code(201).send({ number: transferNumber, sourceProduct: sourceProductResult, destinationProduct: destinationProductResult });
  });

  fastify.get('/api/stock-movements', { preHandler: [fastify.authenticate] }, async request =>
    StockMovement.find(fastify.scopeFilter(request)).populate('product', 'code name barcode qrCode').populate('createdBy', 'name').sort({ createdAt: -1 }).limit(200));

  fastify.get('/api/price-adjustments', { preHandler: [fastify.authenticate, fastify.requirePermission('inventory.price.adjust', 'ceo', 'gm')] }, async request =>
    PriceAdjustment.find(fastify.scopeFilter(request)).populate('branch', 'name code').populate('outlet', 'name code').populate('createdBy', 'name').sort({ createdAt: -1 }).limit(100).lean());

  fastify.post('/api/products/price-adjust/preview', { preHandler: [fastify.authenticate, fastify.requirePermission('inventory.price.adjust', 'ceo', 'gm')] }, async (request, reply) => {
    const { categories = [], branch, outlet, mode, value, rounding = 0.01 } = request.body || {};
    const selected = categories.filter(x => PRICE_CATEGORIES.includes(x));
    if (!selected.length) return reply.code(400).send({ error: 'Select at least one automotive category' });
    if (!['percentage', 'fixed', 'set'].includes(mode)) return reply.code(400).send({ error: 'Select percentage, fixed amount or set price' });
    if (!Number.isFinite(Number(value)) || (mode === 'percentage' && Number(value) <= -100) || (mode === 'set' && Number(value) < 0)) return reply.code(400).send({ error: 'Enter a valid adjustment value' });
    const filter = { active: true, category: { $in: selected }, ...fastify.scopeFilter(request) };
    if (branch) filter.branch = branch; if (outlet) filter.outlet = outlet;
    const products = await Product.find(filter).populate('branch', 'name code').populate('outlet', 'name code').sort({ name: 1 }).lean();
    if (products.length > 2000) return reply.code(409).send({ error: 'Adjustment affects more than 2,000 products. Select a branch or outlet first.' });
    const changes = products.map(p => ({ product: p._id, code: p.code, name: p.name, category: p.category, branch: p.branch, outlet: p.outlet, oldPrice: money(p.price), newPrice: adjustedPrice(Number(p.price), mode, Number(value), Number(rounding)) })).filter(x => x.newPrice >= 0 && x.newPrice !== x.oldPrice);
    return { affectedCount: changes.length, oldValue: money(changes.reduce((s,x)=>s+x.oldPrice,0)), newValue: money(changes.reduce((s,x)=>s+x.newPrice,0)), sample: changes.slice(0,20) };
  });

  fastify.post('/api/products/price-adjust', { preHandler: [fastify.authenticate, fastify.requirePermission('inventory.price.adjust', 'ceo', 'gm')] }, async (request, reply) => {
    const { categories = [], branch, outlet, mode, value, rounding = 0.01, reason } = request.body || {};
    if (!String(reason || '').trim()) return reply.code(400).send({ error: 'A reason is required for the price audit trail' });
    const selected = categories.filter(x => PRICE_CATEGORIES.includes(x));
    if (!selected.length || !['percentage', 'fixed', 'set'].includes(mode) || !Number.isFinite(Number(value))) return reply.code(400).send({ error: 'Complete the category and adjustment fields' });
    if ((mode === 'percentage' && Number(value) <= -100) || (mode === 'set' && Number(value) < 0)) return reply.code(400).send({ error: 'Adjustment would create an invalid price' });
    const filter = { active: true, category: { $in: selected }, ...fastify.scopeFilter(request) };
    if (branch) filter.branch = branch; if (outlet) filter.outlet = outlet;
    const products = await Product.find(filter).lean();
    if (!products.length) return reply.code(404).send({ error: 'No matching automotive products found' });
    if (products.length > 2000) return reply.code(409).send({ error: 'Adjustment affects more than 2,000 products. Select a branch or outlet first.' });
    const changes = products.map(p => ({ product: p._id, code: p.code, name: p.name, category: p.category, oldPrice: money(p.price), newPrice: adjustedPrice(Number(p.price), mode, Number(value), Number(rounding)) })).filter(x => x.newPrice >= 0 && x.newPrice !== x.oldPrice);
    if (!changes.length) return reply.code(409).send({ error: 'The selected adjustment does not change any prices' });
    await Product.bulkWrite(changes.map(x => ({ updateOne: { filter: { _id: x.product, price: x.oldPrice }, update: { $set: { price: x.newPrice } } } })));
    const adjustment = await PriceAdjustment.create({ number: `PA-${Date.now()}-${Math.floor(Math.random()*1000)}`, categories: selected, branch: branch || undefined, outlet: outlet || undefined, mode, value: Number(value), rounding: Number(rounding), reason: String(reason).trim(), affectedCount: changes.length, changes, createdBy: request.user.id });
    return reply.code(201).send(adjustment);
  });

  fastify.post('/api/products/:id/stock', {
    preHandler: [fastify.authenticate, fastify.requirePermission('inventory.update', 'ceo', 'gm', 'branch', 'sub_manager', 'storekeeper')],
  }, async (request, reply) => {
    const quantity = Number(request.body?.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) return reply.code(400).send({ error: 'Received quantity must be greater than zero' });
    const product = await Product.findOne({ _id: request.params.id, active: true, ...fastify.scopeFilter(request) });
    if (!product) return reply.code(404).send({ error: 'Product not found in your assigned outlet' });
    const quantityBefore = product.qty;
    product.qty += quantity;
    await product.save();
    const movement = await StockMovement.create({
      number: `GRN-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      product: product._id, branch: product.branch, outlet: product.outlet, type: 'receipt', quantity,
      quantityBefore, quantityAfter: product.qty, reference: request.body?.reference, notes: request.body?.notes,
      createdBy: request.user.id,
    });
    return reply.code(201).send({ product, movement });
  });

  fastify.post(
    '/api/products',
    { preHandler: [fastify.authenticate, fastify.requirePermission('inventory.create', 'ceo', 'gm', 'branch', 'sub_manager', 'storekeeper')] },
    async (request, reply) => {
      const body = { ...request.body };
      if (!['ceo', 'gm'].includes(request.user.role)) {
        if (request.user.outletIds?.length && !request.user.outletIds.includes(String(body.outlet))) return reply.code(403).send({ error: 'Product must belong to an assigned outlet' });
        if (request.user.branchIds?.length && !request.user.branchIds.includes(String(body.branch))) return reply.code(403).send({ error: 'Product must belong to an assigned branch' });
      }
      const validOutlet = await validateOutletCategory(body, reply); if (!validOutlet || reply.sent) return;
      const product = await Product.create(body);
      return reply.code(201).send(product);
    }
  );

  fastify.patch(
    '/api/products/:id',
    { preHandler: [fastify.authenticate, fastify.requirePermission('inventory.update', 'ceo', 'gm', 'branch', 'sub_manager', 'storekeeper')] },
    async (request, reply) => {
      if (!['super_admin', 'ceo', 'gm'].includes(request.user.role)) {
        if (request.body?.outlet && !request.user.outletIds?.includes(String(request.body.outlet))) return reply.code(403).send({ error: 'Product must remain within an assigned outlet' });
        if (request.body?.branch && !request.user.branchIds?.includes(String(request.body.branch))) return reply.code(403).send({ error: 'Product must remain within an assigned branch' });
      }
      const current = await Product.findOne({ _id: request.params.id, ...fastify.scopeFilter(request) }).lean();
      if (!current) return reply.code(404).send({ error: 'Product not found' });
      const candidate = { ...current, ...request.body };
      const validOutlet = await validateOutletCategory(candidate, reply); if (!validOutlet || reply.sent) return;
      const nextQty = request.body && 'qty' in request.body ? Number(request.body.qty) : current.qty;
      if (!Number.isFinite(nextQty) || nextQty < 0) return reply.code(400).send({ error: 'Quantity must be zero or more' });
      const product = await Product.findByIdAndUpdate(request.params.id, request.body, { new: true, runValidators: true });
      if (!product) return reply.code(404).send({ error: 'Product not found' });
      // A quantity typed on the product form is a stock adjustment: keep an audit record of it.
      if (nextQty !== Number(current.qty || 0)) {
        await StockMovement.create({ number: `ADJ-${Date.now()}-${Math.floor(Math.random() * 1000)}`, product: product._id, branch: product.branch, outlet: product.outlet, type: 'adjustment',
          quantity: nextQty - Number(current.qty || 0), quantityBefore: Number(current.qty || 0), quantityAfter: nextQty, notes: 'Quantity edited on the product form', createdBy: request.user.id });
      }
      return product;
    }
  );

  fastify.post('/api/products/bulk-archive', { preHandler: [fastify.authenticate, fastify.requireRole('ceo', 'gm')] }, async (request, reply) => {
    const ids = [...new Set((request.body?.ids || []).map(String).filter(Boolean))];
    if (!ids.length) return reply.code(400).send({ error: 'Select at least one inventory item' });
    if (ids.length > 500) return reply.code(400).send({ error: 'A maximum of 500 inventory items can be deleted at once' });
    const result = await Product.updateMany(
      { _id: { $in: ids }, active: true, ...fastify.scopeFilter(request) },
      { $set: { active: false, websiteVisible: false } },
    );
    return { selected: ids.length, archived: result.modifiedCount };
  });

  fastify.delete('/api/products/:id', { preHandler: [fastify.authenticate, fastify.requireRole('ceo', 'gm')] }, async (request, reply) => {
    const product = await Product.findByIdAndUpdate(request.params.id, { active: false, websiteVisible: false }, { new: true });
    if (!product) return reply.code(404).send({ error: 'Product not found' });
    return reply.code(204).send();
  });
}
