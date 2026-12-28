import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name, required = false) => ({ type: Schema.Types.ObjectId, ref: name, ...(required ? { required: true } : {}), index: true });

// A dish or drink on a restaurant outlet's menu. Dishes are not stock items.
const menuItemSchema = new Schema({
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true, default: 'Mains' },
  price: { type: Number, required: true, min: 0 },
  icon: { type: String, default: '🍽️' },
  description: String,
  station: { type: String, enum: ['kitchen', 'bar'], default: 'kitchen' },
  prepMinutes: { type: Number, default: 15, min: 0 },
  available: { type: Boolean, default: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });
menuItemSchema.index({ outlet: 1, category: 1, name: 1 });

const tableSchema = new Schema({
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  name: { type: String, required: true, trim: true },
  seats: { type: Number, default: 4, min: 1 },
  area: { type: String, default: 'Main hall', trim: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });
tableSchema.index({ outlet: 1, name: 1 });

const orderItemSchema = new Schema({
  menuItem: { type: Schema.Types.ObjectId, ref: 'RestaurantMenuItem' },
  name: { type: String, required: true },
  category: String,
  icon: String,
  station: { type: String, enum: ['kitchen', 'bar'], default: 'kitchen' },
  price: { type: Number, required: true, min: 0 },
  qty: { type: Number, required: true, min: 1 },
  notes: String,
  // new: still being taken · sent: in the kitchen · ready: waiting to be served
  status: { type: String, enum: ['new', 'sent', 'ready', 'served', 'void'], default: 'new' },
  sentAt: Date,
  readyAt: Date,
  servedAt: Date,
  voidReason: String,
});

const orderSchema = new Schema({
  number: { type: String, required: true, unique: true },
  outlet: ref('Outlet', true),
  branch: ref('Branch'),
  type: { type: String, enum: ['dine_in', 'takeaway', 'delivery'], default: 'dine_in' },
  table: ref('RestaurantTable'),
  tableName: String,
  guests: { type: Number, default: 1, min: 1 },
  customerName: String,
  customerPhone: String,
  waiter: ref('User'),
  items: [orderItemSchema],
  notes: String,
  status: { type: String, enum: ['open', 'paying', 'paid', 'cancelled'], default: 'open', index: true },
  sale: { type: Schema.Types.ObjectId, ref: 'Sale' },
  invoiceNumber: String,
  total: Number,
  paidAt: Date,
  cancelledAt: Date,
  cancelReason: String,
}, { timestamps: true });
orderSchema.index({ outlet: 1, status: 1, createdAt: -1 });

export const MenuItem = model('RestaurantMenuItem', menuItemSchema);
export const DiningTable = model('RestaurantTable', tableSchema);
export const RestaurantOrder = model('RestaurantOrder', orderSchema);
