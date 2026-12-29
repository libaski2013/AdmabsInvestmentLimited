// Guest house / hotel management: room types and rates, rooms, housekeeping,
// reservations, check-in, guest folio (extra charges and deposits) and
// check-out. Check-out posts one ordinary Sale (category "Hotel") with its
// journal entry, so room takings flow into the dashboard, reports and Cash Flow.
// Deposits taken before check-out are held as a liability (2200 Customer
// Deposits) and are cleared into the sale at check-out.
import mongoose from 'mongoose';
import Outlet from '../models/Outlet.js';
import Sale from '../models/Sale.js';
import JournalEntry from '../models/JournalEntry.js';
import Customer from '../models/Customer.js';
import { RoomType, Room, Booking } from '../hotel/models.js';

const MANAGERS = ['ceo', 'gm', 'branch', 'sub_manager'];
const DESK = [...MANAGERS, 'staff', 'cashier'];
const TAX_RATE = 0.15; // same VAT treatment as the shop POS and restaurant
const DAY = 864e5;
const ACTIVE = ['reserved', 'checked_in', 'checking_out'];
const KINDS = ['restaurant', 'bar', 'laundry', 'minibar', 'transport', 'damage', 'other'];
const SOURCES = ['walk_in', 'phone', 'online', 'agent', 'corporate'];
const HOUSEKEEPING = ['clean', 'dirty', 'cleaning', 'inspect', 'out_of_order'];
const READY = ['clean', 'inspect'];
const round = n => Math.round(Number(n || 0) * 100) / 100;
const bad = (reply, code, error) => reply.code(code).send({ error });
const isId = id => mongoose.isValidObjectId(id);
const stamp = prefix => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
const pick = (body, keys) => Object.fromEntries(keys.filter(k => body?.[k] !== undefined).map(k => [k, body[k]]));
const today = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())); }; // Ghana = UTC
const toDay = value => {
  if (!value) return null;
  const d = new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? null : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
const nightsBetween = (a, b) => Math.round((toDay(b) - toDay(a)) / DAY);
const ymd = d => toDay(d).toISOString().slice(0, 10);
const GUEST_FIELDS = ['guestName', 'guestPhone', 'guestEmail', 'idType', 'idNumber', 'nationality', 'adults', 'children', 'source', 'notes'];

// Nights charged: planned nights before arrival; once in house, the nights
// actually stayed up to today (at least one).
export function nightsFor(booking, on = today()) {
  if (['checked_in', 'checking_out'].includes(booking.status)) return Math.max(1, nightsBetween(booking.checkIn, on));
  if (booking.status === 'checked_out' && booking.nights) return booking.nights;
  return Math.max(1, nightsBetween(booking.checkIn, booking.checkOut));
}

export function folioOf(booking, discount = 0, on = today()) {
  const nights = nightsFor(booking, on);
  const room = round(nights * booking.rate);
  const charges = (booking.charges || []).filter(c => !c.voided);
  const extras = round(charges.reduce((s, c) => s + c.amount * c.qty, 0));
  const gross = round(room + extras);
  const subtotal = round(Math.max(0, gross - Number(discount || 0)));
  const tax = round(subtotal * TAX_RATE);
  const total = round(subtotal + tax);
  const paid = round((booking.payments || []).filter(p => !p.refunded).reduce((s, p) => s + p.amount, 0));
  return { nights, plannedNights: Math.max(1, nightsBetween(booking.checkIn, booking.checkOut)), room, extras, gross, discount: Number(discount || 0), subtotal, tax, total, paid, balance: round(total - paid) };
}

export default async function hotelRoutes(fastify) {
  const manage = { preHandler: [fastify.authenticate, fastify.requirePermission('hotel.manage', ...MANAGERS)] };
  const desk = { preHandler: [fastify.authenticate, fastify.requirePermission('hotel.frontdesk', ...DESK)] };
  const housekeeping = { preHandler: [fastify.authenticate, fastify.requirePermission('hotel.housekeeping', ...DESK)] };
  const anyStaff = { preHandler: [fastify.authenticate] };
  const isManager = request => request.user.role === 'super_admin' || MANAGERS.includes(request.user.role) || request.user.permissions?.includes('hotel.manage');

  const outletFor = (request, id) => isId(id)
    ? Outlet.findOne({ _id: id, division: 'hotel', active: true, ...fastify.scopeFilter(request, 'branch', '_id') }).lean()
    : null;
  const withOutlet = async (request, reply, id) => {
    const outlet = await outletFor(request, id);
    if (!outlet) { bad(reply, 404, 'Guest house outlet not found in your assignment'); return null; }
    return outlet;
  };
  const scoped = request => fastify.scopeFilter(request);
  const loadBooking = (request, id, extra = {}) => isId(id) ? Booking.findOne({ _id: id, ...scoped(request), ...extra }) : null;
  const conflicts = (room, from, to, exclude) => Booking.find({
    room, status: { $in: ACTIVE }, checkIn: { $lt: to }, checkOut: { $gt: from }, ...(exclude ? { _id: { $ne: exclude } } : {}),
  }).select('number guestName checkIn checkOut status').lean();
  const clash = list => `Room is already booked for ${list[0].guestName} (${ymd(list[0].checkIn)} to ${ymd(list[0].checkOut)})`;

  // Posts the hotel sale and its journal. `deposits` are folio payments already
  // held in Customer Deposits; `payments` are taken now.
  async function postSale(request, booking, { items, subtotal, tax, total, deposits = [], payments = [], customer, discount = 0, note }) {
    const all = [...deposits.map(p => ({ method: p.method, amount: round(p.amount), reference: p.reference })), ...payments];
    const outlet = await Outlet.findById(booking.outlet).select('runs24Hours').lean();
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
    const sale = await Sale.create({
      invoiceNumber: stamp('HTL'), cashier: request.user.id, customer: customer || undefined, branch: booking.branch, outlet: booking.outlet,
      items, subtotal, tax, total, discount: Number(discount || 0), taxRate: TAX_RATE, channel: 'pos',
      paymentMethod: all.length > 1 ? 'Split' : all[0]?.method || 'Cash', payments: all,
      workShift: outlet?.runs24Hours && (hour >= 18 || hour < 6) ? 'night' : 'day',
      notes: note,
    });
    const depositTotal = round(deposits.reduce((s, p) => s + p.amount, 0));
    const credit = round(payments.filter(p => p.method === 'Customer Credit').reduce((s, p) => s + p.amount, 0));
    const settled = round(payments.reduce((s, p) => s + p.amount, 0) - credit);
    if (total > 0) await JournalEntry.create({
      number: `JE-${sale.invoiceNumber}`, date: sale.postedAt, description: `Guest house sale ${sale.invoiceNumber}`,
      source: 'sale', sourceId: sale._id, branch: booking.branch, outlet: booking.outlet, createdBy: request.user.id,
      lines: [
        ...(depositTotal > 0 ? [{ accountCode: '2200', accountName: 'Customer Deposits', debit: depositTotal }] : []),
        ...(settled > 0 ? [{ accountCode: '1000', accountName: 'Cash and Payment Clearing', debit: settled }] : []),
        ...(credit > 0 ? [{ accountCode: '1100', accountName: 'Accounts Receivable', debit: credit }] : []),
        { accountCode: '4000', accountName: 'Sales Revenue', credit: subtotal },
        ...(tax > 0 ? [{ accountCode: '2100', accountName: 'VAT Payable', credit: tax }] : []),
      ],
    });
    if (customer) await Customer.findByIdAndUpdate(customer, { $inc: { balance: credit, visits: 1, loyaltyPoints: Math.floor(total) }, $set: { lastVisit: sale.postedAt } });
    return sale;
  }

  // Normalises and checks payments against an amount due.
  async function checkPayments(request, reply, body, due) {
    const { payments, paymentMethod = 'Cash', customer } = body || {};
    const list = payments?.length ? payments.map(p => ({ method: String(p.method || 'Cash'), amount: round(p.amount), reference: p.reference })) : due > 0 ? [{ method: paymentMethod, amount: due }] : [];
    if (list.some(p => !(p.amount > 0))) { bad(reply, 400, 'Each payment must be more than zero'); return null; }
    const paid = round(list.reduce((s, p) => s + p.amount, 0));
    if (Math.abs(paid - due) > 0.01) { bad(reply, 400, `Payments (${paid.toFixed(2)}) must equal the balance due (${due.toFixed(2)})`); return null; }
    if (list.some(p => p.method === 'Customer Credit') && !customer) { bad(reply, 400, 'Select a customer before using Customer Credit'); return null; }
    if (customer && !(isId(customer) && await Customer.exists({ _id: customer, active: { $ne: false }, ...scoped(request) }))) { bad(reply, 404, 'Customer not found in your assigned location'); return null; }
    return list;
  }

  fastify.get('/api/hotel/outlets', anyStaff, async request =>
    Outlet.find({ division: 'hotel', active: true, ...fastify.scopeFilter(request, 'branch', '_id') }).populate('branch', 'name code').sort({ name: 1 }).lean());

  // ─── Room types & rates ───
  const TYPE_FIELDS = ['name', 'rate', 'capacity', 'amenities', 'description', 'color'];
  fastify.get('/api/hotel/room-types', anyStaff, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    return RoomType.find({ outlet: outlet._id, active: true }).sort({ rate: 1, name: 1 }).lean();
  });
  fastify.post('/api/hotel/room-types', manage, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.body?.outlet); if (!outlet) return;
    if (!String(request.body?.name || '').trim()) return bad(reply, 400, 'Enter the room type name');
    if (!(Number(request.body?.rate) >= 0)) return bad(reply, 400, 'Enter a valid nightly rate');
    if (await RoomType.exists({ outlet: outlet._id, active: true, name: String(request.body.name).trim() })) return bad(reply, 409, 'That room type already exists');
    return reply.code(201).send(await RoomType.create({ ...pick(request.body, TYPE_FIELDS), outlet: outlet._id, branch: outlet.branch }));
  });
  fastify.patch('/api/hotel/room-types/:id', manage, async (request, reply) => {
    const type = isId(request.params.id) && await RoomType.findOne({ _id: request.params.id, active: true, ...scoped(request) });
    if (!type) return bad(reply, 404, 'Room type not found');
    Object.assign(type, pick(request.body, TYPE_FIELDS));
    try { await type.save(); } catch (e) { return bad(reply, 400, e.message); }
    return type;
  });
  fastify.delete('/api/hotel/room-types/:id', manage, async (request, reply) => {
    if (!isId(request.params.id)) return bad(reply, 404, 'Room type not found');
    if (await Room.exists({ roomType: request.params.id, active: true })) return bad(reply, 409, 'Move or remove the rooms of this type first');
    const type = await RoomType.findOneAndUpdate({ _id: request.params.id, ...scoped(request) }, { active: false });
    if (!type) return bad(reply, 404, 'Room type not found');
    return reply.code(204).send();
  });

  // ─── Rooms ───
  // Each room comes with its live state: who is in it and who is arriving.
  fastify.get('/api/hotel/rooms', anyStaff, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const day = today();
    const [rooms, bookings] = await Promise.all([
      Room.find({ outlet: outlet._id, active: true }).populate('roomType', 'name rate capacity color').populate('housekeepingBy', 'name').lean(),
      Booking.find({ outlet: outlet._id, status: { $in: ACTIVE }, checkIn: { $lte: new Date(day.getTime() + DAY) } }).select('room number guestName guestPhone adults children checkIn checkOut status rate').sort({ checkIn: 1 }).lean(),
    ]);
    rooms.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
    return rooms.map(room => {
      const mine = bookings.filter(b => String(b.room) === String(room._id));
      const current = mine.find(b => b.status !== 'reserved') || null;
      const arriving = mine.find(b => b.status === 'reserved' && toDay(b.checkIn) <= day) || null;
      const state = current ? (toDay(current.checkOut) <= day ? 'departing' : 'occupied') : arriving ? 'arriving' : room.housekeeping === 'out_of_order' ? 'out_of_order' : 'vacant';
      return { ...room, state, current, arriving };
    });
  });
  const ROOM_FIELDS = ['number', 'roomType', 'floor', 'notes'];
  fastify.post('/api/hotel/rooms', manage, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.body?.outlet); if (!outlet) return;
    const number = String(request.body?.number || '').trim();
    if (!number) return bad(reply, 400, 'Enter the room number');
    if (!(isId(request.body?.roomType) && await RoomType.exists({ _id: request.body.roomType, outlet: outlet._id, active: true }))) return bad(reply, 400, 'Choose a room type');
    if (await Room.exists({ outlet: outlet._id, active: true, number })) return bad(reply, 409, `Room ${number} already exists`);
    return reply.code(201).send(await Room.create({ ...pick(request.body, ROOM_FIELDS), number, outlet: outlet._id, branch: outlet.branch }));
  });
  fastify.patch('/api/hotel/rooms/:id', manage, async (request, reply) => {
    const room = isId(request.params.id) && await Room.findOne({ _id: request.params.id, active: true, ...scoped(request) });
    if (!room) return bad(reply, 404, 'Room not found');
    const changes = pick(request.body, ROOM_FIELDS);
    if (changes.roomType && !(isId(changes.roomType) && await RoomType.exists({ _id: changes.roomType, outlet: room.outlet, active: true }))) return bad(reply, 400, 'Choose a room type');
    if (changes.number && String(changes.number).trim() !== room.number && await Room.exists({ outlet: room.outlet, active: true, number: String(changes.number).trim() })) return bad(reply, 409, `Room ${changes.number} already exists`);
    Object.assign(room, changes); await room.save(); return room;
  });
  fastify.delete('/api/hotel/rooms/:id', manage, async (request, reply) => {
    if (!isId(request.params.id)) return bad(reply, 404, 'Room not found');
    if (await Booking.exists({ room: request.params.id, status: { $in: ACTIVE } })) return bad(reply, 409, 'This room has a guest or a reservation');
    const room = await Room.findOneAndUpdate({ _id: request.params.id, ...scoped(request) }, { active: false });
    if (!room) return bad(reply, 404, 'Room not found');
    return reply.code(204).send();
  });

  fastify.patch('/api/hotel/rooms/:id/housekeeping', housekeeping, async (request, reply) => {
    const room = isId(request.params.id) && await Room.findOne({ _id: request.params.id, active: true, ...scoped(request) });
    if (!room) return bad(reply, 404, 'Room not found');
    const status = request.body?.status;
    if (!HOUSEKEEPING.includes(status)) return bad(reply, 400, 'Choose a housekeeping status');
    if (status === 'out_of_order') {
      if (!String(request.body?.note || '').trim()) return bad(reply, 400, 'Say why the room is out of order');
      if (await Booking.exists({ room: room._id, status: { $in: ['checked_in', 'checking_out'] } })) return bad(reply, 409, 'A guest is in this room; move them before taking it out of order');
    }
    Object.assign(room, { housekeeping: status, housekeepingNote: request.body?.note, housekeepingAt: new Date(), housekeepingBy: request.user.id });
    await room.save(); return room;
  });

  fastify.get('/api/hotel/availability', anyStaff, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const from = toDay(request.query?.from); const to = toDay(request.query?.to);
    if (!from || !to || to <= from) return bad(reply, 400, 'Choose a check-out date after the check-in date');
    const busy = await Booking.find({ outlet: outlet._id, status: { $in: ACTIVE }, checkIn: { $lt: to }, checkOut: { $gt: from } }).distinct('room');
    return Room.find({ outlet: outlet._id, active: true, housekeeping: { $ne: 'out_of_order' }, _id: { $nin: busy } }).populate('roomType', 'name rate capacity color').sort({ number: 1 }).lean();
  });

  // ─── Bookings ───
  fastify.get('/api/hotel/bookings', desk, async (request, reply) => {
    const q = request.query || {};
    const outlet = await withOutlet(request, reply, q.outlet); if (!outlet) return;
    const filter = { outlet: outlet._id };
    if (q.view === 'range') {
      const from = toDay(q.from) || today(); const to = toDay(q.to) || new Date(from.getTime() + 14 * DAY);
      Object.assign(filter, { status: { $nin: ['cancelled', 'no_show'] }, checkIn: { $lt: to }, checkOut: { $gt: from } });
    } else if (q.view === 'history') {
      Object.assign(filter, { status: { $in: ['checked_out', 'cancelled', 'no_show'] }, updatedAt: { $gte: new Date(Date.now() - 90 * DAY) } });
    } else filter.status = { $in: ACTIVE };
    if (q.q) {
      const rx = new RegExp(String(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ guestName: rx }, { guestPhone: rx }, { number: rx }, { roomNumber: rx }];
    }
    const list = await Booking.find(filter).populate('createdBy', 'name').sort({ checkIn: 1 }).limit(500).lean();
    return list.map(b => ({ ...b, folio: folioOf(b, b.discount) }));
  });

  fastify.get('/api/hotel/bookings/:id', desk, async (request, reply) => {
    const booking = isId(request.params.id) && await Booking.findOne({ _id: request.params.id, ...scoped(request) })
      .populate('createdBy checkedInBy checkedOutBy charges.by payments.by', 'name').populate('customer', 'name phone balance').lean();
    if (!booking) return bad(reply, 404, 'Booking not found');
    return { ...booking, folio: folioOf(booking, booking.discount) };
  });

  fastify.post('/api/hotel/bookings', desk, async (request, reply) => {
    const body = request.body || {};
    const outlet = await withOutlet(request, reply, body.outlet); if (!outlet) return;
    const room = isId(body.room) && await Room.findOne({ _id: body.room, outlet: outlet._id, active: true }).populate('roomType').lean();
    if (!room) return bad(reply, 400, 'Choose a room');
    if (!String(body.guestName || '').trim()) return bad(reply, 400, 'Enter the guest name');
    const now = !!body.checkInNow;
    const checkIn = now ? today() : toDay(body.checkIn); const checkOut = toDay(body.checkOut);
    if (!checkIn || !checkOut || checkOut <= checkIn) return bad(reply, 400, 'Check-out must be at least one night after check-in');
    if (checkIn < today()) return bad(reply, 400, 'Check-in cannot be in the past');
    if (nightsBetween(checkIn, checkOut) > 365) return bad(reply, 400, 'A booking cannot be longer than a year');
    if (room.housekeeping === 'out_of_order') return bad(reply, 409, `Room ${room.number} is out of order`);
    if (now && !READY.includes(room.housekeeping)) return bad(reply, 409, `Room ${room.number} is ${room.housekeeping}; housekeeping must clear it before check-in`);
    let rate = room.roomType.rate;
    if (body.rate !== undefined && Number(body.rate) !== rate) {
      if (!isManager(request)) return bad(reply, 403, 'Only a manager can change the room rate');
      if (!(Number(body.rate) >= 0)) return bad(reply, 400, 'Enter a valid nightly rate');
      rate = Number(body.rate);
    }
    if (body.source && !SOURCES.includes(body.source)) return bad(reply, 400, 'Unknown booking source');
    if (body.customer && !(isId(body.customer) && await Customer.exists({ _id: body.customer, active: { $ne: false }, ...scoped(request) }))) return bad(reply, 404, 'Customer not found in your assigned location');
    const busy = await conflicts(room._id, checkIn, checkOut); if (busy.length) return bad(reply, 409, clash(busy));
    const deposit = body.deposit && Number(body.deposit.amount) > 0 ? { method: String(body.deposit.method || 'Cash'), amount: round(body.deposit.amount), reference: body.deposit.reference, by: request.user.id } : null;
    if (deposit?.method === 'Customer Credit') return bad(reply, 400, 'A deposit must be money received');

    const booking = await Booking.create({
      ...pick(body, GUEST_FIELDS), guestName: String(body.guestName).trim(), customer: body.customer || undefined,
      number: stamp('BK'), outlet: outlet._id, branch: outlet.branch, room: room._id, roomNumber: room.number, roomTypeName: room.roomType.name,
      rate, checkIn, checkOut, createdBy: request.user.id,
      ...(now ? { status: 'checked_in', checkedInAt: new Date(), checkedInBy: request.user.id } : {}),
      payments: deposit ? [deposit] : [],
    });
    // Two desks booking the same room at once: the later one backs out.
    const raced = (await conflicts(room._id, checkIn, checkOut, booking._id)).filter(b => String(b._id) < String(booking._id));
    if (raced.length) { await Booking.deleteOne({ _id: booking._id }); return bad(reply, 409, clash(raced)); }
    if (deposit) await depositJournal(request, booking, booking.payments[0]);
    return reply.code(201).send(booking);
  });

  async function depositJournal(request, booking, payment, reverse = false) {
    const cash = { accountCode: '1000', accountName: 'Cash and Payment Clearing', [reverse ? 'credit' : 'debit']: payment.amount };
    const held = { accountCode: '2200', accountName: 'Customer Deposits', [reverse ? 'debit' : 'credit']: payment.amount };
    await JournalEntry.create({
      number: `JE-${reverse ? 'REF' : 'DEP'}-${booking.number}-${String(payment._id).slice(-6)}`, date: new Date(),
      description: `${reverse ? 'Refund of guest deposit' : 'Guest deposit'} · ${booking.guestName} · room ${booking.roomNumber}`,
      source: 'manual', branch: booking.branch, outlet: booking.outlet, createdBy: request.user.id,
      lines: reverse ? [held, cash] : [cash, held],
    });
  }

  fastify.patch('/api/hotel/bookings/:id', desk, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: { $in: ['reserved', 'checked_in'] } });
    if (!booking) return bad(reply, 404, 'Active booking not found');
    const body = request.body || {};
    if (body.source && !SOURCES.includes(body.source)) return bad(reply, 400, 'Unknown booking source');
    Object.assign(booking, pick(body, GUEST_FIELDS));
    if (body.customer !== undefined) {
      if (body.customer && !(isId(body.customer) && await Customer.exists({ _id: body.customer, active: { $ne: false }, ...scoped(request) }))) return bad(reply, 404, 'Customer not found in your assigned location');
      booking.customer = body.customer || undefined;
    }
    if (body.rate !== undefined && Number(body.rate) !== booking.rate) {
      if (!isManager(request)) return bad(reply, 403, 'Only a manager can change the room rate');
      if (!(Number(body.rate) >= 0)) return bad(reply, 400, 'Enter a valid nightly rate');
      booking.rate = Number(body.rate);
    }
    // Dates and room moves.
    const inHouse = booking.status === 'checked_in';
    const checkIn = inHouse ? booking.checkIn : (toDay(body.checkIn) || booking.checkIn);
    const checkOut = toDay(body.checkOut) || booking.checkOut;
    let room = null;
    if (body.room && String(body.room) !== String(booking.room)) {
      room = isId(body.room) && await Room.findOne({ _id: body.room, outlet: booking.outlet, active: true }).populate('roomType').lean();
      if (!room) return bad(reply, 400, 'Choose a room');
      if (room.housekeeping === 'out_of_order') return bad(reply, 409, `Room ${room.number} is out of order`);
      if (inHouse && !READY.includes(room.housekeeping)) return bad(reply, 409, `Room ${room.number} is ${room.housekeeping}; it must be clean before the guest moves in`);
    }
    const datesChanged = +checkIn !== +booking.checkIn || +checkOut !== +booking.checkOut;
    if (datesChanged || room) {
      if (checkOut <= checkIn) return bad(reply, 400, 'Check-out must be at least one night after check-in');
      if (!inHouse && +checkIn !== +booking.checkIn && checkIn < today()) return bad(reply, 400, 'Check-in cannot be in the past');
      if (inHouse && checkOut < today()) return bad(reply, 400, 'The departure date cannot be in the past');
      const busy = await conflicts(room?._id || booking.room, checkIn, checkOut, booking._id); if (busy.length) return bad(reply, 409, clash(busy));
      const oldRoom = booking.room;
      Object.assign(booking, { checkIn, checkOut });
      if (room) Object.assign(booking, { room: room._id, roomNumber: room.number, roomTypeName: room.roomType.name, ...(body.rate === undefined ? { rate: room.roomType.rate } : {}) });
      if (room && inHouse) await Room.updateOne({ _id: oldRoom }, { housekeeping: 'dirty', housekeepingAt: new Date() });
    }
    await booking.save(); return booking;
  });

  fastify.post('/api/hotel/bookings/:id/checkin', desk, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: 'reserved' });
    if (!booking) return bad(reply, 404, 'Reservation not found');
    const day = today();
    if (toDay(booking.checkOut) <= day) return bad(reply, 409, 'This reservation has already ended; change its dates first');
    const room = await Room.findById(booking.room).lean();
    if (!room?.active || room.housekeeping === 'out_of_order') return bad(reply, 409, `Room ${booking.roomNumber} is out of order; move the booking to another room`);
    if (!READY.includes(room.housekeeping)) return bad(reply, 409, `Room ${booking.roomNumber} is ${room.housekeeping}; housekeeping must clear it before check-in`);
    if (await Booking.exists({ room: booking.room, status: { $in: ['checked_in', 'checking_out'] } })) return bad(reply, 409, `Room ${booking.roomNumber} still has a guest checked in`);
    // Early arrival needs the room free from today; late arrival pays from today.
    if (+toDay(booking.checkIn) !== +day) {
      const busy = await conflicts(booking.room, day, booking.checkOut, booking._id); if (busy.length) return bad(reply, 409, clash(busy));
      booking.checkIn = day;
    }
    Object.assign(booking, pick(request.body, ['idType', 'idNumber', 'nationality', 'guestPhone', 'adults', 'children']), { status: 'checked_in', checkedInAt: new Date(), checkedInBy: request.user.id });
    await booking.save(); return booking;
  });

  fastify.post('/api/hotel/bookings/:id/charges', desk, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: 'checked_in' });
    if (!booking) return bad(reply, 404, 'Checked-in guest not found');
    const { kind = 'other', description, amount, qty = 1 } = request.body || {};
    if (!KINDS.includes(kind)) return bad(reply, 400, 'Unknown charge type');
    if (!String(description || '').trim()) return bad(reply, 400, 'Describe the charge');
    if (!(Number(amount) > 0)) return bad(reply, 400, 'Enter the amount');
    const q = Math.floor(Number(qty)); if (!(q >= 1 && q <= 500)) return bad(reply, 400, 'Enter a valid quantity');
    booking.charges.push({ kind, description: String(description).trim().slice(0, 120), amount: round(amount), qty: q, by: request.user.id });
    await booking.save(); return booking;
  });

  fastify.post('/api/hotel/bookings/:id/charges/:chargeId/void', desk, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: 'checked_in' });
    const charge = booking?.charges.id(request.params.chargeId);
    if (!charge || charge.voided) return bad(reply, 404, 'Charge not found');
    if (!String(request.body?.reason || '').trim()) return bad(reply, 400, 'Give a reason for removing the charge');
    Object.assign(charge, { voided: true, voidReason: String(request.body.reason).slice(0, 200) });
    await booking.save(); return booking;
  });

  fastify.post('/api/hotel/bookings/:id/payments', desk, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: { $in: ['reserved', 'checked_in'] } });
    if (!booking) return bad(reply, 404, 'Active booking not found');
    const { method = 'Cash', amount, reference } = request.body || {};
    if (!(Number(amount) > 0)) return bad(reply, 400, 'Enter the amount received');
    if (method === 'Customer Credit') return bad(reply, 400, 'A deposit must be money received; put credit on the bill at check-out');
    booking.payments.push({ method: String(method), amount: round(amount), reference, by: request.user.id });
    await booking.save();
    await depositJournal(request, booking, booking.payments.at(-1));
    return booking;
  });

  fastify.post('/api/hotel/bookings/:id/payments/:paymentId/refund', manage, async (request, reply) => {
    const booking = await loadBooking(request, request.params.id, { status: { $in: ['reserved', 'checked_in'] } });
    const payment = booking?.payments.id(request.params.paymentId);
    if (!payment || payment.refunded) return bad(reply, 404, 'Deposit not found');
    if (!String(request.body?.reason || '').trim()) return bad(reply, 400, 'Give a reason for the refund');
    Object.assign(payment, { refunded: true, refundReason: String(request.body.reason).slice(0, 200), refundedAt: new Date() });
    await booking.save();
    await depositJournal(request, booking, payment, true);
    return booking;
  });

  // Check-out: bill the folio, take the balance and post the sale.
  fastify.post('/api/hotel/bookings/:id/checkout', desk, async (request, reply) => {
    if (!isId(request.params.id)) return bad(reply, 404, 'Checked-in guest not found');
    const booking = await Booking.findOneAndUpdate({ _id: request.params.id, status: 'checked_in', ...scoped(request) }, { $set: { status: 'checking_out' } }, { new: true });
    if (!booking) return bad(reply, 404, 'Checked-in guest not found (they may already be checked out)');
    const release = () => Booking.updateOne({ _id: booking._id, status: 'checking_out' }, { $set: { status: 'checked_in' } });
    try {
      const body = request.body || {};
      const discount = Number(body.discount || 0);
      const folio = folioOf(booking, discount);
      if (discount < 0 || discount > folio.gross) { await release(); return bad(reply, 400, 'Discount cannot be more than the bill'); }
      if (folio.balance < -0.01) { await release(); return bad(reply, 409, `Deposits are more than the bill by ${(-folio.balance).toFixed(2)}; refund the difference first`); }
      const payments = await checkPayments(request, reply, body, Math.max(0, folio.balance)); if (!payments) { await release(); return; }
      const customer = body.customer || booking.customer;
      const extras = booking.charges.filter(c => !c.voided);
      const sale = await postSale(request, booking, {
        items: [
          { name: `Room ${booking.roomNumber} · ${booking.roomTypeName} (${folio.nights} night${folio.nights === 1 ? '' : 's'})`, category: 'Hotel', price: booking.rate, cost: 0, qty: folio.nights },
          ...extras.map(c => ({ name: c.description, category: 'Hotel', price: c.amount, cost: 0, qty: c.qty })),
        ],
        subtotal: folio.subtotal, tax: folio.tax, total: folio.total, discount,
        deposits: booking.payments.filter(p => !p.refunded), payments, customer,
        note: `Guest house booking ${booking.number} · ${booking.guestName} · room ${booking.roomNumber}`,
      });
      const now = new Date();
      Object.assign(booking, { status: 'checked_out', checkedOutAt: now, checkedOutBy: request.user.id, nights: folio.nights, discount, total: folio.total, sale: sale._id, invoiceNumber: sale.invoiceNumber, customer: customer || undefined, checkOut: new Date(toDay(booking.checkIn).getTime() + folio.nights * DAY) });
      await booking.save();
      await Room.updateOne({ _id: booking.room }, { housekeeping: 'dirty', housekeepingAt: now, housekeepingNote: 'Guest checked out' });
      return { booking: { ...booking.toObject(), folio: folioOf(booking, discount) }, sale };
    } catch (error) {
      await release();
      throw error;
    }
  });

  // Cancel or no-show. Deposits held must be refunded or kept as a fee.
  async function closeReservation(request, reply, status) {
    const booking = await loadBooking(request, request.params.id, { status: 'reserved' });
    if (!booking) return bad(reply, 404, 'Reservation not found');
    const reason = String(request.body?.reason || '').trim();
    if (status === 'cancelled' && !reason) return bad(reply, 400, 'Give a reason for cancelling');
    if (status === 'no_show' && toDay(booking.checkIn) > today()) return bad(reply, 409, 'The guest is not due yet');
    const held = booking.payments.filter(p => !p.refunded);
    let sale = null;
    if (held.length) {
      if (!request.body?.keepDeposit) return bad(reply, 409, 'This booking has a deposit: refund it first, or keep it as a cancellation fee');
      const total = round(held.reduce((s, p) => s + p.amount, 0));
      const subtotal = round(total / (1 + TAX_RATE));
      sale = await postSale(request, booking, {
        items: [{ name: `${status === 'no_show' ? 'No-show' : 'Cancellation'} fee · room ${booking.roomNumber}`, category: 'Hotel', price: subtotal, cost: 0, qty: 1 }],
        subtotal, tax: round(total - subtotal), total, deposits: held,
        note: `Guest house booking ${booking.number} · ${booking.guestName} · ${status === 'no_show' ? 'no-show' : 'cancelled'}`,
      });
      Object.assign(booking, { sale: sale._id, invoiceNumber: sale.invoiceNumber, total });
    }
    Object.assign(booking, { status, cancelledAt: new Date(), cancelReason: reason || undefined });
    await booking.save();
    return { booking, sale };
  }
  fastify.post('/api/hotel/bookings/:id/cancel', desk, (request, reply) => closeReservation(request, reply, 'cancelled'));
  fastify.post('/api/hotel/bookings/:id/no-show', desk, (request, reply) => closeReservation(request, reply, 'no_show'));

  // ─── Today at a glance ───
  fastify.get('/api/hotel/summary', desk, async (request, reply) => {
    const outlet = await withOutlet(request, reply, request.query?.outlet); if (!outlet) return;
    const day = today(); const monthStart = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    const horizon = new Date(day.getTime() + 14 * DAY);
    const [rooms, active, monthStays, salesToday, salesMonth] = await Promise.all([
      Room.find({ outlet: outlet._id, active: true }).select('housekeeping').lean(),
      Booking.find({ outlet: outlet._id, status: { $in: ACTIVE }, checkIn: { $lt: horizon } }).select('status checkIn checkOut adults children source rate').lean(),
      Booking.find({ outlet: outlet._id, status: 'checked_out', checkedOutAt: { $gte: monthStart } }).select('nights rate source').lean(),
      Sale.find({ outlet: outlet._id, status: 'posted', createdAt: { $gte: day } }).select('total payments').lean(),
      Sale.find({ outlet: outlet._id, status: 'posted', createdAt: { $gte: monthStart } }).select('total').lean(),
    ]);
    const inHouse = active.filter(b => b.status !== 'reserved');
    const sellable = rooms.filter(r => r.housekeeping !== 'out_of_order').length;
    const byMethod = {};
    for (const s of salesToday) for (const p of s.payments || []) byMethod[p.method] = round((byMethod[p.method] || 0) + p.amount);
    const roomNights = monthStays.reduce((s, b) => s + (b.nights || 0), 0);
    const roomRevenue = round(monthStays.reduce((s, b) => s + (b.nights || 0) * b.rate, 0));
    const daysSoFar = Math.max(1, nightsBetween(monthStart, day) + 1);
    const forecast = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(day.getTime() + i * DAY);
      const booked = active.filter(b => toDay(b.checkIn) <= d && toDay(b.checkOut) > d).length;
      return { date: ymd(d), booked, occupancy: sellable ? round((booked / sellable) * 100) : 0 };
    });
    const housekeepingCounts = Object.fromEntries(HOUSEKEEPING.map(h => [h, rooms.filter(r => r.housekeeping === h).length]));
    return {
      outlet: { _id: outlet._id, name: outlet.name },
      rooms: rooms.length, sellable, occupied: inHouse.length,
      occupancy: sellable ? round((inHouse.length / sellable) * 100) : 0,
      guests: inHouse.reduce((s, b) => s + (b.adults || 0) + (b.children || 0), 0),
      arrivals: active.filter(b => b.status === 'reserved' && +toDay(b.checkIn) === +day).length,
      lateArrivals: active.filter(b => b.status === 'reserved' && toDay(b.checkIn) < day).length,
      departures: inHouse.filter(b => toDay(b.checkOut) <= day).length,
      reservations: active.filter(b => b.status === 'reserved').length,
      housekeeping: housekeepingCounts,
      revenueToday: round(salesToday.reduce((s, x) => s + x.total, 0)), checkoutsToday: salesToday.length,
      revenueMonth: round(salesMonth.reduce((s, x) => s + x.total, 0)),
      averageDailyRate: roomNights ? round(roomRevenue / roomNights) : 0,
      revPar: sellable ? round(roomRevenue / (sellable * daysSoFar)) : 0,
      roomNights, byMethod,
      sources: SOURCES.map(source => ({ source, stays: monthStays.filter(b => b.source === source).length })),
      forecast,
    };
  });
}
