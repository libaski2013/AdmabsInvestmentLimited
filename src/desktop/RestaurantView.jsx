import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts';
import {
  UtensilsCrossed, ChefHat, BookOpen, LayoutGrid, BarChart3, Plus, Minus, Trash2, Send, Receipt, X, Check,
  Clock, Users, ShoppingBag, Bike, Search, Printer, Maximize2, Minimize2, Pencil, Undo2, Flame, Wine, Banknote, Smartphone, CreditCard, Landmark, Ban,
} from 'lucide-react';
import { api } from '../api.js';
import CompanyLetterhead from '../documents/CompanyLetterhead.jsx';
import { printCompanyDocument } from '../documents/print.js';
import { Modal, ReceiptQr } from './shared.jsx';

export const RESTAURANT_SECTIONS = ['Orders & Tables', 'Kitchen Display', 'Menu', 'Tables', 'Today'];
export const RESTAURANT_ICONS = { 'Orders & Tables': UtensilsCrossed, 'Kitchen Display': ChefHat, Menu: BookOpen, Tables: LayoutGrid, Today: BarChart3 };
const VAT = 0.15;
const MANAGERS = ['super_admin', 'ceo', 'gm', 'branch', 'sub_manager'];
const EMOJI = ['🍽️', '🍛', '🍗', '🍖', '🐟', '🍲', '🥘', '🍚', '🍝', '🍔', '🍟', '🌯', '🥗', '🍕', '🥩', '🍳', '🥤', '🧃', '🍺', '🍷', '☕', '🍰', '🍨', '🥟'];
const PAY = [
  { id: 'Cash', icon: Banknote, tone: 'bg-emerald-600' }, { id: 'Mobile Money', icon: Smartphone, tone: 'bg-amber-500' },
  { id: 'Card', icon: CreditCard, tone: 'bg-violet-600' }, { id: 'Bank Transfer', icon: Landmark, tone: 'bg-blue-600' },
];
const TYPE_LABEL = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
const STATUS_CHIP = { new: 'bg-slate-100 text-slate-600', sent: 'bg-amber-100 text-amber-700', ready: 'bg-emerald-100 text-emerald-700', served: 'bg-blue-100 text-blue-700', void: 'bg-rose-100 text-rose-600 line-through' };
const STATUS_LABEL = { new: 'Not sent', sent: 'Cooking', ready: 'Ready', served: 'Served', void: 'Void' };

const money = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const minsSince = d => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60000));
const billOf = (items, discount = 0) => {
  const gross = r2(items.filter(i => i.status !== 'void').reduce((s, i) => s + i.price * i.qty, 0));
  const sub = r2(Math.max(0, gross - Number(discount || 0)));
  const vat = r2(sub * VAT);
  return { gross, sub, vat, total: r2(sub + vat) };
};
const orderLabel = o => (o.type === 'dine_in' ? o.tableName || 'Table' : `${TYPE_LABEL[o.type]}${o.customerName ? ` · ${o.customerName}` : ''}`);

function useTicker(ms = 30000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), ms); return () => clearInterval(t); }, [ms]);
}

export default function RestaurantView({ user, section = RESTAURANT_SECTIONS[0], onSection }) {
  const [outlets, setOutlets] = useState(null);
  const [outletId, setOutletId] = useState(() => localStorage.getItem('admabs_restaurant_outlet') || '');
  const [summary, setSummary] = useState(null);
  const [err, setErr] = useState('');
  const canManage = MANAGERS.includes(user?.role) || user?.permissions?.includes('restaurant.manage');

  useEffect(() => {
    api.restaurantOutlets().then(list => { setOutlets(list); setOutletId(id => (list.some(o => o._id === id) ? id : list[0]?._id || '')); }).catch(e => { setErr(e.message); setOutlets([]); });
  }, []);
  useEffect(() => { if (outletId) localStorage.setItem('admabs_restaurant_outlet', outletId); }, [outletId]);
  const loadSummary = useCallback(() => { if (outletId) api.restaurantSummary(outletId).then(setSummary).catch(() => {}); }, [outletId]);
  useEffect(() => { loadSummary(); const t = setInterval(loadSummary, 20000); return () => clearInterval(t); }, [loadSummary]);

  if (outlets === null) return <p className="p-10 text-center text-sm text-slate-400">Loading restaurant…</p>;
  if (!outlets.length) {
    return (
      <div className="rounded-2xl border border-dashed border-orange-300 bg-orange-50 p-10 text-center">
        <UtensilsCrossed className="mx-auto text-orange-500" size={40} />
        <h2 className="mt-3 text-lg font-black text-orange-900">No restaurant outlet yet</h2>
        <p className="mt-1 text-sm text-orange-800">The Super Admin can add one in Company &amp; Branches: tick <b>restaurant</b> on a branch, or add an outlet of type <b>restaurant</b>.</p>
        {err && <p className="mt-2 text-xs text-rose-600">{err}</p>}
      </div>
    );
  }
  const outlet = outlets.find(o => o._id === outletId);
  const props = { outletId, outlet, user, canManage, onChanged: loadSummary };

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-orange-500 via-red-500 to-rose-600 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-yellow-300/30 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/20 backdrop-blur"><UtensilsCrossed size={24} /></span>
            <div>
              <h2 className="text-2xl font-black leading-tight">Restaurant</h2>
              <p className="text-sm text-orange-100">{outlet?.name}{outlet?.branch?.name ? ` · ${outlet.branch.name}` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[['Today', money(summary?.revenue)], ['Bills', summary?.bills ?? '—'], ['Open orders', summary?.openOrders ?? '—'], ['Cooking', summary?.inKitchen ?? '—']].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-white/15 px-3 py-1.5 text-right leading-tight"><p className="text-sm font-black tabular-nums">{v}</p><p className="text-[10px] font-bold uppercase tracking-wide text-orange-100">{k}</p></div>
            ))}
            {outlets.length > 1 && (
              <select aria-label="Restaurant outlet" value={outletId} onChange={e => setOutletId(e.target.value)} className="rounded-xl border-0 bg-white/15 px-3 py-2 text-sm font-bold text-white outline-none [&>option]:text-slate-900">
                {outlets.map(o => <option key={o._id} value={o._id}>{o.name}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Restaurant sections">
          {RESTAURANT_SECTIONS.filter(s => canManage || !['Menu', 'Tables'].includes(s)).map(s => {
            const Icon = RESTAURANT_ICONS[s];
            return <button key={s} type="button" role="tab" aria-selected={section === s} onClick={() => onSection?.(s)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${section === s ? 'bg-white text-rose-700 shadow' : 'bg-white/15 text-white hover:bg-white/25'}`}><Icon size={13} />{s}</button>;
          })}
        </div>
      </section>
      {section === 'Kitchen Display' ? <Kitchen {...props} />
        : section === 'Menu' ? <MenuManager {...props} />
          : section === 'Tables' ? <TableManager {...props} />
            : section === 'Today' ? <Today summary={summary} />
              : <Floor {...props} />}
    </div>
  );
}

// ─── Floor: tables, orders, menu picker and billing ───
function Floor({ outletId, outlet, onChanged }) {
  const [tables, setTables] = useState([]);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState(null); // { orderId } | { tableId } | { type }
  const [draft, setDraft] = useState([]);
  const [guests, setGuests] = useState(2);
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [cat, setCat] = useState('All');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState(null);
  useTicker();

  const load = useCallback(() => Promise.all([api.restaurantTables(outletId), api.restaurantMenu(outletId), api.restaurantOrders(outletId, 'open')])
    .then(([t, m, o]) => { setTables(t); setMenu(m); setOrders(o); }).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const order = selected?.orderId ? orders.find(o => o._id === selected.orderId) : selected?.tableId ? orders.find(o => String(o.table) === selected.tableId) : null;
  const table = selected?.tableId ? tables.find(t => t._id === selected.tableId) : order?.table ? tables.find(t => t._id === String(order.table)) : null;
  const orderType = order?.type || (selected?.tableId ? 'dine_in' : selected?.type);
  const categories = ['All', ...new Set(menu.map(m => m.category))];
  const shownMenu = menu.filter(m => (cat === 'All' || m.category === cat) && (!q || m.name.toLowerCase().includes(q.toLowerCase())));
  const takeaways = orders.filter(o => o.type !== 'dine_in');
  const areas = [...new Set(tables.map(t => t.area || 'Main hall'))];

  const pickTable = t => { setSelected({ tableId: t._id }); setDraft([]); setErr(''); setGuests(Math.min(t.seats, 2)); };
  const addDish = m => setDraft(d => (d.some(x => x.menuItem === m._id && !x.notes) ? d.map(x => (x.menuItem === m._id && !x.notes ? { ...x, qty: x.qty + 1 } : x)) : [...d, { key: `${m._id}-${Date.now()}`, menuItem: m._id, name: m.name, icon: m.icon, price: m.price, qty: 1, notes: '' }]));
  const run = async fn => { setBusy(true); setErr(''); try { await fn(); await load(); onChanged?.(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };

  const sendToKitchen = () => run(async () => {
    const items = draft.map(d => ({ menuItem: d.menuItem, qty: d.qty, notes: d.notes || undefined }));
    let current = order;
    if (!current) {
      current = await api.createOrder({ outlet: outletId, type: orderType, table: selected?.tableId, guests, customerName: customer.name || undefined, customerPhone: customer.phone || undefined, items });
      setSelected({ orderId: current._id });
    } else if (items.length) await api.addOrderItems(current._id, items);
    await api.sendOrder(current._id);
    setDraft([]);
  });
  const serveReady = () => run(() => api.setOrderItemStatus(order._id, 'all', 'served'));
  const voidLine = item => {
    const reason = item.status === 'new' ? '' : window.prompt(`Why void ${item.name}? (the kitchen has started it)`);
    if (item.status !== 'new' && !reason) return;
    run(() => api.updateOrderItem(order._id, item._id, { status: 'void', reason }));
  };
  const cancel = () => {
    const started = order.items.some(i => ['sent', 'ready', 'served'].includes(i.status));
    const reason = started ? window.prompt('Why is this order being cancelled?') : (window.confirm('Cancel this order?') ? 'Cancelled before cooking' : null);
    if (!reason) return;
    run(async () => { await api.cancelOrder(order._id, reason); setSelected(null); });
  };

  const placed = order?.items || [];
  const draftBill = billOf([...placed, ...draft.map(d => ({ ...d, status: 'new' }))]);
  const readyCount = placed.filter(i => i.status === 'ready').length;
  const tableState = t => { const o = orders.find(x => String(x.table) === t._id); if (!o) return { o, tone: 'free' }; return { o, tone: o.items.some(i => i.status === 'ready') ? 'ready' : 'busy' }; };

  return (
    <div className="grid grid-cols-1 gap-4 min-[1800px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)]">
      {/* Tables + takeaway list */}
      <section className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setSelected({ type: 'takeaway' }); setDraft([]); }} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white"><ShoppingBag size={14} />New takeaway</button>
          <button type="button" onClick={() => { setSelected({ type: 'delivery' }); setDraft([]); }} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 px-3.5 py-2 text-xs font-black text-white"><Bike size={14} />New delivery</button>
          <span className="ml-auto flex items-center gap-3 text-[11px] font-bold text-slate-500"><Legend c="bg-white border" t="Free" /><Legend c="bg-amber-400" t="Seated" /><Legend c="bg-emerald-500" t="Food ready" /></span>
        </div>
        {areas.map(area => (
          <div key={area}>
            <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-400">{area}</h3>
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6 min-[1800px]:grid-cols-4">
              {tables.filter(t => (t.area || 'Main hall') === area).map(t => {
                const { o, tone } = tableState(t);
                const active = table?._id === t._id;
                return (
                  <button key={t._id} type="button" onClick={() => pickTable(t)} aria-pressed={active}
                    className={`relative rounded-2xl border-2 p-3 text-left transition hover:-translate-y-0.5 ${active ? 'ring-4 ring-rose-200' : ''} ${tone === 'free' ? 'border-slate-200 bg-white' : tone === 'ready' ? 'border-emerald-400 bg-emerald-50' : 'border-amber-300 bg-amber-50'}`}>
                    {tone === 'ready' && <span className="absolute right-2 top-2 h-2.5 w-2.5 animate-ping rounded-full bg-emerald-500" />}
                    <p className="text-lg font-black text-slate-800">{t.name}</p>
                    <p className="flex items-center gap-1 text-[11px] text-slate-500"><Users size={11} />{o ? `${o.guests} of ${t.seats}` : `${t.seats} seats`}</p>
                    {o && <p className="mt-1 text-xs font-black text-slate-800">{money(billOf(o.items).total)}</p>}
                    {o && <p className="text-[10px] font-bold text-slate-500">{minsSince(o.createdAt)} min</p>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {!tables.length && <p className="rounded-2xl border border-dashed bg-white p-6 text-center text-sm text-slate-400">No tables yet. A manager can add them under <b>Tables</b>. Takeaway and delivery orders work without tables.</p>}
        {takeaways.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-400">Takeaway &amp; delivery</h3>
            <div className="space-y-1.5">
              {takeaways.map(o => (
                <button key={o._id} type="button" onClick={() => { setSelected({ orderId: o._id }); setDraft([]); }} className={`flex w-full items-center justify-between rounded-xl border bg-white px-3 py-2 text-left text-sm ${order?._id === o._id ? 'border-rose-300 ring-2 ring-rose-100' : 'border-slate-100'}`}>
                  <span className="flex items-center gap-2 font-bold text-slate-700">{o.type === 'delivery' ? <Bike size={14} /> : <ShoppingBag size={14} />}{orderLabel(o)}</span>
                  <span className="text-xs text-slate-500">{minsSince(o.createdAt)} min · <b className="text-slate-800">{money(billOf(o.items).total)}</b></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Order panel */}
      <section className="rounded-2xl border border-slate-100 bg-white shadow-lg">
        {!selected ? (
          <div className="grid h-full min-h-80 place-items-center p-10 text-center text-sm text-slate-400"><div><UtensilsCrossed className="mx-auto mb-2 text-rose-300" size={34} />Pick a table, or start a takeaway or delivery order.</div></div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px]">
            {/* Menu picker */}
            <div className="border-b border-slate-100 p-4 lg:border-b-0 lg:border-r">
              <label className="mb-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2"><Search size={14} className="text-slate-400" /><input aria-label="Search menu" value={q} onChange={e => setQ(e.target.value)} placeholder="Search the menu" className="flex-1 text-sm outline-none" /></label>
              <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">{categories.map(c => <button key={c} type="button" onClick={() => setCat(c)} className={`flex-shrink-0 rounded-full px-3 py-1 text-xs font-bold ${cat === c ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{c}</button>)}</div>
              <div className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto md:grid-cols-3 xl:grid-cols-4">
                {shownMenu.map(m => (
                  <button key={m._id} type="button" disabled={!m.available} onClick={() => addDish(m)} className={`rounded-xl border p-2.5 text-left transition ${m.available ? 'border-slate-100 bg-gradient-to-br from-white to-orange-50 hover:border-rose-300 hover:shadow' : 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-50'}`}>
                    <span className="text-2xl">{m.icon}</span>
                    <p className="mt-1 line-clamp-2 text-xs font-bold leading-tight text-slate-800">{m.name}</p>
                    <p className="mt-0.5 text-sm font-black text-rose-600">{money(m.price)}</p>
                    {!m.available && <p className="text-[10px] font-bold text-slate-500">Finished</p>}
                  </button>
                ))}
                {!shownMenu.length && <p className="col-span-full py-8 text-center text-xs text-slate-400">{menu.length ? 'Nothing matches.' : 'The menu is empty. A manager can add dishes under Menu.'}</p>}
              </div>
            </div>

            {/* Ticket */}
            <div className="flex flex-col">
              <div className="flex items-start justify-between border-b border-slate-100 p-4">
                <div>
                  <p className="text-lg font-black text-slate-800">{order ? orderLabel(order) : table ? table.name : `New ${TYPE_LABEL[orderType]}`}</p>
                  <p className="text-xs text-slate-500">{order ? `${order.number.slice(-8)} · ${order.waiter?.name || ''} · ${minsSince(order.createdAt)} min` : 'Add dishes, then send to the kitchen'}</p>
                </div>
                <button type="button" aria-label="Close order panel" onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-700"><X size={16} /></button>
              </div>
              {!order && (
                <div className="grid grid-cols-2 gap-2 border-b border-slate-100 p-3 text-xs">
                  {orderType === 'dine_in'
                    ? <label className="col-span-2 flex items-center justify-between font-bold text-slate-500">Guests<input type="number" min="1" max={table?.seats || 50} value={guests} onChange={e => setGuests(Number(e.target.value))} className="w-20 rounded-lg border px-2 py-1 text-right" /></label>
                    : <><input aria-label="Customer name" value={customer.name} onChange={e => setCustomer({ ...customer, name: e.target.value })} placeholder="Customer name" className="rounded-lg border px-2 py-1.5" /><input aria-label="Customer phone" value={customer.phone} onChange={e => setCustomer({ ...customer, phone: e.target.value })} placeholder="Phone" className="rounded-lg border px-2 py-1.5" /></>}
                </div>
              )}
              <div className="max-h-[40vh] flex-1 divide-y divide-slate-50 overflow-y-auto">
                {placed.map(i => (
                  <div key={i._id} className="flex items-center gap-2 px-4 py-2">
                    <span className="text-lg">{i.icon}</span>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-sm font-bold ${i.status === 'void' ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{i.qty}× {i.name}</p>
                      {i.notes && <p className="truncate text-[11px] italic text-slate-500">“{i.notes}”</p>}
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CHIP[i.status]}`}>{STATUS_LABEL[i.status]}</span>
                    <span className="whitespace-nowrap text-right text-xs font-bold tabular-nums">{money(i.price * i.qty)}</span>
                    {i.status !== 'void' && i.status !== 'served' && <button type="button" aria-label={`Void ${i.name}`} onClick={() => voidLine(i)} className="text-slate-300 hover:text-rose-500"><Ban size={13} /></button>}
                  </div>
                ))}
                {draft.map(d => (
                  <div key={d.key} className="bg-rose-50/50 px-4 py-2">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{d.icon}</span>
                      <p className="min-w-0 flex-1 truncate text-sm font-bold text-slate-800">{d.name}</p>
                      <div className="flex items-center gap-0.5 rounded-lg bg-white p-0.5 shadow-sm">
                        <button type="button" aria-label={`One less ${d.name}`} onClick={() => setDraft(x => x.map(y => (y.key === d.key ? { ...y, qty: y.qty - 1 } : y)).filter(y => y.qty > 0))} className="grid h-6 w-6 place-items-center"><Minus size={12} /></button>
                        <span className="w-6 text-center text-sm font-black">{d.qty}</span>
                        <button type="button" aria-label={`One more ${d.name}`} onClick={() => setDraft(x => x.map(y => (y.key === d.key ? { ...y, qty: y.qty + 1 } : y)))} className="grid h-6 w-6 place-items-center"><Plus size={12} /></button>
                      </div>
                      <span className="whitespace-nowrap text-right text-xs font-bold tabular-nums">{money(d.price * d.qty)}</span>
                    </div>
                    <input aria-label={`Note for ${d.name}`} value={d.notes} onChange={e => setDraft(x => x.map(y => (y.key === d.key ? { ...y, notes: e.target.value } : y)))} placeholder="Note for the kitchen (e.g. no pepper)" className="mt-1 w-full rounded-md border border-rose-100 bg-white px-2 py-1 text-[11px]" />
                  </div>
                ))}
                {!placed.length && !draft.length && <p className="px-4 py-10 text-center text-xs text-slate-400">Tap dishes on the menu to add them.</p>}
              </div>
              <div className="space-y-2 border-t border-slate-100 p-4">
                {err && <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">⚠ {err}</p>}
                <div className="flex justify-between text-xs text-slate-500"><span>Subtotal</span><span className="tabular-nums">{money(draftBill.sub)}</span></div>
                <div className="flex justify-between text-xs text-slate-500"><span>VAT 15%</span><span className="tabular-nums">{money(draftBill.vat)}</span></div>
                <div className="flex justify-between text-lg font-black text-slate-900"><span>Bill</span><span className="tabular-nums" data-testid="order-total">{money(draftBill.total)}</span></div>
                <button type="button" disabled={busy || !draft.length} onClick={sendToKitchen} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-rose-600 py-3 text-sm font-black text-white shadow disabled:opacity-40"><Send size={15} />{order ? 'Send new dishes to kitchen' : 'Open order & send to kitchen'}</button>
                {order && (
                  <div className="grid grid-cols-3 gap-2">
                    <button type="button" disabled={busy || !readyCount} onClick={serveReady} className="rounded-xl bg-emerald-50 py-2 text-xs font-black text-emerald-700 disabled:opacity-40">Serve {readyCount || ''} ready</button>
                    <button type="button" disabled={busy || draft.length > 0 || !placed.some(i => i.status !== 'void')} onClick={() => setPaying(true)} className="flex items-center justify-center gap-1 rounded-xl bg-slate-900 py-2 text-xs font-black text-white disabled:opacity-40"><Receipt size={13} />Bill</button>
                    <button type="button" disabled={busy} onClick={cancel} className="rounded-xl bg-rose-50 py-2 text-xs font-black text-rose-600">Cancel</button>
                  </div>
                )}
                {order && draft.length > 0 && <p className="text-center text-[11px] text-slate-400">Send or remove the new dishes before billing.</p>}
              </div>
            </div>
          </div>
        )}
      </section>

      {paying && order && <PayModal order={order} onClose={() => setPaying(false)} onPaid={async result => { setPaying(false); setReceipt({ ...result, outletName: outlet?.name }); setSelected(null); await load(); onChanged?.(); }} />}
      {receipt && <RestaurantReceipt data={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

const Legend = ({ c, t }) => <span className="flex items-center gap-1"><i className={`inline-block h-2.5 w-2.5 rounded-full ${c}`} />{t}</span>;

function PayModal({ order, onClose, onPaid }) {
  const [discount, setDiscount] = useState('');
  const [lines, setLines] = useState([{ method: 'Cash', amount: '' }]);
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const bill = billOf(order.items, Math.max(0, Number(discount || 0)));
  const split = lines.length > 1;
  const payments = split ? lines.map(l => ({ method: l.method, amount: r2(l.amount) })) : [{ method: lines[0].method, amount: bill.total }];
  const paid = r2(payments.reduce((s, p) => s + p.amount, 0));
  const remaining = r2(bill.total - paid);
  const cashChange = !split && lines[0].method === 'Cash' && Number(tendered) > bill.total ? r2(Number(tendered) - bill.total) : 0;
  const submit = async () => {
    setBusy(true); setErr('');
    try { const result = await api.payOrder(order._id, { discount: Number(discount || 0), payments }); onPaid({ ...result, change: cashChange, tendered: Number(tendered) || 0 }); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Bill · ${orderLabel(order)}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-slate-50 p-3">
          {order.items.filter(i => i.status !== 'void').map(i => <div key={i._id} className="flex justify-between text-xs"><span>{i.qty}× {i.name}</span><span className="tabular-nums">{money(i.price * i.qty)}</span></div>)}
        </div>
        <label className="flex items-center justify-between text-xs font-bold text-slate-500">Discount (GH₵)<input type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} className="w-28 rounded-lg border px-2 py-1 text-right" /></label>
        <div className="flex justify-between text-xs text-slate-500"><span>VAT 15%</span><span>{money(bill.vat)}</span></div>
        <div className="flex items-end justify-between rounded-xl bg-rose-50 px-3 py-2"><span className="font-bold text-rose-900">To pay</span><span className="text-2xl font-black text-rose-700 tabular-nums">{money(bill.total)}</span></div>
        {lines.map((l, idx) => (
          <div key={idx} className="space-y-1.5 rounded-xl border p-2.5">
            <div className="grid grid-cols-4 gap-1.5">{PAY.map(p => <button key={p.id} type="button" onClick={() => setLines(ls => ls.map((x, j) => (j === idx ? { ...x, method: p.id } : x)))} className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-bold ${l.method === p.id ? `${p.tone} text-white` : 'bg-slate-100 text-slate-600'}`}><p.icon size={14} />{p.id === 'Mobile Money' ? 'MoMo' : p.id === 'Bank Transfer' ? 'Bank' : p.id}</button>)}</div>
            {split && <div className="flex items-center gap-2"><input type="number" min="0" step="0.01" aria-label={`Amount ${idx + 1}`} value={l.amount} onChange={e => setLines(ls => ls.map((x, j) => (j === idx ? { ...x, amount: e.target.value } : x)))} placeholder="Amount" className="flex-1 rounded-lg border px-2 py-1.5 text-right" /><button type="button" aria-label="Remove payment" onClick={() => setLines(ls => ls.filter((_, j) => j !== idx))} className="text-slate-400"><Trash2 size={14} /></button></div>}
          </div>
        ))}
        <button type="button" onClick={() => setLines(ls => [...ls.map(x => ({ ...x, amount: x.amount || (ls.length === 1 ? String(bill.total) : '') })), { method: 'Mobile Money', amount: '' }])} className="text-xs font-bold text-rose-600">+ Split between payment types</button>
        {split && <p className={`text-xs font-bold ${Math.abs(remaining) < 0.01 ? 'text-emerald-700' : 'text-amber-700'}`}>{Math.abs(remaining) < 0.01 ? 'Payments match the bill' : remaining > 0 ? `${money(remaining)} still to allocate` : `${money(-remaining)} too much`}</p>}
        {!split && lines[0].method === 'Cash' && <label className="flex items-center justify-between text-xs font-bold text-slate-500">Cash received<input type="number" min="0" step="0.01" value={tendered} onChange={e => setTendered(e.target.value)} placeholder={bill.total.toFixed(2)} className="w-28 rounded-lg border px-2 py-1 text-right" /></label>}
        {cashChange > 0 && <p className="flex justify-between font-black text-emerald-700"><span>Change</span><span>{money(cashChange)}</span></p>}
        {err && <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">⚠ {err}</p>}
        <button type="button" disabled={busy || (split && Math.abs(remaining) >= 0.01) || (!split && lines[0].method === 'Cash' && tendered && Number(tendered) < bill.total)} onClick={submit} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 font-black text-white disabled:opacity-40"><Check size={16} />{busy ? 'Posting…' : `Receive ${money(bill.total)}`}</button>
      </div>
    </Modal>
  );
}

function RestaurantReceipt({ data, onClose }) {
  const [site, setSite] = useState({});
  useEffect(() => { api.siteContent().then(setSite).catch(() => {}); }, []);
  const { sale, order } = data;
  return (
    <Modal title="Payment received" onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl bg-emerald-50 p-4 text-center">
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-500"><Check size={22} className="text-white" /></div>
          <p className="font-black text-emerald-800">{sale.invoiceNumber}</p>
          {data.change > 0 && <p className="mt-1 text-2xl font-black text-emerald-700">Change {money(data.change)}</p>}
        </div>
        <div className="rest-receipt space-y-1 rounded-xl border border-dashed bg-slate-50 p-4 font-mono text-xs">
          <CompanyLetterhead site={site} title="RESTAURANT RECEIPT" compact />
          <div className="flex justify-between"><span>Receipt</span><b>{sale.invoiceNumber}</b></div>
          <div className="flex justify-between"><span>Date</span><span>{new Date(sale.createdAt).toLocaleString('en-GH', { timeZone: 'Africa/Accra' })}</span></div>
          <div className="flex justify-between"><span>{data.outletName}</span><span>{orderLabel(order)}</span></div>
          <div className="my-1 border-t border-dashed" />
          {sale.items.map((i, j) => <div key={j} className="flex justify-between"><span>{i.name} ×{i.qty}</span><span>{money(i.price * i.qty)}</span></div>)}
          <div className="my-1 border-t border-dashed" />
          {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(sale.discount)}</span></div>}
          <div className="flex justify-between"><span>VAT 15%</span><span>{money(sale.tax)}</span></div>
          <div className="flex justify-between font-black"><span>TOTAL</span><span>{money(sale.total)}</span></div>
          {sale.payments.map((p, j) => <div key={j} className="flex justify-between"><span>{p.method}</span><span>{money(p.amount)}</span></div>)}
          <p className="pt-2 text-center">Thank you — come again!</p>
          <ReceiptQr reference={sale.invoiceNumber} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printCompanyDocument(document.querySelector('.rest-receipt'), { site, title: 'Restaurant receipt', receipt: true })} className="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold text-slate-600"><Printer size={13} />Print</button>
          <button type="button" onClick={onClose} className="rounded-xl bg-rose-600 py-2.5 text-xs font-black text-white">Done</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Kitchen display ───
function Kitchen({ outletId }) {
  const [tickets, setTickets] = useState([]);
  const [station, setStation] = useState('all');
  const [err, setErr] = useState('');
  const [full, setFull] = useState(false);
  const shell = useRef(null);
  useTicker(15000);
  const load = useCallback(() => api.kitchenTickets(outletId).then(t => { setTickets(t); setErr(''); }).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const f = () => setFull(document.fullscreenElement === shell.current); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const move = (order, item, status) => api.setOrderItemStatus(order._id, item, status).then(load).catch(e => setErr(e.message));
  const shown = tickets.map(t => ({ ...t, items: t.items.filter(i => station === 'all' || i.station === station) })).filter(t => t.items.length);

  return (
    <div ref={shell} className={`rounded-2xl bg-slate-900 p-4 text-white ${full ? 'overflow-y-auto' : ''}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-black"><ChefHat size={20} className="text-orange-400" />Kitchen tickets <span className="rounded-full bg-orange-500 px-2 text-sm">{shown.length}</span></h3>
        <div className="flex items-center gap-2">
          {[['all', 'All', UtensilsCrossed], ['kitchen', 'Kitchen', Flame], ['bar', 'Bar', Wine]].map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setStation(id)} className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${station === id ? 'bg-orange-500 text-white' : 'bg-white/10 text-slate-300'}`}><Icon size={12} />{label}</button>)}
          <button type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : shell.current?.requestFullscreen?.())} className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">{full ? <Minimize2 size={12} /> : <Maximize2 size={12} />}{full ? 'Exit' : 'Full screen'}</button>
        </div>
      </div>
      {err && <p className="mb-3 rounded-lg bg-rose-500/20 p-2 text-xs text-rose-200">⚠ {err}</p>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {shown.map(t => {
          const sentAt = t.items.map(i => i.sentAt).filter(Boolean).sort()[0] || t.createdAt;
          const age = minsSince(sentAt);
          const tone = age >= 20 ? 'border-rose-500 bg-rose-500/10' : age >= 10 ? 'border-amber-400 bg-amber-400/10' : 'border-emerald-400 bg-emerald-400/5';
          const cooking = t.items.filter(i => i.status === 'sent').length;
          return (
            <article key={t._id} className={`flex flex-col rounded-2xl border-2 ${tone}`}>
              <header className="flex items-start justify-between border-b border-white/10 p-3">
                <div><p className="text-xl font-black">{orderLabel(t)}</p><p className="text-[11px] text-slate-400">{t.waiter?.name || ''} · #{t.number.slice(-5)}</p></div>
                <span className={`flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-black ${age >= 20 ? 'bg-rose-500' : age >= 10 ? 'bg-amber-500 text-slate-900' : 'bg-emerald-500 text-slate-900'}`}><Clock size={13} />{age}m</span>
              </header>
              <ul className="flex-1 divide-y divide-white/5">
                {t.items.map(i => (
                  <li key={i._id} className="flex items-center gap-2 px-3 py-2">
                    <span className="text-2xl font-black text-orange-300">{i.qty}×</span>
                    <div className="min-w-0 flex-1">
                      <p className={`font-bold ${i.status === 'ready' ? 'text-emerald-300 line-through' : ''}`}>{i.name}</p>
                      {i.notes && <p className="text-xs font-bold text-yellow-300">⚑ {i.notes}</p>}
                    </div>
                    {i.status === 'sent'
                      ? <button type="button" onClick={() => move(t, i._id, 'ready')} className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-black text-slate-900">Ready</button>
                      : <button type="button" aria-label={`Back to cooking ${i.name}`} onClick={() => move(t, i._id, 'sent')} className="rounded-lg bg-white/10 px-2 py-1.5 text-xs text-slate-300"><Undo2 size={13} /></button>}
                  </li>
                ))}
              </ul>
              {cooking > 1 && <button type="button" onClick={() => move(t, 'all', 'ready')} className="m-3 rounded-xl bg-emerald-500 py-2 text-sm font-black text-slate-900">All {cooking} ready</button>}
            </article>
          );
        })}
      </div>
      {!shown.length && <p className="py-16 text-center text-slate-400"><ChefHat className="mx-auto mb-2 text-slate-600" size={40} />No dishes waiting. New orders appear here automatically.</p>}
    </div>
  );
}

// ─── Menu manager ───
function MenuManager({ outletId, canManage }) {
  const [menu, setMenu] = useState([]);
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.restaurantMenu(outletId).then(setMenu).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); }, [load]);
  const categories = [...new Set(menu.map(m => m.category))];
  const save = async e => {
    e.preventDefault(); setErr('');
    try { const body = { ...form, price: Number(form.price), prepMinutes: Number(form.prepMinutes || 0) }; form._id ? await api.updateMenuItem(form._id, body) : await api.createMenuItem({ ...body, outlet: outletId }); setForm(null); load(); } catch (x) { setErr(x.message); }
  };
  const toggle = m => api.updateMenuItem(m._id, { available: !m.available }).then(load).catch(e => setErr(e.message));
  const remove = m => window.confirm(`Remove ${m.name} from the menu?`) && api.deleteMenuItem(m._id).then(load).catch(e => setErr(e.message));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm text-slate-500">{menu.length} dishes · tap “Available” to mark a dish finished for the day</p>{canManage && <button type="button" onClick={() => setForm({ name: '', category: categories[0] || 'Mains', price: '', icon: '🍛', station: 'kitchen', prepMinutes: 15, available: true, description: '' })} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white"><Plus size={14} />Add dish</button>}</div>
      {err && <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">⚠ {err}</p>}
      {categories.map(c => (
        <div key={c}>
          <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-400">{c}</h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {menu.filter(m => m.category === c).map(m => (
              <div key={m._id} className={`flex items-center gap-3 rounded-2xl border bg-white p-3 shadow-sm ${m.available ? 'border-slate-100' : 'border-dashed border-slate-200 opacity-60'}`}>
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-orange-50 text-2xl">{m.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-slate-800">{m.name}</p>
                  <p className="text-xs text-slate-500">{money(m.price)} · {m.station === 'bar' ? 'Bar' : 'Kitchen'} · ~{m.prepMinutes} min</p>
                </div>
                {canManage && <>
                  <button type="button" onClick={() => toggle(m)} className={`rounded-full px-2.5 py-1 text-[10px] font-black ${m.available ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{m.available ? 'Available' : 'Finished'}</button>
                  <button type="button" aria-label={`Edit ${m.name}`} onClick={() => setForm({ ...m })} className="text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
                  <button type="button" aria-label={`Remove ${m.name}`} onClick={() => remove(m)} className="text-slate-300 hover:text-rose-500"><Trash2 size={14} /></button>
                </>}
              </div>
            ))}
          </div>
        </div>
      ))}
      {!menu.length && <p className="rounded-2xl border border-dashed bg-white p-10 text-center text-sm text-slate-400"><BookOpen className="mx-auto mb-2 text-slate-300" />No dishes yet. Add your first dish.</p>}
      {form && (
        <Modal title={form._id ? 'Edit dish' : 'Add dish'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3 text-xs font-bold text-slate-500">
            <div className="flex flex-wrap gap-1">{EMOJI.map(e => <button key={e} type="button" onClick={() => setForm({ ...form, icon: e })} className={`grid h-9 w-9 place-items-center rounded-lg text-xl ${form.icon === e ? 'bg-rose-100 ring-2 ring-rose-400' : 'bg-slate-50'}`}>{e}</button>)}</div>
            <label className="block">Dish name<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">Category<input required list="menu-categories" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /><datalist id="menu-categories">{[...new Set([...categories, 'Starters', 'Mains', 'Local dishes', 'Grills', 'Sides', 'Drinks', 'Desserts'])].map(c => <option key={c} value={c} />)}</datalist></label>
              <label className="block">Price before VAT (GH₵)<input required type="number" min="0" step="0.01" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
              <label className="block">Prepared at<select value={form.station} onChange={e => setForm({ ...form, station: e.target.value })} className="mt-1 w-full rounded-xl border bg-white p-2.5 text-sm text-slate-800"><option value="kitchen">Kitchen</option><option value="bar">Bar</option></select></label>
              <label className="block">Usual prep time (min)<input type="number" min="0" value={form.prepMinutes} onChange={e => setForm({ ...form, prepMinutes: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
            </div>
            <label className="block">Description<input value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.available !== false} onChange={e => setForm({ ...form, available: e.target.checked })} />Available to order</label>
            {err && <p className="text-rose-600">⚠ {err}</p>}
            <button className="w-full rounded-xl bg-rose-600 py-3 text-sm font-black text-white">Save dish</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

// ─── Table manager ───
function TableManager({ outletId, canManage }) {
  const [tables, setTables] = useState([]);
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.restaurantTables(outletId).then(setTables).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); }, [load]);
  const save = async e => {
    e.preventDefault(); setErr('');
    try { const body = { name: form.name, seats: Number(form.seats), area: form.area }; form._id ? await api.updateTable(form._id, body) : await api.createTable({ ...body, outlet: outletId }); setForm(null); load(); } catch (x) { setErr(x.message); }
  };
  const remove = t => window.confirm(`Remove ${t.name}?`) && api.deleteTable(t._id).then(load).catch(e => setErr(e.message));
  const next = `T${tables.length + 1}`;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="text-sm text-slate-500">{tables.length} tables · {tables.reduce((s, t) => s + t.seats, 0)} seats</p>{canManage && <button type="button" onClick={() => setForm({ name: next, seats: 4, area: tables.at(-1)?.area || 'Main hall' })} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white"><Plus size={14} />Add table</button>}</div>
      {err && <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">⚠ {err}</p>}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-6">
        {tables.map(t => (
          <div key={t._id} className="rounded-2xl border border-slate-100 bg-white p-3 shadow-sm">
            <p className="text-xl font-black text-slate-800">{t.name}</p>
            <p className="text-xs text-slate-500">{t.seats} seats · {t.area}</p>
            {canManage && <div className="mt-2 flex gap-2"><button type="button" onClick={() => setForm({ ...t })} className="text-xs font-bold text-blue-600">Edit</button><button type="button" onClick={() => remove(t)} className="text-xs font-bold text-rose-600">Remove</button></div>}
          </div>
        ))}
      </div>
      {form && (
        <Modal title={form._id ? `Edit ${form.name}` : 'Add table'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-3 text-xs font-bold text-slate-500">
            <label className="block">Table name or number<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">Seats<input required type="number" min="1" value={form.seats} onChange={e => setForm({ ...form, seats: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /></label>
              <label className="block">Area<input list="table-areas" value={form.area} onChange={e => setForm({ ...form, area: e.target.value })} className="mt-1 w-full rounded-xl border p-2.5 text-sm text-slate-800" /><datalist id="table-areas">{[...new Set([...tables.map(t => t.area), 'Main hall', 'Terrace', 'VIP', 'Bar'])].map(a => <option key={a} value={a} />)}</datalist></label>
            </div>
            {err && <p className="text-rose-600">⚠ {err}</p>}
            <button className="w-full rounded-xl bg-rose-600 py-3 text-sm font-black text-white">Save table</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

// ─── Today ───
function Today({ summary: s }) {
  const hours = useMemo(() => (s?.hours || []).filter((h, i, all) => h.total > 0 || (i >= 6 && i <= 23 && all.some(x => x.total))).map(h => ({ ...h, label: `${String(h.hour).padStart(2, '0')}:00` })), [s]);
  if (!s) return <p className="p-10 text-center text-sm text-slate-400">Loading…</p>;
  const methods = Object.entries(s.byMethod || {});
  const totalPaid = methods.reduce((a, [, v]) => a + v, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[['Takings today', money(s.revenue), 'from-orange-500 to-rose-600', true], ['Bills paid', s.bills], ['Average bill', money(s.averageBill)], ['Open orders', s.openOrders], ['Average prep', s.averagePrepMinutes == null ? '—' : `${Math.round(s.averagePrepMinutes)} min`], ['Cancelled', s.cancelled]].map(([k, v, g, hero]) => (
          <div key={k} className={`rounded-2xl p-4 shadow-sm ${hero ? `bg-gradient-to-br ${g} text-white` : 'border border-slate-100 bg-white'}`}>
            <p className={`text-[11px] font-bold uppercase tracking-widest ${hero ? 'text-orange-100' : 'text-slate-400'}`}>{k}</p>
            <p className={`mt-1 text-xl font-black tabular-nums ${hero ? '' : 'text-slate-900'}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm xl:col-span-2">
          <h3 className="mb-3 text-sm font-black text-slate-800">Takings by hour</h3>
          {hours.length ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={hours}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f7" /><XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} /><Tooltip formatter={v => money(v)} /><Bar dataKey="total" name="Takings" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={30} /></BarChart>
            </ResponsiveContainer>
          ) : <p className="py-16 text-center text-xs text-slate-400">No bills paid yet today.</p>}
        </div>
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-black text-slate-800">Best sellers today</h3>
            <ol className="space-y-1.5 text-sm">{(s.topDishes || []).map((d, i) => <li key={d.name} className="flex justify-between gap-2"><span className="truncate"><b className="text-rose-500">{i + 1}.</b> {d.name} <span className="text-xs text-slate-400">×{d.qty}</span></span><b className="tabular-nums">{money(d.value)}</b></li>)}</ol>
            {!s.topDishes?.length && <p className="text-xs text-slate-400">Nothing sold yet.</p>}
          </div>
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-black text-slate-800">Paid by</h3>
            {methods.map(([m, v]) => <div key={m} className="mb-1.5"><div className="flex justify-between text-xs"><span>{m}</span><b>{money(v)}</b></div><div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-rose-500" style={{ width: `${totalPaid ? (v / totalPaid) * 100 : 0}%` }} /></div></div>)}
            {!methods.length && <p className="text-xs text-slate-400">No payments yet.</p>}
            <p className="mt-3 text-xs text-slate-500">{(s.byType || []).map(t => `${TYPE_LABEL[t.type]} ${t.orders}`).join(' · ')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
