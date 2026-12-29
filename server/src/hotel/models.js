import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, ...(required ? { required: true } : {}), index: true });

// A kind of room with its nightly rate (before VAT), e.g. Standard, Deluxe, Suite.
const roomTypeSchema = new Schema({
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  name: { type: String, required: true, trim: true },
  rate: { type: Number, required: true, min: 0 },
  capacity: { type: Number, default: 2, min: 1 },
  amenities: [{ type: String, trim: true }],
  description: String,
  color: { type: String, default: '#6366F1' },
  active: { type: Boolean, default: true },
}, { timestamps: true });
roomTypeSchema.index({ outlet: 1, name: 1 });

// A physical room. Whether it is occupied comes from bookings; the room itself
// carries its housekeeping state.
const roomSchema = new Schema({
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  number: { type: String, required: true, trim: true },
  roomType: { type: Schema.Types.ObjectId, ref: 'HotelRoomType', required: true },
  floor: { type: String, default: 'Ground', trim: true },
  housekeeping: { type: String, enum: ['clean', 'dirty', 'cleaning', 'inspect', 'out_of_order'], default: 'clean' },
  housekeepingNote: String,
  housekeepingAt: Date,
  housekeepingBy: { type: Schema.Types.ObjectId, ref: 'User' },
  notes: String,
  active: { type: Boolean, default: true },
}, { timestamps: true });
roomSchema.index({ outlet: 1, number: 1 });

const chargeSchema = new Schema({
  kind: { type: String, enum: ['restaurant', 'bar', 'laundry', 'minibar', 'transport', 'damage', 'other'], default: 'other' },
  description: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, min: 0 }, // unit price before VAT
  qty: { type: Number, default: 1, min: 1 },
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
  voided: { type: Boolean, default: false },
  voidReason: String,
});

// Money taken before check-out (deposits / part payments). Held as a liability
// until check-out, when the whole folio becomes a Sale.
const paymentSchema = new Schema({
  method: { type: String, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  reference: String,
  at: { type: Date, default: Date.now },
  by: { type: Schema.Types.ObjectId, ref: 'User' },
  refunded: { type: Boolean, default: false },
  refundReason: String,
  refundedAt: Date,
});

const bookingSchema = new Schema({
  number: { type: String, required: true, unique: true },
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  room: ref('HotelRoom', true),
  roomNumber: String,
  roomTypeName: String,
  rate: { type: Number, required: true, min: 0 }, // nightly, before VAT
  checkIn: { type: Date, required: true },  // date only (00:00 UTC = Ghana midnight)
  checkOut: { type: Date, required: true }, // planned departure date
  guestName: { type: String, required: true, trim: true },
  guestPhone: String,
  guestEmail: String,
  idType: String,
  idNumber: String,
  nationality: String,
  adults: { type: Number, default: 1, min: 1 },
  children: { type: Number, default: 0, min: 0 },
  source: { type: String, enum: ['walk_in', 'phone', 'online', 'agent', 'corporate'], default: 'walk_in' },
  customer: { type: Schema.Types.ObjectId, ref: 'Customer' },
  notes: String,
  status: { type: String, enum: ['reserved', 'checked_in', 'checking_out', 'checked_out', 'cancelled', 'no_show'], default: 'reserved', index: true },
  charges: [chargeSchema],
  payments: [paymentSchema],
  checkedInAt: Date,
  checkedInBy: { type: Schema.Types.ObjectId, ref: 'User' },
  checkedOutAt: Date,
  checkedOutBy: { type: Schema.Types.ObjectId, ref: 'User' },
  nights: Number,
  discount: Number,
  total: Number,
  sale: { type: Schema.Types.ObjectId, ref: 'Sale' },
  invoiceNumber: String,
  cancelledAt: Date,
  cancelReason: String,
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
bookingSchema.index({ outlet: 1, status: 1, checkIn: 1 });
bookingSchema.index({ room: 1, status: 1, checkIn: 1, checkOut: 1 });

export const RoomType = model('HotelRoomType', roomTypeSchema);
export const Room = model('HotelRoom', roomSchema);
export const Booking = model('HotelBooking', bookingSchema);
