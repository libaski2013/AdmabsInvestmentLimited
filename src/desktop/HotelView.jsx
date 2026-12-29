import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Cell } from 'recharts';
import {
  BedDouble, ConciergeBell, CalendarRange, Sparkles, Settings2, BarChart3, Plus, Trash2, Check, Printer, Pencil,
  LogIn, LogOut, Wallet, Banknote, Smartphone, CreditCard, Landmark, ChevronLeft, ChevronRight, Search, Users, Phone,
  Wrench, Brush, Eye, Ban, Undo2, Moon, Receipt, Clock,
} from 'lucide-react';
import { api } from '../api.js';
import CompanyLetterhead from '../documents/CompanyLetterhead.jsx';
import { printCompanyDocument } from '../documents/print.js';
import { Modal, ReceiptQr } from './shared.jsx';

export const HOTEL_SECTIONS = ['Front Desk', 'Reservations', 'Housekeeping', 'Rooms & Rates', 'Today'];
export const HOTEL_ICONS = { 'Front Desk': ConciergeBell, Reservations: CalendarRange, Housekeeping: Sparkles, 'Rooms & Rates': Settings2, Today: BarChart3 };
const VAT = 0.15;
const MANAGERS = ['super_admin', 'ceo', 'gm', 'branch', 'sub_manager'];
const DAY = 864e5;
const PAY = [
  { id: 'Cash', icon: Banknote, tone: 'bg-emerald-600' }, { id: 'Mobile Money', icon: Smartphone, tone: 'bg-amber-500' },
  { id: 'Card', icon: CreditCard, tone: 'bg-violet-600' }, { id: 'Bank Transfer', icon: Landmark, tone: 'bg-blue-600' },
];
const SOURCES = { walk_in: 'Walk-in', phone: 'Phone', online: 'Online', agent: 'Agent', corporate: 'Corporate' };
const ID_TYPES = ['Ghana Card', 'Passport', "Driver's licence", 'Voter ID', 'Other'];
const CHARGE_KINDS = { restaurant: '🍽️ Restaurant', bar: '🍹 Bar', laundry: '🧺 Laundry', minibar: '🧃 Minibar', transport: '🚕 Transport', damage: '⚠️ Damage', other: '➕ Other' };
const STATUS = {
  reserved: ['Reserved', 'bg-sky-100 text-sky-700'], checked_in: ['In house', 'bg-indigo-100 text-indigo-700'], checking_out: ['Checking out', 'bg-amber-100 text-amber-700'],
  checked_out: ['Checked out', 'bg-slate-100 text-slate-600'], cancelled: ['Cancelled', 'bg-rose-100 text-rose-600'], no_show: ['No-show', 'bg-rose-100 text-rose-600'],
};
// Room tile colours by live state.
const ROOM_STATE = {
  vacant: { label: 'Vacant', tile: 'border-emerald-200 bg-emerald-50', dot: 'bg-emerald-500', text: 'text-emerald-800' },
  dirty: { label: 'Vacant · dirty', tile: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500', text: 'text-amber-800' },
  occupied: { label: 'Occupied', tile: 'border-indigo-300 bg-gradient-to-br from-indigo-500 to-violet-600 text-white', dot: 'bg-white', text: 'text-white' },
  arriving: { label: 'Arriving', tile: 'border-sky-300 bg-sky-50', dot: 'bg-sky-500', text: 'text-sky-800' },
  departing: { label: 'Due out', tile: 'border-rose-300 bg-gradient-to-br from-rose-500 to-pink-600 text-white', dot: 'bg-white', text: 'text-white' },
  out_of_order: { label: 'Out of order', tile: 'border-slate-300 bg-slate-100', dot: 'bg-slate-500', text: 'text-slate-600' },
};
const HK = {
  clean: { label: 'Clean', icon: Check, tone: 'bg-emerald-500' }, dirty: { label: 'Dirty', icon: Brush, tone: 'bg-amber-500' },
  cleaning: { label: 'Cleaning', icon: Sparkles, tone: 'bg-sky-500' }, inspect: { label: 'Inspect', icon: Eye, tone: 'bg-violet-500' },
  out_of_order: { label: 'Out of order', icon: Wrench, tone: 'bg-slate-500' },
};

const money = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const ymd = d => new Date(d).toISOString().slice(0, 10);
const todayYmd = () => ymd(new Date());
const addDays = (s, n) => ymd(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY));
const nights = (a, b) => Math.round((new Date(`${ymd(b)}T00:00:00Z`) - new Date(`${ymd(a)}T00:00:00Z`)) / DAY);
const fmtDay = d => new Date(d).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const roomState = r => (r.state === 'vacant' && r.housekeeping !== 'clean' && r.housekeeping !== 'inspect' ? 'dirty' : r.state);
const input = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

function Field({ label, children, className = '' }) {
  return <label className={`block text-xs font-bold text-slate-500 ${className}`}>{label}<div className="mt-1">{children}</div></label>;
}
const Err = ({ children }) => (children ? <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">⚠ {children}</p> : null);
const Chip = ({ status }) => { const [l, c] = STATUS[status] || [status, 'bg-slate-100']; return <span className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${c}`}>{l}</span>; };

export default function HotelView({ user, section = HOTEL_SECTIONS[0], onSection }) {
  const [outlets, setOutlets] = useState(null);
  const [outletId, setOutletId] = useState(() => localStorage.getItem('admabs_hotel_outlet') || '');
  const [summary, setSummary] = useState(null);
  const [err, setErr] = useState('');
  const canManage = MANAGERS.includes(user?.role) || user?.permissions?.includes('hotel.manage');

  useEffect(() => {
    api.hotelOutlets().then(list => { setOutlets(list); setOutletId(id => (list.some(o => o._id === id) ? id : list[0]?._id || '')); }).catch(e => { setErr(e.message); setOutlets([]); });
  }, []);
  useEffect(() => { if (outletId) localStorage.setItem('admabs_hotel_outlet', outletId); }, [outletId]);
  const loadSummary = useCallback(() => { if (outletId) api.hotelSummary(outletId).then(setSummary).catch(() => {}); }, [outletId]);
  useEffect(() => { loadSummary(); const t = setInterval(loadSummary, 30000); return () => clearInterval(t); }, [loadSummary]);

  if (outlets === null) return <p className="p-10 text-center text-sm text-slate-400">Loading guest house…</p>;
  if (!outlets.length) {
    return (
      <div className="rounded-2xl border border-dashed border-indigo-300 bg-indigo-50 p-10 text-center">
        <BedDouble className="mx-auto text-indigo-500" size={40} />
        <h2 className="mt-3 text-lg font-black text-indigo-900">No guest house outlet yet</h2>
        <p className="mt-1 text-sm text-indigo-800">The Super Admin can add one in Company &amp; Branches: tick <b>hotel</b> on a branch (for example Ajamesu), or add an outlet of type <b>hotel</b>.</p>
        {err && <p className="mt-2 text-xs text-rose-600">{err}</p>}
      </div>
    );
  }
  const outlet = outlets.find(o => o._id === outletId);
  const props = { outletId, outlet, user, canManage, onChanged: loadSummary };
  const s = summary;

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-amber-300/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-sky-300/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/20 backdrop-blur"><BedDouble size={24} /></span>
            <div>
              <h2 className="text-2xl font-black leading-tight">Guest House</h2>
              <p className="text-sm text-indigo-100">{outlet?.name}{outlet?.branch?.name ? ` · ${outlet.branch.name}` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[['Occupancy', s ? `${Math.round(s.occupancy)}%` : '—'], ['In house', s ? `${s.occupied}/${s.sellable}` : '—'], ['Arrivals', s?.arrivals ?? '—'], ['Due out', s?.departures ?? '—'], ['Today', money(s?.revenueToday)]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-white/15 px-3 py-1.5 text-right leading-tight"><p className="text-sm font-black tabular-nums">{v}</p><p className="text-[10px] font-bold uppercase tracking-wide text-indigo-100">{k}</p></div>
            ))}
            {outlets.length > 1 && (
              <select aria-label="Guest house outlet" value={outletId} onChange={e => setOutletId(e.target.value)} className="rounded-xl border-0 bg-white/15 px-3 py-2 text-sm font-bold text-white outline-none [&>option]:text-slate-900">
                {outlets.map(o => <option key={o._id} value={o._id}>{o.name}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Guest house sections">
          {HOTEL_SECTIONS.filter(x => canManage || x !== 'Rooms & Rates').map(x => {
            const Icon = HOTEL_ICONS[x];
            return <button key={x} type="button" role="tab" aria-selected={section === x} onClick={() => onSection?.(x)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${section === x ? 'bg-white text-indigo-700 shadow' : 'bg-white/15 text-white hover:bg-white/25'}`}><Icon size={13} />{x}</button>;
          })}
        </div>
      </section>
      {section === 'Reservations' ? <Reservations {...props} />
        : section === 'Housekeeping' ? <Housekeeping {...props} />
          : section === 'Rooms & Rates' ? <RoomsRates {...props} />
            : section === 'Today' ? <Today summary={s} />
              : <FrontDesk {...props} />}
    </div>
  );
}

// ─── Front desk: live room board, arrivals and departures ───
function FrontDesk({ outletId, outlet, canManage, onChanged }) {
  const [rooms, setRooms] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [filter, setFilter] = useState('all');
  const [newBooking, setNewBooking] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => Promise.all([api.hotelRooms(outletId), api.hotelBookings(outletId)]).then(([r, b]) => { setRooms(r); setBookings(b); }).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  const changed = () => { load(); onChanged?.(); };

  const counts = useMemo(() => rooms.reduce((acc, r) => { const st = roomState(r); acc[st] = (acc[st] || 0) + 1; return acc; }, {}), [rooms]);
  const shown = rooms.filter(r => filter === 'all' || roomState(r) === filter);
  const floors = [...new Set(shown.map(r => r.floor || 'Ground'))];
  const today = todayYmd();
  const arrivals = bookings.filter(b => b.status === 'reserved' && ymd(b.checkIn) <= today);
  const departures = bookings.filter(b => b.status === 'checked_in' && ymd(b.checkOut) <= today);
  const upcoming = bookings.filter(b => b.status === 'reserved' && ymd(b.checkIn) > today).slice(0, 6);
  const clickRoom = r => {
    if (r.current) setOpenId(r.current._id);
    else if (r.arriving) setOpenId(r.arriving._id);
    else if (r.state !== 'out_of_order') setNewBooking({ room: r._id, walkIn: true });
  };

  if (!rooms.length) {
    return (
      <div className="rounded-2xl border border-dashed border-indigo-200 bg-white p-10 text-center">
        <BedDouble className="mx-auto text-indigo-400" size={36} />
        <p className="mt-2 font-black text-slate-800">No rooms set up yet</p>
        <p className="text-sm text-slate-500">{canManage ? 'Open Rooms & Rates to add room types and rooms.' : 'Ask a manager to add the rooms in Rooms & Rates.'}</p>
        <Err>{err}</Err>
      </div>
    );
  }
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[['all', 'All rooms', rooms.length], ...Object.entries(ROOM_STATE).map(([k, v]) => [k, v.label, counts[k] || 0])].map(([k, l, n]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${filter === k ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'}`}>
                {k !== 'all' && <span className={`h-2 w-2 rounded-full ${ROOM_STATE[k].dot === 'bg-white' ? (k === 'occupied' ? 'bg-indigo-500' : 'bg-rose-500') : ROOM_STATE[k].dot}`} />}{l} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setNewBooking({ walkIn: false })} className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-black text-indigo-700"><CalendarRange size={14} />New reservation</button>
            <button type="button" onClick={() => setNewBooking({ walkIn: true })} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white shadow"><LogIn size={14} />Walk-in check-in</button>
          </div>
        </div>
        <Err>{err}</Err>
        {floors.map(floor => (
          <div key={floor}>
            <p className="mb-2 text-[11px] font-black uppercase tracking-widest text-slate-400">{floor} floor</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {shown.filter(r => (r.floor || 'Ground') === floor).map(r => {
                const st = ROOM_STATE[roomState(r)];
                const guest = r.current || r.arriving;
                const left = r.current ? nights(today, r.current.checkOut) : null;
                return (
                  <button key={r._id} type="button" data-testid={`room-${r.number}`} onClick={() => clickRoom(r)} className={`relative overflow-hidden rounded-2xl border p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${st.tile}`}>
                    <div className="flex items-start justify-between">
                      <div>
                        <p className={`text-2xl font-black leading-none ${st.text}`}>{r.number}</p>
                        <p className={`mt-1 text-[11px] font-bold ${r.current ? 'text-white/80' : 'text-slate-500'}`}>{r.roomType?.name}</p>
                      </div>
                      <span className="flex items-center gap-1 text-[10px] font-black uppercase"><span className={`h-2 w-2 rounded-full ${st.dot}`} /><span className={st.text}>{st.label}</span></span>
                    </div>
                    {guest ? (
                      <div className="mt-3">
                        <p className={`truncate text-sm font-black ${r.current ? 'text-white' : 'text-slate-800'}`}>{guest.guestName}</p>
                        <p className={`text-[11px] ${r.current ? 'text-white/80' : 'text-slate-500'}`}>
                          {r.current ? (left > 0 ? `${left} night${left === 1 ? '' : 's'} left · out ${fmtDay(r.current.checkOut)}` : 'Check-out today') : `Arriving ${fmtDay(guest.checkIn)}`}
                        </p>
                      </div>
                    ) : (
                      <div className="mt-3">
                        <p className="text-sm font-black text-slate-700 whitespace-nowrap">{money(r.roomType?.rate)}<span className="text-[10px] font-bold text-slate-400"> /night</span></p>
                        <p className="text-[11px] text-slate-500">{r.state === 'out_of_order' ? r.housekeepingNote || 'Not for sale' : `Housekeeping: ${HK[r.housekeeping]?.label}`}</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <aside className="space-y-3">
        <DeskList title="Arrivals" tone="text-sky-700" icon={LogIn} empty="No arrivals due" items={arrivals} onOpen={setOpenId} detail={b => `Room ${b.roomNumber} · ${b.folio.plannedNights} night${b.folio.plannedNights === 1 ? '' : 's'}${ymd(b.checkIn) < today ? ' · late' : ''}`} />
        <DeskList title="Due out today" tone="text-rose-700" icon={LogOut} empty="No departures due" items={departures} onOpen={setOpenId} detail={b => `Room ${b.roomNumber} · balance ${money(b.folio.balance)}`} />
        <DeskList title="Coming up" tone="text-indigo-700" icon={CalendarRange} empty="No upcoming reservations" items={upcoming} onOpen={setOpenId} detail={b => `Room ${b.roomNumber} · ${fmtDay(b.checkIn)} → ${fmtDay(b.checkOut)}`} />
      </aside>
      {newBooking && <BookingModal outletId={outletId} preset={newBooking} canManage={canManage} onClose={() => setNewBooking(null)} onSaved={b => { setNewBooking(null); changed(); setOpenId(b._id); }} />}
      {openId && <FolioModal id={openId} outletName={outlet?.name} outletId={outletId} canManage={canManage} onClose={() => setOpenId(null)} onChanged={changed} />}
    </div>
  );
}

function DeskList({ title, icon: Icon, tone, items, empty, detail, onOpen }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
      <h3 className={`mb-2 flex items-center gap-1.5 text-sm font-black ${tone}`}><Icon size={15} />{title}<span className="ml-auto rounded-full bg-slate-100 px-2 text-xs text-slate-600">{items.length}</span></h3>
      <div className="space-y-1.5">
        {items.map(b => (
          <button key={b._id} type="button" onClick={() => onOpen(b._id)} className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-slate-50">
            <span className="min-w-0"><span className="block truncate text-sm font-bold text-slate-800">{b.guestName}</span><span className="block text-[11px] text-slate-500">{detail(b)}</span></span>
            <ChevronRight size={14} className="text-slate-300" />
          </button>
        ))}
        {!items.length && <p className="text-xs text-slate-400">{empty}</p>}
      </div>
    </div>
  );
}

// ─── New booking / walk-in ───
function BookingModal({ outletId, preset = {}, canManage, onClose, onSaved }) {
  const walkIn = !!preset.walkIn;
  const [f, setF] = useState({
    checkIn: preset.checkIn || todayYmd(), checkOut: addDays(preset.checkIn || todayYmd(), 1), room: preset.room || '',
    guestName: '', guestPhone: '', guestEmail: '', idType: 'Ghana Card', idNumber: '', nationality: 'Ghanaian',
    adults: 1, children: 0, source: walkIn ? 'walk_in' : 'phone', notes: '', rate: '', depositAmount: '', depositMethod: 'Cash',
  });
  const [free, setFree] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const checkIn = walkIn ? todayYmd() : f.checkIn;
  const n = Math.max(0, nights(checkIn, f.checkOut));
  useEffect(() => {
    if (n < 1) { setFree([]); return; }
    api.roomAvailability(outletId, checkIn, f.checkOut).then(list => { setFree(list); }).catch(e => setErr(e.message));
  }, [outletId, checkIn, f.checkOut, n]);
  const room = free?.find(r => r._id === f.room);
  const rate = f.rate !== '' ? Number(f.rate) : room?.roomType?.rate || 0;
  const estimate = r2(n * rate * (1 + VAT));
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const body = {
        outlet: outletId, room: f.room, checkOut: f.checkOut, ...(walkIn ? { checkInNow: true } : { checkIn: f.checkIn }),
        guestName: f.guestName, guestPhone: f.guestPhone, guestEmail: f.guestEmail, idType: f.idType, idNumber: f.idNumber, nationality: f.nationality,
        adults: Number(f.adults), children: Number(f.children), source: f.source, notes: f.notes,
        ...(f.rate !== '' ? { rate: Number(f.rate) } : {}),
        ...(Number(f.depositAmount) > 0 ? { deposit: { method: f.depositMethod, amount: Number(f.depositAmount) } } : {}),
      };
      onSaved(await api.createBooking(body));
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={walkIn ? 'Walk-in check-in' : 'New reservation'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {walkIn ? <Field label="Check-in"><div className={`${input} bg-slate-50`}>Today · {fmtDay(new Date())}</div></Field>
            : <Field label="Check-in"><input type="date" min={todayYmd()} required value={f.checkIn} onChange={e => { set('checkIn', e.target.value); if (e.target.value >= f.checkOut) set('checkOut', addDays(e.target.value, 1)); }} className={input} /></Field>}
          <Field label="Check-out"><input type="date" min={addDays(checkIn, 1)} required value={f.checkOut} onChange={e => set('checkOut', e.target.value)} className={input} /></Field>
          <Field label="Nights"><div className={`${input} bg-indigo-50 font-black text-indigo-700`}><Moon size={13} className="mr-1 inline" />{n}</div></Field>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold text-slate-500">Room {free && <span className="font-normal text-slate-400">· {free.length} free for these dates</span>}</p>
          <div className="grid max-h-44 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
            {(free || []).map(r => {
              const ready = walkIn ? ['clean', 'inspect'].includes(r.housekeeping) : true;
              return (
                <button key={r._id} type="button" disabled={!ready} onClick={() => set('room', r._id)} title={ready ? '' : `Room is ${r.housekeeping}`} className={`rounded-xl border p-2 text-left disabled:cursor-not-allowed disabled:opacity-40 ${f.room === r._id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white hover:border-indigo-300'}`}>
                  <p className="text-base font-black leading-none">{r.number}</p>
                  <p className={`mt-0.5 truncate text-[10px] font-bold ${f.room === r._id ? 'text-indigo-100' : 'text-slate-500'}`}>{r.roomType?.name}</p>
                  <p className="whitespace-nowrap text-[11px] font-black">{money(r.roomType?.rate)}</p>
                </button>
              );
            })}
            {free && !free.length && <p className="col-span-full text-xs text-rose-600">No rooms are free for these dates.</p>}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Guest name"><input required value={f.guestName} onChange={e => set('guestName', e.target.value)} className={input} placeholder="Full name" /></Field>
          <Field label="Phone"><input value={f.guestPhone} onChange={e => set('guestPhone', e.target.value)} className={input} placeholder="024…" /></Field>
          <Field label="ID type"><select value={f.idType} onChange={e => set('idType', e.target.value)} className={input}>{ID_TYPES.map(t => <option key={t}>{t}</option>)}</select></Field>
          <Field label="ID number"><input value={f.idNumber} onChange={e => set('idNumber', e.target.value)} className={input} placeholder="GHA-…" /></Field>
          <Field label="Email"><input type="email" value={f.guestEmail} onChange={e => set('guestEmail', e.target.value)} className={input} /></Field>
          <Field label="Nationality"><input value={f.nationality} onChange={e => set('nationality', e.target.value)} className={input} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Adults"><input type="number" min="1" value={f.adults} onChange={e => set('adults', e.target.value)} className={input} /></Field>
          <Field label="Children"><input type="number" min="0" value={f.children} onChange={e => set('children', e.target.value)} className={input} /></Field>
          <Field label="Booked via"><select value={f.source} onChange={e => set('source', e.target.value)} className={input}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          {canManage && <Field label="Rate / night (optional)"><input type="number" min="0" step="0.01" value={f.rate} onChange={e => set('rate', e.target.value)} placeholder={room ? String(room.roomType.rate) : 'Standard'} className={input} /></Field>}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr]">
          <Field label="Deposit (GH₵)"><input type="number" min="0" step="0.01" value={f.depositAmount} onChange={e => set('depositAmount', e.target.value)} className={input} placeholder="0.00" /></Field>
          <Field label="Paid by"><select value={f.depositMethod} onChange={e => set('depositMethod', e.target.value)} className={input}>{PAY.map(p => <option key={p.id}>{p.id}</option>)}</select></Field>
          <Field label="Notes"><input value={f.notes} onChange={e => set('notes', e.target.value)} className={input} placeholder="Late arrival, extra bed…" /></Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-indigo-50 to-violet-50 px-4 py-3">
          <div className="text-xs text-slate-600">{n} night{n === 1 ? '' : 's'} × {money(rate)} + VAT 15%<p className="text-xl font-black text-indigo-800">{money(estimate)}</p></div>
          <button disabled={busy || !f.room || n < 1} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-black text-white shadow disabled:opacity-40">{walkIn ? <LogIn size={16} /> : <Check size={16} />}{busy ? 'Saving…' : walkIn ? 'Check guest in' : 'Confirm reservation'}</button>
        </div>
        <Err>{err}</Err>
      </form>
    </Modal>
  );
}

// ─── Guest folio: details, charges, deposits and all actions ───
function FolioModal({ id, outletId, outletName, canManage, onClose, onChanged }) {
  const [b, setB] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState(null); // charge | payment | stay | cancel | noshow | checkout
  const [receipt, setReceipt] = useState(null);
  const load = useCallback(() => api.hotelBooking(id).then(setB).catch(e => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn, after) => {
    setBusy(true); setErr('');
    try { const res = await fn(); await load(); onChanged?.(); setPanel(null); after?.(res); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  if (receipt) return <HotelReceipt data={receipt} outletName={outletName} onClose={() => { setReceipt(null); onClose(); }} />;
  if (!b) return <Modal title="Guest folio" onClose={onClose}><p className="p-6 text-center text-sm text-slate-400">{err || 'Loading…'}</p></Modal>;
  const fo = b.folio;
  const inHouse = b.status === 'checked_in';
  const reserved = b.status === 'reserved';
  const charges = (b.charges || []).filter(c => !c.voided);
  const held = (b.payments || []).filter(p => !p.refunded);

  return (
    <Modal wide title={`${b.guestName} · Room ${b.roomNumber}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 p-4 text-white">
          <div>
            <div className="flex items-center gap-2"><Chip status={b.status} /><span className="text-[11px] text-indigo-100">{b.number}</span></div>
            <p className="mt-2 text-lg font-black">{fmtDay(b.checkIn)} → {fmtDay(b.checkOut)} <span className="text-sm font-bold text-indigo-100">· {fo.plannedNights} night{fo.plannedNights === 1 ? '' : 's'} planned</span></p>
            <p className="text-xs text-indigo-100">{b.roomTypeName} · {money(b.rate)}/night · {b.adults} adult{b.adults === 1 ? '' : 's'}{b.children ? `, ${b.children} child${b.children === 1 ? '' : 'ren'}` : ''} · {SOURCES[b.source]}</p>
            <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-indigo-100">{b.guestPhone && <span><Phone size={11} className="inline" /> {b.guestPhone}</span>}{b.idNumber && <span>{b.idType}: {b.idNumber}</span>}{b.notes && <span>📝 {b.notes}</span>}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-100">{b.status === 'checked_out' ? 'Billed' : 'Balance'}</p>
            <p className="text-2xl font-black tabular-nums">{money(b.status === 'checked_out' ? b.total : fo.balance)}</p>
            {b.invoiceNumber && <p className="text-[11px] text-indigo-100">{b.invoiceNumber}</p>}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-100 p-3">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-slate-400"><Receipt size={13} />Folio</h4>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between"><span>Room · {fo.nights} night{fo.nights === 1 ? '' : 's'} × {money(b.rate)}{inHouse ? ' (to date)' : ''}</span><b className="tabular-nums">{money(fo.room)}</b></div>
              {charges.map(c => (
                <div key={c._id} className="group/charge flex items-center justify-between gap-2">
                  <span>{CHARGE_KINDS[c.kind]?.split(' ')[0]} {c.description}{c.qty > 1 ? ` ×${c.qty}` : ''}</span>
                  <span className="flex items-center gap-1.5"><b className="tabular-nums">{money(c.amount * c.qty)}</b>{inHouse && <button type="button" aria-label={`Remove ${c.description}`} onClick={() => { const reason = window.prompt('Why remove this charge?'); if (reason) run(() => api.voidFolioCharge(b._id, c._id, reason)); }} className="text-slate-300 hover:text-rose-500"><Trash2 size={12} /></button>}</span>
                </div>
              ))}
              <div className="flex justify-between border-t pt-1 text-slate-500"><span>VAT 15%</span><span className="tabular-nums">{money(fo.tax)}</span></div>
              <div className="flex justify-between font-black"><span>Total</span><span className="tabular-nums">{money(fo.total)}</span></div>
              <div className="flex justify-between text-emerald-700"><span>Paid (deposits)</span><span className="tabular-nums">−{money(fo.paid)}</span></div>
              <div className="flex justify-between rounded-lg bg-indigo-50 px-2 py-1 font-black text-indigo-800"><span>Balance due</span><span className="tabular-nums">{money(fo.balance)}</span></div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-100 p-3">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-slate-400"><Wallet size={13} />Payments received</h4>
            <div className="space-y-1 text-xs">
              {(b.payments || []).map(p => (
                <div key={p._id} className={`flex items-center justify-between gap-2 ${p.refunded ? 'text-slate-400 line-through' : ''}`}>
                  <span>{p.method}{p.reference ? ` · ${p.reference}` : ''} <span className="text-slate-400">{new Date(p.at).toLocaleDateString('en-GH')}</span></span>
                  <span className="flex items-center gap-1.5"><b className="tabular-nums">{money(p.amount)}</b>{canManage && !p.refunded && (reserved || inHouse) && <button type="button" title="Refund" aria-label="Refund deposit" onClick={() => { const reason = window.prompt('Reason for refunding this deposit?'); if (reason) run(() => api.refundBookingPayment(b._id, p._id, reason)); }} className="text-slate-300 hover:text-rose-500"><Undo2 size={12} /></button>}</span>
                </div>
              ))}
              {!b.payments?.length && <p className="text-slate-400">No deposit taken.</p>}
            </div>
            {b.cancelReason && <p className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">Reason: {b.cancelReason}</p>}
          </div>
        </div>

        {panel === 'charge' && <ChargeForm busy={busy} onCancel={() => setPanel(null)} onSave={body => run(() => api.addFolioCharge(b._id, body))} />}
        {panel === 'payment' && <AmountForm title="Take a deposit / part payment" busy={busy} onCancel={() => setPanel(null)} onSave={body => run(() => api.addBookingPayment(b._id, body))} />}
        {panel === 'stay' && <StayForm booking={b} outletId={outletId} busy={busy} onCancel={() => setPanel(null)} onSave={body => run(() => api.updateBooking(b._id, body))} />}
        {(panel === 'cancel' || panel === 'noshow') && (
          <CloseForm kind={panel} held={held} busy={busy} onCancel={() => setPanel(null)}
            onSave={body => run(() => (panel === 'cancel' ? api.cancelBooking(b._id, body) : api.noShowBooking(b._id, body)), res => { if (res?.sale) setReceipt({ ...res, change: 0 }); })} />
        )}
        {panel === 'checkout' && <CheckoutForm booking={b} busy={busy} onCancel={() => setPanel(null)} onSave={(body, change) => run(() => api.checkOutBooking(b._id, body), res => setReceipt({ ...res, change }))} />}

        <Err>{err}</Err>
        {!panel && (
          <div className="flex flex-wrap gap-2">
            {reserved && <button type="button" disabled={busy || ymd(b.checkOut) <= todayYmd()} onClick={() => run(() => api.checkInBooking(b._id))} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white shadow disabled:opacity-40"><LogIn size={14} />Check in{ymd(b.checkIn) > todayYmd() ? ' early' : ''}</button>}
            {inHouse && <button type="button" onClick={() => setPanel('checkout')} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white shadow"><LogOut size={14} />Check out & bill</button>}
            {inHouse && <button type="button" onClick={() => setPanel('charge')} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-slate-700"><Plus size={14} />Add charge</button>}
            {(reserved || inHouse) && <button type="button" onClick={() => setPanel('payment')} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-slate-700"><Wallet size={14} />Take deposit</button>}
            {(reserved || inHouse) && <button type="button" onClick={() => setPanel('stay')} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-slate-700"><Pencil size={14} />{inHouse ? 'Extend / move room' : 'Change dates / room'}</button>}
            {reserved && ymd(b.checkIn) <= todayYmd() && <button type="button" onClick={() => setPanel('noshow')} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-amber-700"><Clock size={14} />No-show</button>}
            {reserved && <button type="button" onClick={() => setPanel('cancel')} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-rose-600"><Ban size={14} />Cancel booking</button>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function PanelBox({ title, children }) {
  return <div className="space-y-3 rounded-2xl border-2 border-indigo-100 bg-indigo-50/40 p-4"><p className="text-sm font-black text-indigo-900">{title}</p>{children}</div>;
}
function PanelButtons({ busy, onCancel, label, disabled, tone = 'bg-indigo-600' }) {
  return <div className="flex justify-end gap-2"><button type="button" onClick={onCancel} className="rounded-xl border bg-white px-4 py-2 text-xs font-bold text-slate-600">Back</button><button disabled={busy || disabled} className={`rounded-xl px-4 py-2 text-xs font-black text-white disabled:opacity-40 ${tone}`}>{busy ? 'Saving…' : label}</button></div>;
}

function ChargeForm({ busy, onCancel, onSave }) {
  const [f, setF] = useState({ kind: 'restaurant', description: '', amount: '', qty: 1 });
  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ ...f, amount: Number(f.amount), qty: Number(f.qty) }); }}>
      <PanelBox title="Add a charge to the room bill">
        <div className="flex flex-wrap gap-1.5">{Object.entries(CHARGE_KINDS).map(([k, v]) => <button key={k} type="button" onClick={() => setF(x => ({ ...x, kind: k, description: x.description || v.split(' ').slice(1).join(' ') }))} className={`rounded-full px-3 py-1 text-xs font-bold ${f.kind === k ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600'}`}>{v}</button>)}</div>
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr_80px]">
          <input required aria-label="Charge description" value={f.description} onChange={e => setF(x => ({ ...x, description: e.target.value }))} placeholder="Description" className={input} />
          <input required aria-label="Charge amount" type="number" min="0.01" step="0.01" value={f.amount} onChange={e => setF(x => ({ ...x, amount: e.target.value }))} placeholder="Amount (before VAT)" className={input} />
          <input aria-label="Charge quantity" type="number" min="1" value={f.qty} onChange={e => setF(x => ({ ...x, qty: e.target.value }))} className={input} />
        </div>
        <PanelButtons busy={busy} onCancel={onCancel} label="Add to bill" />
      </PanelBox>
    </form>
  );
}

function AmountForm({ title, busy, onCancel, onSave }) {
  const [method, setMethod] = useState('Cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ method, amount: Number(amount), reference }); }}>
      <PanelBox title={title}>
        <div className="grid grid-cols-4 gap-1.5">{PAY.map(p => <button key={p.id} type="button" onClick={() => setMethod(p.id)} className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-bold ${method === p.id ? `${p.tone} text-white` : 'bg-white text-slate-600'}`}><p.icon size={14} />{p.id === 'Mobile Money' ? 'MoMo' : p.id === 'Bank Transfer' ? 'Bank' : p.id}</button>)}</div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input required aria-label="Amount received" type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Amount received" className={input} />
          <input aria-label="Reference" value={reference} onChange={e => setReference(e.target.value)} placeholder="Reference (MoMo ID, receipt…)" className={input} />
        </div>
        <PanelButtons busy={busy} onCancel={onCancel} label="Record payment" tone="bg-emerald-600" />
      </PanelBox>
    </form>
  );
}

function StayForm({ booking, outletId, busy, onCancel, onSave }) {
  const inHouse = booking.status === 'checked_in';
  const [checkIn, setCheckIn] = useState(ymd(booking.checkIn));
  const [checkOut, setCheckOut] = useState(ymd(booking.checkOut));
  const [room, setRoom] = useState(String(booking.room));
  const [free, setFree] = useState([]);
  const from = inHouse ? todayYmd() : checkIn;
  useEffect(() => { if (checkOut > from) api.roomAvailability(outletId, from, checkOut).then(setFree).catch(() => setFree([])); }, [outletId, from, checkOut]);
  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ ...(inHouse ? {} : { checkIn }), checkOut, ...(room !== String(booking.room) ? { room } : {}) }); }}>
      <PanelBox title={inHouse ? 'Extend the stay or move the guest' : 'Change the reservation'}>
        <div className="grid gap-2 sm:grid-cols-3">
          {!inHouse && <Field label="Check-in"><input type="date" min={todayYmd()} value={checkIn} onChange={e => setCheckIn(e.target.value)} className={input} /></Field>}
          <Field label="Check-out"><input type="date" min={addDays(inHouse ? ymd(booking.checkIn) : checkIn, 1)} value={checkOut} onChange={e => setCheckOut(e.target.value)} className={input} /></Field>
          <Field label="Room"><select value={room} onChange={e => setRoom(e.target.value)} className={input}>
            <option value={String(booking.room)}>Keep room {booking.roomNumber}</option>
            {free.filter(r => r._id !== String(booking.room)).map(r => <option key={r._id} value={r._id}>Room {r.number} · {r.roomType?.name} · {money(r.roomType?.rate)}</option>)}
          </select></Field>
        </div>
        {room !== String(booking.room) && <p className="text-xs text-amber-700">Moving changes the nightly rate to the new room's rate.{inHouse ? ' The old room is sent to housekeeping.' : ''}</p>}
        <PanelButtons busy={busy} onCancel={onCancel} label="Save changes" />
      </PanelBox>
    </form>
  );
}

function CloseForm({ kind, held, busy, onCancel, onSave }) {
  const [reason, setReason] = useState('');
  const [keepDeposit, setKeepDeposit] = useState(false);
  const deposit = r2(held.reduce((s, p) => s + p.amount, 0));
  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ reason, keepDeposit }); }}>
      <PanelBox title={kind === 'cancel' ? 'Cancel this reservation' : 'Mark as no-show'}>
        <input required={kind === 'cancel'} aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason" className={input} />
        {deposit > 0 && (
          <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
            <input type="checkbox" checked={keepDeposit} onChange={e => setKeepDeposit(e.target.checked)} className="mt-0.5" />
            <span>Keep the {money(deposit)} deposit as a {kind === 'cancel' ? 'cancellation' : 'no-show'} fee. (To give it back instead, a manager refunds it from the payments list first.)</span>
          </label>
        )}
        <PanelButtons busy={busy} onCancel={onCancel} label={kind === 'cancel' ? 'Cancel booking' : 'Mark no-show'} tone="bg-rose-600" disabled={deposit > 0 && !keepDeposit} />
      </PanelBox>
    </form>
  );
}

function CheckoutForm({ booking, busy, onCancel, onSave }) {
  const [discount, setDiscount] = useState('');
  const [lines, setLines] = useState([{ method: 'Cash', amount: '' }]);
  const [tendered, setTendered] = useState('');
  const fo = booking.folio;
  const sub = r2(Math.max(0, fo.gross - Number(discount || 0)));
  const total = r2(sub + r2(sub * VAT));
  const due = r2(total - fo.paid);
  const split = lines.length > 1;
  const payments = due <= 0 ? [] : split ? lines.map(l => ({ method: l.method, amount: r2(l.amount) })) : [{ method: lines[0].method, amount: due }];
  const remaining = r2(due - payments.reduce((s, p) => s + p.amount, 0));
  const change = !split && lines[0].method === 'Cash' && Number(tendered) > due ? r2(Number(tendered) - due) : 0;
  const leavingEarly = ymd(booking.checkOut) > todayYmd();
  return (
    <form onSubmit={e => { e.preventDefault(); onSave({ discount: Number(discount || 0), payments }, change); }}>
      <PanelBox title={`Check out · ${fo.nights} night${fo.nights === 1 ? '' : 's'}`}>
        {leavingEarly && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Leaving before {fmtDay(booking.checkOut)}: only the {fo.nights} night{fo.nights === 1 ? '' : 's'} stayed are billed.</p>}
        <label className="flex items-center justify-between text-xs font-bold text-slate-500">Discount (GH₵, before VAT)<input type="number" min="0" step="0.01" value={discount} onChange={e => setDiscount(e.target.value)} className="w-32 rounded-lg border px-2 py-1 text-right" /></label>
        <div className="flex items-end justify-between rounded-xl bg-white px-3 py-2"><span className="text-xs text-slate-500">Bill {money(total)} − deposits {money(fo.paid)}</span><span className="text-2xl font-black text-indigo-700 tabular-nums">{money(Math.max(0, due))}</span></div>
        {due < 0 && <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">Deposits are more than the bill by {money(-due)}. A manager must refund the difference first.</p>}
        {due > 0 && lines.map((l, idx) => (
          <div key={idx} className="space-y-1.5 rounded-xl border bg-white p-2.5">
            <div className="grid grid-cols-4 gap-1.5">{PAY.map(p => <button key={p.id} type="button" onClick={() => setLines(ls => ls.map((x, j) => (j === idx ? { ...x, method: p.id } : x)))} className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-bold ${l.method === p.id ? `${p.tone} text-white` : 'bg-slate-100 text-slate-600'}`}><p.icon size={14} />{p.id === 'Mobile Money' ? 'MoMo' : p.id === 'Bank Transfer' ? 'Bank' : p.id}</button>)}</div>
            {split && <div className="flex items-center gap-2"><input type="number" min="0" step="0.01" aria-label={`Amount ${idx + 1}`} value={l.amount} onChange={e => setLines(ls => ls.map((x, j) => (j === idx ? { ...x, amount: e.target.value } : x)))} placeholder="Amount" className="flex-1 rounded-lg border px-2 py-1.5 text-right" /><button type="button" aria-label="Remove payment" onClick={() => setLines(ls => ls.filter((_, j) => j !== idx))} className="text-slate-400"><Trash2 size={14} /></button></div>}
          </div>
        ))}
        {due > 0 && <button type="button" onClick={() => setLines(ls => [...ls.map(x => ({ ...x, amount: x.amount || (ls.length === 1 ? String(due) : '') })), { method: 'Mobile Money', amount: '' }])} className="text-xs font-bold text-indigo-600">+ Split between payment types</button>}
        {split && due > 0 && <p className={`text-xs font-bold ${Math.abs(remaining) < 0.01 ? 'text-emerald-700' : 'text-amber-700'}`}>{Math.abs(remaining) < 0.01 ? 'Payments match the balance' : remaining > 0 ? `${money(remaining)} still to allocate` : `${money(-remaining)} too much`}</p>}
        {!split && due > 0 && lines[0].method === 'Cash' && <label className="flex items-center justify-between text-xs font-bold text-slate-500">Cash received<input type="number" min="0" step="0.01" value={tendered} onChange={e => setTendered(e.target.value)} placeholder={due.toFixed(2)} className="w-32 rounded-lg border px-2 py-1 text-right" /></label>}
        {change > 0 && <p className="flex justify-between font-black text-emerald-700"><span>Change</span><span>{money(change)}</span></p>}
        <PanelButtons busy={busy} onCancel={onCancel} tone="bg-rose-600" label={due > 0 ? `Receive ${money(due)} & check out` : 'Check out'}
          disabled={due < 0 || (split && Math.abs(remaining) >= 0.01) || (!split && due > 0 && lines[0].method === 'Cash' && tendered && Number(tendered) < due)} />
      </PanelBox>
    </form>
  );
}

function HotelReceipt({ data, outletName, onClose }) {
  const [site, setSite] = useState({});
  useEffect(() => { api.siteContent().then(setSite).catch(() => {}); }, []);
  const { sale, booking } = data;
  return (
    <Modal title={booking.status === 'checked_out' ? 'Guest checked out' : 'Fee received'} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl bg-emerald-50 p-4 text-center">
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-500"><Check size={22} className="text-white" /></div>
          <p className="font-black text-emerald-800">{sale.invoiceNumber}</p>
          {data.change > 0 && <p className="mt-1 text-2xl font-black text-emerald-700">Change {money(data.change)}</p>}
          {booking.status === 'checked_out' && <p className="mt-1 text-xs text-emerald-700">Room {booking.roomNumber} has been sent to housekeeping.</p>}
        </div>
        <div className="hotel-receipt space-y-1 rounded-xl border border-dashed bg-slate-50 p-4 font-mono text-xs">
          <CompanyLetterhead site={site} title="GUEST HOUSE RECEIPT" compact />
          <div className="flex justify-between"><span>Receipt</span><b>{sale.invoiceNumber}</b></div>
          <div className="flex justify-between"><span>Date</span><span>{new Date(sale.createdAt).toLocaleString('en-GH', { timeZone: 'Africa/Accra' })}</span></div>
          <div className="flex justify-between"><span>Guest</span><span>{booking.guestName}</span></div>
          <div className="flex justify-between"><span>{outletName}</span><span>Room {booking.roomNumber}</span></div>
          <div className="flex justify-between"><span>Stay</span><span>{fmtDay(booking.checkIn)} → {fmtDay(booking.checkOut)}</span></div>
          <div className="my-1 border-t border-dashed" />
          {sale.items.map((i, j) => <div key={j} className="flex justify-between gap-2"><span>{i.name}{i.qty > 1 ? ` ×${i.qty}` : ''}</span><span className="whitespace-nowrap">{money(i.price * i.qty)}</span></div>)}
          <div className="my-1 border-t border-dashed" />
          {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(sale.discount)}</span></div>}
          <div className="flex justify-between"><span>VAT 15%</span><span>{money(sale.tax)}</span></div>
          <div className="flex justify-between font-black"><span>TOTAL</span><span>{money(sale.total)}</span></div>
          {sale.payments.map((p, j) => <div key={j} className="flex justify-between"><span>{p.method}</span><span>{money(p.amount)}</span></div>)}
          <p className="pt-2 text-center">Thank you for staying with us!</p>
          <ReceiptQr reference={sale.invoiceNumber} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printCompanyDocument(document.querySelector('.hotel-receipt'), { site, title: 'Guest house receipt', receipt: true })} className="flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold text-slate-600"><Printer size={13} />Print</button>
          <button type="button" onClick={onClose} className="rounded-xl bg-indigo-600 py-2.5 text-xs font-black text-white">Done</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Reservations: 14-day room calendar plus searchable list ───
function Reservations({ outletId, outlet, canManage, onChanged }) {
  const [start, setStart] = useState(() => addDays(todayYmd(), -1));
  const [rooms, setRooms] = useState([]);
  const [range, setRange] = useState([]);
  const [list, setList] = useState([]);
  const [view, setView] = useState('active');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [newBooking, setNewBooking] = useState(null);
  const [err, setErr] = useState('');
  const DAYS = 14;
  const end = addDays(start, DAYS);
  const load = useCallback(() => Promise.all([api.hotelRooms(outletId), api.hotelBookings(outletId, { view: 'range', from: start, to: end })]).then(([r, b]) => { setRooms(r); setRange(b); }).catch(e => setErr(e.message)), [outletId, start, end]);
  const loadList = useCallback(() => api.hotelBookings(outletId, { view, ...(q ? { q } : {}) }).then(setList).catch(e => setErr(e.message)), [outletId, view, q]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setTimeout(loadList, 250); return () => clearTimeout(t); }, [loadList]);
  const changed = () => { load(); loadList(); onChanged?.(); };
  const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
  const today = todayYmd();
  const barTone = { reserved: 'bg-sky-500', checked_in: 'bg-indigo-600', checking_out: 'bg-amber-500', checked_out: 'bg-slate-400' };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-slate-800"><CalendarRange size={16} className="text-indigo-600" />Room calendar</h3>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Previous week" onClick={() => setStart(s => addDays(s, -7))} className="rounded-lg border p-1.5"><ChevronLeft size={14} /></button>
            <button type="button" onClick={() => setStart(addDays(todayYmd(), -1))} className="rounded-lg border px-3 py-1 text-xs font-bold">Today</button>
            <button type="button" aria-label="Next week" onClick={() => setStart(s => addDays(s, 7))} className="rounded-lg border p-1.5"><ChevronRight size={14} /></button>
            <button type="button" onClick={() => setNewBooking({ walkIn: false })} className="ml-2 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-black text-white"><Plus size={14} />New reservation</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="grid" style={{ gridTemplateColumns: `90px repeat(${DAYS}, minmax(0,1fr))` }}>
              <div />
              {days.map(d => {
                const dt = new Date(`${d}T00:00:00Z`);
                return <div key={d} className={`border-l px-1 pb-1 text-center text-[10px] font-bold ${d === today ? 'text-indigo-700' : 'text-slate-400'}`}><p>{dt.toLocaleDateString('en-GH', { weekday: 'short', timeZone: 'UTC' })}</p><p className={`text-sm font-black ${d === today ? 'mx-auto w-7 rounded-full bg-indigo-600 text-white' : 'text-slate-700'}`}>{dt.getUTCDate()}</p></div>;
              })}
            </div>
            {rooms.map(r => (
              <div key={r._id} className="relative grid h-11 border-t" style={{ gridTemplateColumns: `90px repeat(${DAYS}, minmax(0,1fr))` }}>
                <div className="flex flex-col justify-center pr-2"><p className="text-sm font-black text-slate-800">{r.number}</p><p className="truncate text-[10px] text-slate-400">{r.roomType?.name}</p></div>
                {days.map(d => (
                  <button key={d} type="button" aria-label={`Book room ${r.number} on ${d}`} disabled={d < today || r.housekeeping === 'out_of_order'} onClick={() => setNewBooking({ walkIn: false, room: r._id, checkIn: d })}
                    className={`border-l ${d === today ? 'bg-indigo-50/60' : ''} ${r.housekeeping === 'out_of_order' ? 'bg-[repeating-linear-gradient(45deg,#f1f5f9,#f1f5f9_6px,#e2e8f0_6px,#e2e8f0_12px)]' : 'hover:bg-indigo-50'}`} />
                ))}
                {range.filter(b => String(b.room) === r._id).map(b => {
                  const s0 = Math.max(0, nights(start, b.checkIn));
                  const e0 = Math.min(DAYS, nights(start, b.checkOut));
                  if (e0 <= 0 || s0 >= DAYS) return null;
                  return (
                    <button key={b._id} type="button" onClick={() => setOpenId(b._id)} title={`${b.guestName} · ${fmtDay(b.checkIn)} → ${fmtDay(b.checkOut)}`}
                      className={`absolute top-1.5 bottom-1.5 z-10 truncate rounded-lg px-2 text-left text-[11px] font-bold text-white shadow ${barTone[b.status] || 'bg-slate-400'}`}
                      style={{ left: `calc(90px + (100% - 90px) * ${s0} / ${DAYS} + 2px)`, width: `calc((100% - 90px) * ${e0 - s0} / ${DAYS} - 4px)` }}>
                      {b.guestName}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">{[['bg-sky-500', 'Reserved'], ['bg-indigo-600', 'In house'], ['bg-slate-400', 'Checked out']].map(([c, l]) => <span key={l} className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded ${c}`} />{l}</span>)}<span>· Click an empty day to book that room.</span></div>
        <Err>{err}</Err>
      </div>

      <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">{[['active', 'Current & upcoming'], ['history', 'Past 90 days']].map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`rounded-full px-3 py-1 text-xs font-bold ${view === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{l}</button>)}</div>
          <label className="relative"><Search size={14} className="absolute left-3 top-2.5 text-slate-400" /><input aria-label="Search bookings" value={q} onChange={e => setQ(e.target.value)} placeholder="Guest, phone, room or booking no." className={`${input} w-72 pl-8`} /></label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-400"><th className="py-2">Guest</th><th>Room</th><th>Stay</th><th>Nights</th><th>Via</th><th>Status</th><th className="text-right">Total</th><th className="text-right">Balance</th></tr></thead>
            <tbody>
              {list.map(b => (
                <tr key={b._id} onClick={() => setOpenId(b._id)} className="cursor-pointer border-t hover:bg-indigo-50/40">
                  <td className="py-2"><p className="font-bold text-slate-800">{b.guestName}</p><p className="text-[11px] text-slate-400">{b.guestPhone || b.number}</p></td>
                  <td className="font-black">{b.roomNumber}<span className="ml-1 text-[11px] font-normal text-slate-400">{b.roomTypeName}</span></td>
                  <td className="whitespace-nowrap text-xs">{fmtDay(b.checkIn)} → {fmtDay(b.checkOut)}</td>
                  <td className="tabular-nums">{b.nights || b.folio.plannedNights}</td>
                  <td className="text-xs">{SOURCES[b.source]}</td>
                  <td><Chip status={b.status} /></td>
                  <td className="whitespace-nowrap text-right tabular-nums">{money(b.total ?? b.folio.total)}</td>
                  <td className="whitespace-nowrap text-right font-bold tabular-nums">{['checked_out', 'cancelled', 'no_show'].includes(b.status) ? '—' : money(b.folio.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <p className="py-8 text-center text-xs text-slate-400">No bookings found.</p>}
        </div>
      </div>
      {newBooking && <BookingModal outletId={outletId} preset={newBooking} canManage={canManage} onClose={() => setNewBooking(null)} onSaved={b => { setNewBooking(null); changed(); setOpenId(b._id); }} />}
      {openId && <FolioModal id={openId} outletId={outletId} outletName={outlet?.name} canManage={canManage} onClose={() => setOpenId(null)} onChanged={changed} />}
    </div>
  );
}

// ─── Housekeeping board ───
function Housekeeping({ outletId, onChanged }) {
  const [rooms, setRooms] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.hotelRooms(outletId).then(setRooms).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  const set = async (room, status) => {
    let note;
    if (status === 'out_of_order') { note = window.prompt(`Why is room ${room.number} out of order?`); if (!note) return; }
    setBusy(room._id); setErr('');
    try { await api.setHousekeeping(room._id, status, note); await load(); onChanged?.(); } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  const NEXT = { dirty: ['cleaning', 'clean'], cleaning: ['inspect', 'clean'], inspect: ['clean', 'dirty'], clean: ['dirty'], out_of_order: ['dirty'] };
  const order = ['dirty', 'cleaning', 'inspect', 'out_of_order', 'clean'];
  const sorted = [...rooms].sort((a, b) => order.indexOf(a.housekeeping) - order.indexOf(b.housekeeping));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {order.map(k => { const h = HK[k]; const n = rooms.filter(r => r.housekeeping === k).length; return (
          <div key={k} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white p-3 shadow-sm"><span className={`grid h-10 w-10 place-items-center rounded-xl text-white ${h.tone}`}><h.icon size={18} /></span><div><p className="text-xl font-black tabular-nums text-slate-900">{n}</p><p className="text-[11px] font-bold text-slate-500">{h.label}</p></div></div>
        ); })}
      </div>
      <Err>{err}</Err>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {sorted.map(r => {
          const h = HK[r.housekeeping];
          const guest = r.current;
          return (
            <div key={r._id} data-testid={`hk-${r.number}`} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between">
                <div><p className="text-2xl font-black text-slate-900">{r.number}</p><p className="text-[11px] text-slate-500">{r.roomType?.name} · {r.floor} floor</p></div>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black text-white ${h.tone}`}><h.icon size={12} />{h.label}</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">{guest ? <><Users size={11} className="inline" /> Guest in room · out {fmtDay(guest.checkOut)}</> : r.arriving ? `Guest arriving ${fmtDay(r.arriving.checkIn)}` : 'Vacant'}{r.housekeepingNote ? ` · ${r.housekeepingNote}` : ''}</p>
              {r.housekeepingAt && <p className="text-[10px] text-slate-400">Updated {new Date(r.housekeepingAt).toLocaleString('en-GH', { timeZone: 'Africa/Accra', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}{r.housekeepingBy?.name ? ` by ${r.housekeepingBy.name}` : ''}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(NEXT[r.housekeeping] || []).map(s => { const t = HK[s]; return <button key={s} type="button" disabled={busy === r._id} onClick={() => set(r, s)} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-black text-white disabled:opacity-40 ${t.tone}`}><t.icon size={12} />{s === 'clean' && r.housekeeping === 'out_of_order' ? 'Back in service' : `Mark ${t.label.toLowerCase()}`}</button>; })}
                {r.housekeeping !== 'out_of_order' && !guest && <button type="button" disabled={busy === r._id} onClick={() => set(r, 'out_of_order')} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold text-slate-500"><Wrench size={12} />Out of order</button>}
              </div>
            </div>
          );
        })}
      </div>
      {!rooms.length && <p className="py-10 text-center text-sm text-slate-400">No rooms yet.</p>}
    </div>
  );
}

// ─── Rooms & rates (managers) ───
function RoomsRates({ outletId, canManage }) {
  const [types, setTypes] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [typeForm, setTypeForm] = useState(null);
  const [roomForm, setRoomForm] = useState({ numbers: '', roomType: '', floor: 'Ground' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([api.roomTypes(outletId), api.hotelRooms(outletId)]).then(([t, r]) => { setTypes(t); setRooms(r); setRoomForm(f => ({ ...f, roomType: f.roomType || t[0]?._id || '' })); }).catch(e => setErr(e.message)), [outletId]);
  useEffect(() => { load(); }, [load]);
  const act = async fn => { setBusy(true); setErr(''); try { await fn(); await load(); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  // "101-105, 201" → 101,102,103,104,105,201
  const expand = text => String(text).split(',').map(s => s.trim()).filter(Boolean).flatMap(part => {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (!m) return [part];
    const [a, b] = [Number(m[1]), Number(m[2])];
    return b >= a && b - a < 100 ? Array.from({ length: b - a + 1 }, (_, i) => String(a + i)) : [part];
  });
  const addRooms = async e => {
    e.preventDefault();
    const numbers = expand(roomForm.numbers);
    if (await act(async () => { for (const number of numbers) await api.createRoom({ outlet: outletId, number, roomType: roomForm.roomType, floor: roomForm.floor }); })) setRoomForm(f => ({ ...f, numbers: '' }));
  };
  const saveType = async e => {
    e.preventDefault();
    const body = { ...typeForm, rate: Number(typeForm.rate), capacity: Number(typeForm.capacity), amenities: String(typeForm.amenities || '').split(',').map(s => s.trim()).filter(Boolean) };
    if (await act(() => (typeForm._id ? api.updateRoomType(typeForm._id, body) : api.createRoomType({ ...body, outlet: outletId })))) setTypeForm(null);
  };
  if (!canManage) return <p className="p-10 text-center text-sm text-slate-400">Only managers can change rooms and rates.</p>;
  const COLORS = ['#6366F1', '#8B5CF6', '#EC4899', '#F59E0B', '#10B981', '#0EA5E9', '#EF4444', '#64748B'];
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between"><h3 className="text-sm font-black text-slate-800">Room types & nightly rates</h3><button type="button" onClick={() => setTypeForm({ name: '', rate: '', capacity: 2, amenities: 'Air conditioning, Wi-Fi, TV, Hot water', description: '', color: COLORS[types.length % COLORS.length] })} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-black text-white"><Plus size={14} />Room type</button></div>
        <p className="text-[11px] text-slate-400">Rates are before VAT; 15% VAT is added to the guest's bill.</p>
        {typeForm && (
          <form onSubmit={saveType} className="space-y-2 rounded-xl border-2 border-indigo-100 bg-indigo-50/40 p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Name"><input required value={typeForm.name} onChange={e => setTypeForm(f => ({ ...f, name: e.target.value }))} placeholder="Deluxe" className={input} /></Field>
              <Field label="Rate / night (GH₵)"><input required type="number" min="0" step="0.01" value={typeForm.rate} onChange={e => setTypeForm(f => ({ ...f, rate: e.target.value }))} className={input} /></Field>
              <Field label="Sleeps"><input type="number" min="1" value={typeForm.capacity} onChange={e => setTypeForm(f => ({ ...f, capacity: e.target.value }))} className={input} /></Field>
            </div>
            <Field label="Amenities (comma separated)"><input value={Array.isArray(typeForm.amenities) ? typeForm.amenities.join(', ') : typeForm.amenities} onChange={e => setTypeForm(f => ({ ...f, amenities: e.target.value }))} className={input} /></Field>
            <div className="flex items-center gap-1.5">{COLORS.map(c => <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setTypeForm(f => ({ ...f, color: c }))} className={`h-6 w-6 rounded-full ${typeForm.color === c ? 'ring-2 ring-offset-2 ring-slate-700' : ''}`} style={{ background: c }} />)}</div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setTypeForm(null)} className="rounded-xl border bg-white px-3 py-1.5 text-xs font-bold">Cancel</button><button disabled={busy} className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-black text-white">Save</button></div>
          </form>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {types.map(t => (
            <div key={t._id} className="relative overflow-hidden rounded-2xl border border-slate-100 p-3">
              <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: t.color }} />
              <div className="flex items-start justify-between pl-2">
                <div><p className="font-black text-slate-800">{t.name}</p><p className="text-lg font-black whitespace-nowrap" style={{ color: t.color }}>{money(t.rate)}<span className="text-[10px] text-slate-400"> /night</span></p></div>
                <div className="flex gap-1"><button type="button" aria-label={`Edit ${t.name}`} onClick={() => setTypeForm({ ...t })} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><Pencil size={13} /></button><button type="button" aria-label={`Delete ${t.name}`} onClick={() => window.confirm(`Remove room type ${t.name}?`) && act(() => api.deleteRoomType(t._id))} className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500"><Trash2 size={13} /></button></div>
              </div>
              <p className="pl-2 text-[11px] text-slate-500"><Users size={11} className="inline" /> Sleeps {t.capacity} · {rooms.filter(r => r.roomType?._id === t._id).length} rooms</p>
              {!!t.amenities?.length && <p className="mt-1 pl-2 text-[11px] text-slate-400">{t.amenities.join(' · ')}</p>}
            </div>
          ))}
        </div>
        {!types.length && !typeForm && <p className="text-xs text-slate-400">Start by adding a room type such as Standard, Deluxe or Suite.</p>}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-black text-slate-800">Rooms <span className="font-normal text-slate-400">· {rooms.length}</span></h3>
        <form onSubmit={addRooms} className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
          <input required aria-label="Room numbers" value={roomForm.numbers} onChange={e => setRoomForm(f => ({ ...f, numbers: e.target.value }))} placeholder="Room no. or 101-108, 201" className={input} />
          <select aria-label="Room type" required value={roomForm.roomType} onChange={e => setRoomForm(f => ({ ...f, roomType: e.target.value }))} className={input}>{types.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}</select>
          <input aria-label="Floor" value={roomForm.floor} onChange={e => setRoomForm(f => ({ ...f, floor: e.target.value }))} placeholder="Floor" className={input} />
          <button disabled={busy || !types.length} className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40"><Plus size={14} />Add</button>
        </form>
        <Err>{err}</Err>
        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-400"><th className="py-1.5">Room</th><th>Type</th><th>Floor</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rooms.map(r => (
                <tr key={r._id} className="border-t">
                  <td className="py-1.5 font-black">{r.number}</td>
                  <td><select aria-label={`Type of room ${r.number}`} value={r.roomType?._id} onChange={e => act(() => api.updateRoom(r._id, { roomType: e.target.value }))} className="rounded-lg border-0 bg-transparent text-sm">{types.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}</select></td>
                  <td className="text-xs">{r.floor}</td>
                  <td className="text-xs">{ROOM_STATE[roomState(r)]?.label}</td>
                  <td className="text-right"><button type="button" aria-label={`Remove room ${r.number}`} onClick={() => window.confirm(`Remove room ${r.number}?`) && act(() => api.deleteRoom(r._id))} className="rounded-lg p-1 text-slate-300 hover:text-rose-500"><Trash2 size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Today at a glance ───
function Today({ summary: s }) {
  if (!s) return <p className="p-10 text-center text-sm text-slate-400">Loading…</p>;
  const methods = Object.entries(s.byMethod || {});
  const totalPaid = methods.reduce((a, [, v]) => a + v, 0);
  const forecast = (s.forecast || []).map(d => ({ ...d, label: fmtDay(`${d.date}T00:00:00Z`) }));
  const cards = [
    ['Occupancy now', `${Math.round(s.occupancy)}%`, `${s.occupied} of ${s.sellable} rooms`, true],
    ['Guests in house', s.guests, `${s.reservations} upcoming bookings`],
    ['Arrivals today', s.arrivals, s.lateArrivals ? `${s.lateArrivals} late` : 'on time'],
    ['Departures due', s.departures, `${s.checkoutsToday} bills today`],
    ['Takings today', money(s.revenueToday), 'incl. VAT'],
    ['This month', money(s.revenueMonth), `${s.roomNights} room nights`],
    ['Average daily rate', money(s.averageDailyRate), 'per occupied night'],
    ['RevPAR', money(s.revPar), 'room revenue per available room'],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([k, v, sub, hero]) => (
          <div key={k} className={`rounded-2xl p-4 shadow-sm ${hero ? 'bg-gradient-to-br from-indigo-600 to-fuchsia-600 text-white' : 'border border-slate-100 bg-white'}`}>
            <p className={`text-[11px] font-bold uppercase tracking-widest ${hero ? 'text-indigo-100' : 'text-slate-400'}`}>{k}</p>
            <p className={`mt-1 whitespace-nowrap text-xl font-black tabular-nums ${hero ? '' : 'text-slate-900'}`}>{v}</p>
            <p className={`text-[11px] ${hero ? 'text-indigo-100' : 'text-slate-400'}`}>{sub}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm xl:col-span-2">
          <h3 className="mb-3 text-sm font-black text-slate-800">Occupancy — next 14 days</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={forecast}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f7" /><XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={40} unit="%" /><Tooltip formatter={(v, _n, p) => [`${v}% · ${p.payload.booked} rooms`, 'Booked']} />
              <Bar dataKey="occupancy" radius={[6, 6, 0, 0]} maxBarSize={34}>{forecast.map(d => <Cell key={d.date} fill={d.occupancy >= 80 ? '#7C3AED' : d.occupancy >= 50 ? '#6366F1' : '#A5B4FC'} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-black text-slate-800">Housekeeping</h3>
            {Object.entries(HK).map(([k, h]) => <div key={k} className="mb-1.5"><div className="flex justify-between text-xs"><span>{h.label}</span><b>{s.housekeeping?.[k] || 0}</b></div><div className="h-1.5 rounded-full bg-slate-100"><div className={`h-full rounded-full ${h.tone}`} style={{ width: `${s.rooms ? ((s.housekeeping?.[k] || 0) / s.rooms) * 100 : 0}%` }} /></div></div>)}
          </div>
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-black text-slate-800">Paid by today</h3>
            {methods.map(([m, v]) => <div key={m} className="mb-1.5"><div className="flex justify-between text-xs"><span>{m}</span><b>{money(v)}</b></div><div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${totalPaid ? (v / totalPaid) * 100 : 0}%` }} /></div></div>)}
            {!methods.length && <p className="text-xs text-slate-400">No check-outs yet today.</p>}
            <p className="mt-3 text-xs text-slate-500">This month: {(s.sources || []).filter(x => x.stays).map(x => `${SOURCES[x.source]} ${x.stays}`).join(' · ') || 'no stays yet'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
