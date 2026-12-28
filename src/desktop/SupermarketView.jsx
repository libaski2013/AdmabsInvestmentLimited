import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBasket, ScanLine, Search, Plus, Minus, Trash2, Banknote, Smartphone, CreditCard, Landmark,
  Check, Printer, Store, Clock, PlayCircle, StopCircle, PackageX, Sparkles, X,
} from 'lucide-react';
import { api } from '../api.js';
import CompanyLetterhead from '../documents/CompanyLetterhead.jsx';
import { printCompanyDocument } from '../documents/print.js';
import { Modal, CodeScanner, ReceiptQr, matchesSearch } from './shared.jsx';

export const MARKET_CATEGORIES = ['Grocery', 'Beverages', 'Snacks', 'Household', 'Bakery', 'Dairy'];
const CATEGORY_STYLE = {
  All: { icon: '🛒', tone: 'from-emerald-500 to-green-600' },
  Grocery: { icon: '🥫', tone: 'from-orange-400 to-amber-500' },
  Beverages: { icon: '🥤', tone: 'from-sky-400 to-blue-500' },
  Snacks: { icon: '🍪', tone: 'from-yellow-400 to-orange-500' },
  Household: { icon: '🧴', tone: 'from-violet-400 to-purple-500' },
  Bakery: { icon: '🥖', tone: 'from-amber-500 to-orange-600' },
  Dairy: { icon: '🥛', tone: 'from-cyan-400 to-teal-500' },
};
const PAY = [
  { id: 'Cash', icon: Banknote, tone: 'bg-emerald-600' },
  { id: 'Mobile Money', icon: Smartphone, tone: 'bg-amber-500' },
  { id: 'Card', icon: CreditCard, tone: 'bg-violet-600' },
  { id: 'Bank Transfer', icon: Landmark, tone: 'bg-blue-600' },
];
const VAT = 0.15;
const money = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const ghanaHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const MANAGERS = ['super_admin', 'ceo', 'gm', 'branch', 'sub_manager'];

export default function SupermarketView({ user }) {
  const [outlets, setOutlets] = useState([]);
  const [outletId, setOutletId] = useState(() => localStorage.getItem('admabs_mart_outlet') || '');
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [cat, setCat] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [tendered, setTendered] = useState('');
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [scanner, setScanner] = useState(false);
  const [flash, setFlash] = useState('');
  const [site, setSite] = useState({});
  const [shift, setShift] = useState(null);
  const [shiftModal, setShiftModal] = useState('');
  const [shiftValue, setShiftValue] = useState('0');
  const [shiftResult, setShiftResult] = useState(null);
  const [session, setSession] = useState({ count: 0, value: 0 });
  const searchRef = useRef(null);

  const outlet = outlets.find(o => o._id === outletId);
  const isManager = MANAGERS.includes(user?.role);

  useEffect(() => {
    api.siteContent().then(setSite).catch(() => {});
    api.outlets().then(list => {
      const marts = list.filter(o => o.division === 'supermarket');
      setOutlets(marts);
      setOutletId(id => (marts.some(o => o._id === id) ? id : marts[0]?._id || ''));
      if (!marts.length) setLoading(false);
    }).catch(e => { setErr(e.message); setLoading(false); });
  }, []);
  useEffect(() => { if (outletId) localStorage.setItem('admabs_mart_outlet', outletId); }, [outletId]);

  const loadCatalog = () => {
    if (!outletId) return;
    setLoading(true);
    api.products({ outlet: outletId }).then(items => setCatalog(items.filter(p => MARKET_CATEGORIES.includes(p.category))))
      .catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  const loadShift = () => api.workShifts().then(list => setShift(list.find(s => s.status === 'open' && String(s.attendant?._id || s.attendant) === String(user?._id || user?.id) && String(s.outlet?._id || s.outlet) === outletId) || null)).catch(() => {});
  useEffect(() => { setCart([]); loadCatalog(); loadShift(); }, [outletId]);

  const counts = useMemo(() => Object.fromEntries(['All', ...MARKET_CATEGORIES].map(c => [c, c === 'All' ? catalog.length : catalog.filter(p => p.category === c).length])), [catalog]);
  const shown = catalog.filter(p => (cat === 'All' || p.category === cat) && matchesSearch(search, p.name, p.code, p.barcode, p.qrCode, p.attributes?.brand));
  const inCart = id => cart.find(i => i._id === id)?.qty || 0;

  const say = text => { setFlash(text); setTimeout(() => setFlash(''), 2200); };
  // Cart lines keep the product's fields, but `qty` there is the basket quantity;
  // stock on hand always comes from the catalogue.
  const add = p => {
    const stock = catalog.find(x => x._id === p._id)?.qty ?? 0;
    if (inCart(p._id) >= stock) { say(`Only ${stock} ${p.name} in stock`); return; }
    setCart(c => (c.some(i => i._id === p._id) ? c.map(i => (i._id === p._id ? { ...i, qty: i.qty + 1 } : i)) : [...c, { ...p, qty: 1 }]));
  };
  const change = (id, d) => setCart(c => c.map(i => (i._id === id ? { ...i, qty: i.qty + d } : i)).filter(i => i.qty > 0));
  const byCode = code => catalog.find(p => [p.code, p.barcode, p.qrCode].filter(Boolean).some(v => String(v).toLowerCase() === String(code).trim().toLowerCase()));
  const onSearchKey = e => {
    if (e.key !== 'Enter' || !search.trim()) return;
    const exact = byCode(search) || (shown.length === 1 ? shown[0] : null);
    if (exact) { exact.qty > 0 ? add(exact) : say(`${exact.name} is out of stock`); setSearch(''); }
  };

  const gross = r2(cart.reduce((s, i) => s + i.price * i.qty, 0));
  const disc = Math.min(gross, Math.max(0, Number(discount || 0)));
  const sub = r2(gross - disc);
  const vat = r2(sub * VAT);
  const total = r2(sub + vat);
  const changeDue = method === 'Cash' && Number(tendered) >= total ? r2(Number(tendered) - total) : 0;
  const needsShift = !isManager && !shift;

  const charge = async () => {
    if (!cart.length || saving) return;
    if (method === 'Cash' && tendered && Number(tendered) < total) { setErr('Cash received is less than the total'); return; }
    setSaving(true); setErr('');
    const night = ghanaHour() >= 18 || ghanaHour() < 6;
    try {
      const sale = await api.createSale({
        outlet: outletId, discount: disc, paymentMethod: method, payments: [{ method, amount: total }],
        workShift: shift?.workShift || (outlet?.runs24Hours && night ? 'night' : 'day'),
        items: cart.map(i => ({ product: i._id, name: i.name, category: i.category, price: i.price, qty: i.qty })),
      });
      setReceipt({ ...sale, lines: cart, gross, disc, vat, total, method, tendered: Number(tendered) || total, changeDue });
      setSession(s => ({ count: s.count + 1, value: r2(s.value + total) }));
      setCart([]); setDiscount(''); setTendered(''); loadCatalog();
    } catch (e) { setErr(e.message); } finally { setSaving(false); }
  };

  const submitShift = async () => {
    setErr('');
    try {
      if (shiftModal === 'start') await api.startWorkShift({ outlet: outletId, openingFloat: Number(shiftValue || 0) });
      else setShiftResult(await api.closeWorkShift(shift._id, { actualCash: Number(shiftValue || 0) }));
      setShiftModal(''); setShiftValue('0'); loadShift();
    } catch (e) { setErr(e.message); }
  };

  if (!loading && !outlets.length) {
    return (
      <div className="rounded-2xl border border-dashed border-emerald-300 bg-emerald-50 p-10 text-center">
        <Store className="mx-auto text-emerald-500" size={40} />
        <h2 className="mt-3 text-lg font-black text-emerald-900">No supermarket outlet yet</h2>
        <p className="mt-1 text-sm text-emerald-800">Ask the Super Admin to add a Supermarket outlet in Company &amp; Branches, or assign you to one.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-lime-300/25 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/20 backdrop-blur"><ShoppingBasket size={24} /></span>
            <div>
              <h2 className="text-2xl font-black leading-tight">Supermarket</h2>
              <p className="text-sm text-emerald-100">Scan, tap or search to sell · stock updates instantly</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {outlets.length > 1 ? (
              <select aria-label="Supermarket outlet" value={outletId} onChange={e => setOutletId(e.target.value)} className="rounded-xl border-0 bg-white/15 px-3 py-2 text-sm font-bold text-white outline-none [&>option]:text-slate-900">
                {outlets.map(o => <option key={o._id} value={o._id}>{o.name}</option>)}
              </select>
            ) : <span className="rounded-xl bg-white/15 px-3 py-2 text-sm font-bold">{outlet?.name}</span>}
            <div className="rounded-xl bg-white/15 px-3 py-2 text-right text-xs leading-tight">
              <p className="font-black">{session.count} sale{session.count === 1 ? '' : 's'} · {money(session.value)}</p>
              <p className="text-emerald-100">this session</p>
            </div>
          </div>
        </div>
        <div className={`relative mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm ${shift ? 'bg-white/15' : 'bg-black/15'}`}>
          <span className="flex items-center gap-2 font-bold">
            <Clock size={15} />
            {shift ? `${shift.workShift === 'night' ? 'Night' : 'Day'} shift open since ${new Date(shift.startedAt).toLocaleTimeString('en-GH', { timeZone: 'Africa/Accra', hour: '2-digit', minute: '2-digit' })} · float ${money(shift.openingFloat)}` : needsShift ? 'Start your shift before selling' : 'No shift open for you at this outlet'}
          </span>
          {shift
            ? <button type="button" onClick={() => { setShiftModal('close'); setShiftValue(''); }} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-black text-emerald-800"><StopCircle size={14} />Close shift</button>
            : <button type="button" onClick={() => { setShiftModal('start'); setShiftValue('0'); }} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-black text-emerald-800"><PlayCircle size={14} />Start shift</button>}
        </div>
      </section>

      {err && <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><span>⚠ {err}</span><button type="button" aria-label="Dismiss" onClick={() => setErr('')}><X size={14} /></button></div>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Catalogue */}
        <section className="space-y-3">
          <div className="flex gap-2">
            <label className="flex flex-1 items-center gap-2 rounded-xl border-2 border-emerald-200 bg-white px-3 py-2.5 shadow-sm focus-within:border-emerald-500">
              <Search size={16} className="text-emerald-600" />
              <input ref={searchRef} autoFocus aria-label="Search or scan product" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={onSearchKey} placeholder="Scan barcode or type a product name, then Enter" className="flex-1 bg-transparent text-sm outline-none" />
            </label>
            <button type="button" onClick={() => setScanner(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white shadow hover:bg-emerald-700"><ScanLine size={16} />Camera</button>
          </div>
          {flash && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">{flash}</p>}

          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Product categories">
            {['All', ...MARKET_CATEGORIES].map(c => (
              <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={cat === c}
                className={`flex flex-shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${cat === c ? `bg-gradient-to-br ${CATEGORY_STYLE[c].tone} text-white shadow-md` : 'border border-slate-200 bg-white text-slate-600 hover:border-emerald-300'}`}>
                <span className="text-base">{CATEGORY_STYLE[c].icon}</span>{c}<span className={`rounded-full px-1.5 text-[10px] ${cat === c ? 'bg-white/25' : 'bg-slate-100'}`}>{counts[c] || 0}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {shown.map(p => {
              const out = p.qty <= 0, low = !out && p.qty <= (p.reorderLevel ?? 5), qty = inCart(p._id);
              return (
                <button key={p._id} type="button" disabled={out} onClick={() => add(p)}
                  className={`group/tile relative flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition ${out ? 'cursor-not-allowed opacity-50' : 'hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md'} ${qty ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-slate-100'}`}>
                  <div className={`grid h-24 place-items-center bg-gradient-to-br ${CATEGORY_STYLE[p.category]?.tone || 'from-slate-300 to-slate-400'} bg-opacity-10`}>
                    {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-full w-full object-cover" /> : <span className="text-4xl drop-shadow transition group-hover/tile:scale-110">{p.icon && p.icon !== '📦' ? p.icon : CATEGORY_STYLE[p.category]?.icon || '📦'}</span>}
                  </div>
                  {qty > 0 && <span className="absolute right-2 top-2 grid h-7 min-w-7 place-items-center rounded-full bg-emerald-600 px-1.5 text-xs font-black text-white shadow">{qty}</span>}
                  <div className="flex flex-1 flex-col p-3">
                    <p className="line-clamp-2 text-sm font-bold leading-tight text-slate-800">{p.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{p.code}</p>
                    <div className="mt-auto flex items-end justify-between pt-2">
                      <p className="text-base font-black text-emerald-700">{money(p.price)}</p>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${out ? 'bg-rose-100 text-rose-700' : low ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{out ? 'Out' : `${p.qty} left`}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {!shown.length && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
              <PackageX className="mx-auto mb-2 text-slate-300" size={32} />
              {loading ? 'Loading products…' : catalog.length ? 'No product matches that search.' : 'No supermarket products at this outlet yet. Add them in Inventory → Supermarket.'}
            </div>
          )}
        </section>

        {/* Basket */}
        <aside className="flex h-fit flex-col rounded-2xl border border-slate-100 bg-white shadow-lg xl:sticky xl:top-0">
          <div className="flex items-center justify-between border-b border-slate-100 p-4">
            <h3 className="flex items-center gap-2 font-black text-slate-800"><ShoppingBasket size={18} className="text-emerald-600" />Basket</h3>
            {cart.length > 0 && <button type="button" onClick={() => setCart([])} className="text-xs font-bold text-rose-600 hover:underline">Clear</button>}
          </div>
          <div className="max-h-[42vh] flex-1 divide-y divide-slate-50 overflow-y-auto">
            {cart.map(i => (
              <div key={i._id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-2xl">{i.icon && i.icon !== '📦' ? i.icon : CATEGORY_STYLE[i.category]?.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-800">{i.name}</p>
                  <p className="text-xs text-slate-400">{money(i.price)} each</p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  <button type="button" aria-label={`One less ${i.name}`} onClick={() => change(i._id, -1)} className="grid h-7 w-7 place-items-center rounded-md bg-white shadow-sm"><Minus size={13} /></button>
                  <span className="w-7 text-center text-sm font-black tabular-nums">{i.qty}</span>
                  <button type="button" aria-label={`One more ${i.name}`} onClick={() => add(i)} className="grid h-7 w-7 place-items-center rounded-md bg-white shadow-sm"><Plus size={13} /></button>
                </div>
                <p className="w-20 text-right text-sm font-black tabular-nums text-slate-800">{money(i.price * i.qty)}</p>
                <button type="button" aria-label={`Remove ${i.name}`} onClick={() => setCart(c => c.filter(x => x._id !== i._id))} className="text-slate-300 hover:text-rose-500"><Trash2 size={14} /></button>
              </div>
            ))}
            {!cart.length && <p className="px-4 py-12 text-center text-sm text-slate-400"><Sparkles className="mx-auto mb-2 text-emerald-300" />Scan or tap products to start a sale</p>}
          </div>

          <div className="space-y-2 border-t border-slate-100 p-4 text-sm">
            <div className="flex justify-between text-slate-500"><span>Items ({cart.reduce((s, i) => s + i.qty, 0)})</span><span className="tabular-nums">{money(gross)}</span></div>
            <label className="flex items-center justify-between text-slate-500">Discount
              <input type="number" min="0" step="0.01" aria-label="Discount" value={discount} onChange={e => setDiscount(e.target.value)} placeholder="0.00" className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-right tabular-nums" />
            </label>
            <div className="flex justify-between text-slate-500"><span>VAT 15%</span><span className="tabular-nums">{money(vat)}</span></div>
            <div className="flex items-end justify-between rounded-xl bg-emerald-50 px-3 py-2.5"><span className="font-bold text-emerald-900">Total</span><span className="text-2xl font-black tabular-nums text-emerald-700" data-testid="mart-total">{money(total)}</span></div>

            <div className="grid grid-cols-4 gap-1.5 pt-1" role="group" aria-label="Payment method">
              {PAY.map(p => (
                <button key={p.id} type="button" onClick={() => setMethod(p.id)} aria-pressed={method === p.id}
                  className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-bold transition ${method === p.id ? `${p.tone} text-white shadow` : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                  <p.icon size={16} />{p.id === 'Bank Transfer' ? 'Bank' : p.id === 'Mobile Money' ? 'MoMo' : p.id}
                </button>
              ))}
            </div>
            {method === 'Cash' && cart.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-slate-100 p-2.5">
                <label className="flex items-center justify-between text-xs font-bold text-slate-500">Cash received
                  <input type="number" min="0" step="0.01" aria-label="Cash received" value={tendered} onChange={e => setTendered(e.target.value)} placeholder={total.toFixed(2)} className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-right text-sm tabular-nums" />
                </label>
                <div className="flex gap-1">{[...new Set([Math.ceil(total), Math.ceil(total / 10) * 10, Math.ceil(total / 50) * 50, Math.ceil(total / 100) * 100])].slice(0, 4).map(v => <button key={v} type="button" onClick={() => setTendered(String(v))} className="flex-1 rounded-md bg-slate-100 py-1 text-[11px] font-bold text-slate-600 hover:bg-emerald-100">{v}</button>)}</div>
                {changeDue > 0 && <p className="flex justify-between text-sm font-black text-emerald-700"><span>Change</span><span className="tabular-nums">{money(changeDue)}</span></p>}
              </div>
            )}
            <button type="button" onClick={charge} disabled={!cart.length || saving || needsShift}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 py-3.5 text-base font-black text-white shadow-lg transition hover:from-emerald-700 hover:to-green-700 disabled:cursor-not-allowed disabled:opacity-40">
              <Check size={18} />{saving ? 'Saving…' : needsShift ? 'Start your shift first' : `Charge ${money(total)}`}
            </button>
          </div>
        </aside>
      </div>

      {scanner && <CodeScanner title="Scan supermarket product" onClose={() => setScanner(false)} onDetected={code => { setScanner(false); const p = byCode(code); if (!p) say(`No product with code ${code} at this outlet`); else if (p.qty <= 0) say(`${p.name} is out of stock`); else add(p); }} />}

      {shiftModal && (
        <Modal title={shiftModal === 'start' ? 'Start supermarket shift' : 'Close supermarket shift'} onClose={() => setShiftModal('')}>
          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-500">{shiftModal === 'start' ? 'Opening cash float (GH₵)' : 'Cash counted in the drawer (GH₵)'}
              <input autoFocus type="number" min="0" step="0.01" value={shiftValue} onChange={e => setShiftValue(e.target.value)} className="mt-1 w-full rounded-xl border p-2.5 text-lg font-black" />
            </label>
            <button type="button" onClick={submitShift} className="w-full rounded-xl bg-emerald-600 py-3 font-black text-white">{shiftModal === 'start' ? 'Start shift' : 'Close and submit shift'}</button>
          </div>
        </Modal>
      )}
      {shiftResult && (
        <Modal title="Shift submitted" onClose={() => setShiftResult(null)}>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {[['Sales', shiftResult.transactionCount], ['Sales value', money(shiftResult.expectedSales)], ['Expected cash', money(shiftResult.expectedCash)], ['Counted cash', money(shiftResult.actualCash)]].map(([k, v]) => <div key={k} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{k}</p><p className="font-black">{v}</p></div>)}
            <div className={`col-span-2 rounded-xl p-3 font-black ${Math.abs(shiftResult.cashVariance) < 0.01 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>Variance: {money(shiftResult.cashVariance)}</div>
          </div>
        </Modal>
      )}

      {receipt && (
        <Modal title="Sale complete" onClose={() => { setReceipt(null); searchRef.current?.focus(); }}>
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 p-4 text-center">
              <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-500"><Check size={22} className="text-white" /></div>
              <p className="font-black text-emerald-800">{receipt.invoiceNumber}</p>
              {receipt.changeDue > 0 && <p className="mt-1 text-2xl font-black text-emerald-700">Change {money(receipt.changeDue)}</p>}
            </div>
            <div className="mart-receipt space-y-1 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 font-mono text-xs">
              <CompanyLetterhead site={site} title="SALES RECEIPT" compact />
              <div className="flex justify-between"><span>Invoice</span><b>{receipt.invoiceNumber}</b></div>
              <div className="flex justify-between"><span>Date</span><span>{new Date(receipt.createdAt || Date.now()).toLocaleString('en-GH', { timeZone: 'Africa/Accra' })}</span></div>
              <div className="flex justify-between"><span>Outlet</span><span>{outlet?.name}</span></div>
              <div className="my-1 border-t border-dashed" />
              {receipt.lines.map(i => <div key={i._id} className="flex justify-between"><span>{i.name} ×{i.qty}</span><span>{money(i.price * i.qty)}</span></div>)}
              <div className="my-1 border-t border-dashed" />
              <div className="flex justify-between"><span>Subtotal</span><span>{money(receipt.gross)}</span></div>
              {receipt.disc > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(receipt.disc)}</span></div>}
              <div className="flex justify-between"><span>VAT 15%</span><span>{money(receipt.vat)}</span></div>
              <div className="flex justify-between font-black"><span>TOTAL</span><span>{money(receipt.total)}</span></div>
              <div className="flex justify-between"><span>Paid ({receipt.method})</span><span>{money(receipt.tendered)}</span></div>
              {receipt.changeDue > 0 && <div className="flex justify-between"><span>Change</span><span>{money(receipt.changeDue)}</span></div>}
              <ReceiptQr reference={receipt.invoiceNumber} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => printCompanyDocument(document.querySelector('.mart-receipt'), { site, title: 'Sales receipt', receipt: true })} className="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold text-slate-600"><Printer size={13} />Print</button>
              <button type="button" onClick={() => { setReceipt(null); searchRef.current?.focus(); }} className="rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white">Next customer</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
