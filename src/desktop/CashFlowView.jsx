import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ComposedChart, Bar, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer,
} from 'recharts';
import {
  Banknote, Smartphone, CreditCard, Landmark, FileText, Coins, HandCoins, Undo2, Receipt, Wallet,
  TrendingUp, TrendingDown, Maximize2, Minimize2, RefreshCw, Store, Search, ArrowUpDown, Activity, CalendarRange, Clock,
} from 'lucide-react';
import { api } from '../api.js';

// Every way money comes in. Keys match the server's /api/cashflow fields.
export const CASH_METHODS = [
  { key: 'cash', label: 'Cash', icon: Banknote, color: '#10B981', grad: 'from-emerald-500 to-green-600' },
  { key: 'momo', label: 'Mobile Money', icon: Smartphone, color: '#F59E0B', grad: 'from-amber-400 to-orange-500' },
  { key: 'card', label: 'Card / POS', icon: CreditCard, color: '#8B5CF6', grad: 'from-violet-500 to-purple-600' },
  { key: 'bank', label: 'Bank Transfer', icon: Landmark, color: '#3B82F6', grad: 'from-blue-500 to-indigo-600' },
  { key: 'cheque', label: 'Cheque', icon: FileText, color: '#06B6D4', grad: 'from-cyan-500 to-sky-600' },
  { key: 'other', label: 'Other', icon: Coins, color: '#64748B', grad: 'from-slate-500 to-slate-700' },
];
const OTHER_FLOWS = [
  { key: 'credit', label: 'Sold on credit', hint: 'Owed by customers, not yet received', icon: HandCoins, color: '#F43F5E' },
  { key: 'debt', label: 'Debt collected', hint: 'Customer balances paid in this period', icon: Wallet, color: '#14B8A6' },
  { key: 'refunds', label: 'Refunds / returns', hint: 'Money given back', icon: Undo2, color: '#F97316' },
  { key: 'expenses', label: 'Approved expenses', hint: 'Money spent', icon: Receipt, color: '#EF4444' },
];
// What was sold: one card per business line (keys match /api/cashflow `lines`).
export const SALES_LINES = [
  { key: 'fuel', label: 'Fuel', emoji: '⛽', unit: 'L', grad: 'from-red-500 to-rose-600', color: '#E11D48' },
  { key: 'tyres', label: 'Tyres', emoji: '🛞', unit: 'pcs', grad: 'from-slate-700 to-slate-900', color: '#334155' },
  { key: 'rims', label: 'Rims', emoji: '⚙️', unit: 'pcs', grad: 'from-zinc-400 to-slate-600', color: '#71717A' },
  { key: 'batteries', label: 'Batteries', emoji: '🔋', unit: 'pcs', grad: 'from-lime-500 to-green-600', color: '#65A30D' },
  { key: 'lubricants', label: 'Lubricants', emoji: '🛢️', unit: 'pcs', grad: 'from-amber-500 to-yellow-600', color: '#D97706' },
  { key: 'services', label: 'Services', emoji: '🔧', unit: 'jobs', grad: 'from-sky-500 to-blue-600', color: '#0284C7' },
  { key: 'supermarket', label: 'Supermarket', emoji: '🛒', unit: 'items', grad: 'from-emerald-500 to-teal-600', color: '#059669' },
  { key: 'restaurant', label: 'Restaurant', emoji: '🍽️', unit: 'dishes', grad: 'from-orange-500 to-rose-500', color: '#F97316' },
  { key: 'hotel', label: 'Guest House', emoji: '🛏️', unit: 'items', grad: 'from-indigo-500 to-fuchsia-600', color: '#7C3AED' },
];

function SalesLines({ lines = [], compact = false }) {
  const byKey = Object.fromEntries(lines.map(l => [l.key, l]));
  const other = byKey.other;
  const total = lines.reduce((s, l) => s + l.value, 0);
  return (
    <section>
      <div className="mb-2 flex items-end justify-between">
        <h3 className={`text-xs font-black uppercase tracking-widest ${compact ? 'text-cyan-300' : 'text-slate-500'}`}>Sales by business line</h3>
        {!compact && <p className="text-[11px] text-slate-400">Value of goods and services sold, incl. VAT · total {money(total)}{other?.value ? ` (other ${money(other.value)})` : ''}</p>}
      </div>
      <div className={`grid gap-3 ${compact ? 'grid-cols-3 md:grid-cols-5 2xl:grid-cols-9' : 'grid-cols-2 md:grid-cols-3'}`}>
        {SALES_LINES.map(l => {
          const row = byKey[l.key] || { value: 0, qty: 0, sales: 0, previous: 0 };
          if (compact) return (
            <div key={l.key} className="rounded-xl bg-white/10 p-2.5 backdrop-blur" data-testid={`line-${l.key}`}>
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-blue-100"><span>{l.emoji}</span>{l.label}</p>
              <p className="mt-0.5 text-sm font-black tabular-nums">{money(row.value)}</p>
            </div>
          );
          const share = pct(row.value, total);
          return (
            <div key={l.key} className="relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md" data-testid={`line-${l.key}`}>
              <div className={`absolute -right-5 -top-5 grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br ${l.grad} opacity-15`} />
              <div className="flex items-center justify-between">
                <span className={`grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br ${l.grad} text-xl shadow`}>{l.emoji}</span>
                <span className="text-xs font-black tabular-nums" style={{ color: l.color }}>{share.toFixed(1)}%</span>
              </div>
              <p className="mt-3 text-xs font-bold text-slate-500">{l.label}</p>
              <p className="text-lg font-black tabular-nums text-slate-900">{money(row.value)}</p>
              <p className="text-[11px] text-slate-400">{Number(row.qty || 0).toLocaleString('en-GH', { maximumFractionDigits: 1 })} {l.unit} · {Number(row.sales || 0).toLocaleString()} sale{row.sales === 1 ? '' : 's'}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${share}%`, background: l.color }} /></div>
              <div className="mt-2 text-[11px]"><Change now={row.value} before={row.previous} /></div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const PERIODS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'],
  ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom'],
];
const DIVISION_LABEL = { tyres: 'Tyres & Batteries', fuel: 'Fuel', supermarket: 'Supermarket', warehouse: 'Warehouse', head_office: 'Head Office', other: 'Other' };
const DIVISION_COLOR = ['#1E3A8A', '#F59E0B', '#DC2626', '#10B981', '#8B5CF6', '#64748B'];

const money = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const compact = n => {
  const v = Math.abs(Number(n || 0)), s = n < 0 ? '-' : '';
  return v >= 1e6 ? `${s}${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M` : v >= 1e3 ? `${s}${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k` : `${s}${Math.round(v)}`;
};
const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const bucketLabel = (key, bucket) => {
  if (bucket === 'hour') return `${key.slice(11)}:00`;
  if (bucket === 'month') return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;
  if (bucket === 'year') return key;
  const label = `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;
  return bucket === 'week' ? `Wk ${label}` : label;
};
const ghanaDate = d => new Date(d).toLocaleDateString('en-GH', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', year: 'numeric' });
const todayIso = () => new Date().toISOString().slice(0, 10);

function Change({ now, before, invert = false, light = false }) {
  if (!before && !now) return <span className={light ? 'text-white/60' : 'text-slate-400'}>No change</span>;
  if (!before) return <span className={light ? 'text-white/80' : 'text-slate-500'}>New this period</span>;
  const change = ((now - before) / Math.abs(before)) * 100;
  const good = invert ? change <= 0 : change >= 0;
  const Icon = change >= 0 ? TrendingUp : TrendingDown;
  const tone = light ? (good ? 'bg-white/20 text-white' : 'bg-black/20 text-white') : (good ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700');
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${tone}`} title={`Previous period: ${money(before)}`}>
      <Icon size={11} />{change >= 0 ? '+' : ''}{Math.abs(change) >= 1000 ? '999+' : change.toFixed(1)}%
    </span>
  );
}

function GhanaClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="text-right leading-tight">
      <p className="text-2xl font-black tabular-nums tracking-tight">{now.toLocaleTimeString('en-GH', { timeZone: 'Africa/Accra', hour12: false })}</p>
      <p className="text-[11px] font-semibold text-blue-200">{now.toLocaleDateString('en-GH', { timeZone: 'Africa/Accra', weekday: 'long', day: 'numeric', month: 'long' })} · Ghana</p>
    </div>
  );
}

function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter(p => Number(p.value));
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-xl backdrop-blur">
      <p className="mb-1.5 font-black text-slate-800">{label}</p>
      {rows.length ? rows.map(p => (
        <p key={p.dataKey} className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-slate-600"><i className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
          <b className="tabular-nums text-slate-900">{money(p.value)}</b>
        </p>
      )) : <p className="text-slate-400">Nothing recorded</p>}
    </div>
  );
}

function useCashflow(query, autoRefresh) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(() => {
    if (query.period === 'custom' && (!query.from || !query.to)) return;
    const mine = ++seq.current; setLoading(true);
    const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v && v !== 'auto'));
    api.cashflow(params)
      .then(r => { if (mine === seq.current) { setData(r); setError(''); } })
      .catch(e => { if (mine === seq.current) setError(e.message || 'Cash flow could not be loaded.'); })
      .finally(() => { if (mine === seq.current) setLoading(false); });
  }, [query.period, query.from, query.to, query.bucket]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!autoRefresh) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [autoRefresh, load]);
  return { data, loading, error, reload: load };
}

function savedQuery() {
  try { const q = JSON.parse(localStorage.getItem('admabs_cashflow_query') || 'null'); if (q?.period) return q; } catch { /* ignore */ }
  return { period: 'today', from: '', to: '', bucket: 'auto' };
}

export default function CashFlowView() {
  const [query, setQuery] = useState(savedQuery);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [sort, setSort] = useState({ key: 'received', dir: -1 });
  const [search, setSearch] = useState('');
  const shell = useRef(null);
  const { data, loading, error, reload } = useCashflow(query, autoRefresh);

  useEffect(() => { localStorage.setItem('admabs_cashflow_query', JSON.stringify(query)); }, [query]);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === shell.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else shell.current?.requestFullscreen?.().catch(() => {});
  };
  const pickPeriod = period => setQuery(q => ({
    ...q, period,
    ...(period === 'custom' && !q.from ? { from: new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10), to: todayIso() } : {}),
  }));

  const t = data?.totals || {};
  const prev = data?.previous || {};
  const bucket = data?.range?.bucket || 'day';
  const methodMix = CASH_METHODS.map(m => ({ ...m, value: t[m.key] || 0 })).filter(m => m.value > 0);
  const timeline = useMemo(() => {
    const rows = data?.timeline || [];
    // Show quiet hours/days as zero so gaps in trade are visible.
    let keys = rows.map(r => r.key);
    if (data?.range && (bucket === 'hour' || bucket === 'day')) {
      const step = bucket === 'hour' ? 36e5 : 864e5, end = Math.min(new Date(data.range.to).getTime(), Date.now() + step);
      const filled = [];
      for (let x = new Date(data.range.from).getTime(); x < end && filled.length < 400; x += step) filled.push(new Date(x).toISOString().slice(0, bucket === 'hour' ? 13 : 10));
      if (filled.length < 400) keys = [...new Set([...filled, ...keys])].sort();
    }
    const byKey = new Map(rows.map(r => [r.key, r]));
    return keys.map(key => ({ ...(byKey.get(key) || { key, net: 0 }), key, label: bucketLabel(key, bucket) }));
  }, [data, bucket]);
  const divisions = (data?.divisions || []).filter(d => d.received > 0);
  const points = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.points || [])
      .filter(p => !q || `${p.name} ${p.code} ${p.branch}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const x = a[sort.key], y = b[sort.key];
        return (typeof x === 'string' ? x.localeCompare(y) : (x || 0) - (y || 0)) * sort.dir;
      });
  }, [data, search, sort]);
  const topPoint = (data?.points || []).reduce((best, p) => (!best || p.received > best.received ? p : best), null);
  const lastActivity = data?.lastActivityAt ? new Date(data.lastActivityAt) : null;
  const rangeFrom = data?.range ? new Date(data.range.from) : null;
  const stale = lastActivity && rangeFrom && lastActivity < rangeFrom;
  const avgTicket = t.transactions ? t.received / t.transactions : 0;
  const sortBy = key => setSort(s => ({ key, dir: s.key === key ? -s.dir : (key === 'name' ? 1 : -1) }));

  const SortHead = ({ k, children, className = '' }) => (
    <th className={`px-3 py-2.5 font-bold ${className}`}>
      <button type="button" onClick={() => sortBy(k)} className={`inline-flex items-center gap-1 hover:text-blue-700 ${sort.key === k ? 'text-blue-800' : ''}`}>
        {children}<ArrowUpDown size={11} className={sort.key === k ? 'opacity-100' : 'opacity-30'} />
      </button>
    </th>
  );

  return (
    <div ref={shell} className={`cashflow-monitor space-y-5 ${fullscreen ? 'overflow-y-auto bg-slate-100 p-6' : ''}`} aria-busy={loading}>
      {/* Header + period controls */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-800 p-5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-cyan-300">
              <span className="relative flex h-2 w-2"><span className={`absolute inline-flex h-full w-full rounded-full bg-emerald-400 ${autoRefresh ? 'animate-ping' : ''} opacity-75`} /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span>
              {autoRefresh ? 'Live cash monitor' : 'Cash monitor · paused'}
            </p>
            <h2 className="mt-1 text-2xl font-black">Cash Flow Across All Outlets</h2>
            <p className="mt-0.5 text-sm text-blue-200">
              {data?.range ? `${data.range.label} · ${ghanaDate(data.range.from)} – ${ghanaDate(new Date(new Date(data.range.to).getTime() - 1))}` : 'Loading…'}
              {data?.generatedAt && <span className="ml-2 text-blue-300/80">· updated {new Date(data.generatedAt).toLocaleTimeString('en-GH', { timeZone: 'Africa/Accra', hour12: false })}</span>}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <GhanaClock />
            <div className="flex flex-col gap-1.5">
              <button type="button" onClick={toggleFullscreen} className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25" title="Show this screen full-screen on a monitor">
                {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{fullscreen ? 'Exit monitor' : 'Monitor mode'}
              </button>
              <button type="button" onClick={reload} className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25">
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />Refresh
              </button>
            </div>
          </div>
        </div>

        <div className="relative mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Cash flow period">
          {PERIODS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => pickPeriod(id)} aria-pressed={query.period === id}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${query.period === id ? 'bg-white text-blue-950 shadow' : 'bg-white/10 text-blue-100 hover:bg-white/20'}`}>
              {label}
            </button>
          ))}
          {query.period === 'custom' && (
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-2 py-1">
              <CalendarRange size={13} className="text-cyan-300" />
              <input type="date" aria-label="From date" value={query.from} max={query.to || undefined} onChange={e => setQuery(q => ({ ...q, from: e.target.value }))} className="rounded bg-transparent text-xs font-bold text-white [color-scheme:dark] outline-none" />
              <span className="text-xs text-blue-200">to</span>
              <input type="date" aria-label="To date" value={query.to} min={query.from || undefined} onChange={e => setQuery(q => ({ ...q, to: e.target.value }))} className="rounded bg-transparent text-xs font-bold text-white [color-scheme:dark] outline-none" />
            </span>
          )}
          <label className="ml-auto flex items-center gap-2 text-xs font-bold text-blue-100">
            Group by
            <select aria-label="Group chart by" value={query.bucket} onChange={e => setQuery(q => ({ ...q, bucket: e.target.value }))} className="rounded-lg border-0 bg-white/15 px-2 py-1.5 text-xs font-bold text-white outline-none [&>option]:text-slate-900">
              <option value="auto">Automatic</option><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-blue-100" title="Reload every minute">
            <input type="checkbox" checked={autoRefresh} onChange={e => setAutoRefresh(e.target.checked)} className="accent-emerald-400" />Auto-refresh
          </label>
        </div>
      </section>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">⚠ {error}</div>}
      {stale && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <Clock size={16} className="mt-0.5 flex-shrink-0" />
          <span>No sales have been posted since <b>{ghanaDate(lastActivity)}</b>, so this period is empty. Try <button type="button" className="font-bold underline" onClick={() => pickPeriod('year')}>This year</button> or <button type="button" className="font-bold underline" onClick={() => pickPeriod('all')}>All time</button>.</span>
        </div>
      )}

      {/* Headline numbers */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-700 p-5 text-white shadow-lg md:col-span-2">
          <Wallet className="absolute -right-4 -bottom-6 h-32 w-32 text-white/10" />
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-100">Total money received</p>
          <p className="mt-2 text-4xl font-black tabular-nums tracking-tight" data-testid="cash-total">{money(t.received)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <Change now={t.received} before={prev.received} light />
            <span className="text-emerald-100">vs previous {data?.range?.label === 'Today' ? 'day' : 'period'} ({money(prev.received)})</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Net cash position</p>
          <p className={`mt-2 text-2xl font-black tabular-nums ${t.net < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{money(t.net)}</p>
          <p className="mt-1 text-xs text-slate-500">Received − refunds − expenses</p>
          <div className="mt-2 text-xs"><Change now={t.net} before={prev.net} /></div>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Transactions</p>
          <p className="mt-2 text-2xl font-black tabular-nums text-slate-900">{Number(t.transactions || 0).toLocaleString()}</p>
          <p className="mt-1 text-xs text-slate-500">Average {money(avgTicket)} each</p>
          <div className="mt-2 text-xs"><Change now={t.transactions} before={prev.transactions} /></div>
        </div>
      </section>

      {/* One card per way of paying */}
      <section>
        <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-slate-500">By payment type</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {CASH_METHODS.map(m => {
            const share = pct(t[m.key] || 0, t.received);
            return (
              <div key={m.key} className="group relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md" data-testid={`cash-card-${m.key}`}>
                <div className="absolute inset-x-0 top-0 h-1" style={{ background: m.color }} />
                <div className="flex items-center justify-between">
                  <span className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ${m.grad} text-white shadow`}><m.icon size={17} /></span>
                  <span className="text-xs font-black tabular-nums" style={{ color: m.color }}>{share.toFixed(1)}%</span>
                </div>
                <p className="mt-3 text-xs font-bold text-slate-500">{m.label}</p>
                <p className="text-lg font-black tabular-nums text-slate-900">{money(t[m.key])}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full transition-all duration-700" style={{ width: `${share}%`, background: m.color }} /></div>
                <div className="mt-2 text-[11px]"><Change now={t[m.key] || 0} before={prev[m.key] || 0} /></div>
              </div>
            );
          })}
        </div>
      </section>

      <SalesLines lines={data?.lines} />

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {OTHER_FLOWS.map(f => (
          <div key={f.key} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm" data-testid={`cash-card-${f.key}`}>
            <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl" style={{ background: `${f.color}18`, color: f.color }}><f.icon size={20} /></span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-500">{f.label}</p>
              <p className="text-lg font-black tabular-nums text-slate-900">{money(t[f.key])}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">{f.hint} <Change now={t[f.key] || 0} before={prev[f.key] || 0} invert={f.key !== 'debt'} /></p>
            </div>
          </div>
        ))}
      </section>

      {/* Trend + mix */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div><h3 className="flex items-center gap-2 text-sm font-black text-slate-800"><Activity size={15} className="text-blue-700" />Money in over time</h3><p className="text-xs text-slate-400">Stacked by payment type, per {bucket}; line shows net</p></div>
          </div>
          {timeline.length ? (
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={timeline} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={compact} tickLine={false} axisLine={false} width={52} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f1f5f9' }} />
                {CASH_METHODS.map((m, i) => <Bar key={m.key} dataKey={m.key} name={m.label} stackId="in" fill={m.color} maxBarSize={36} radius={i === CASH_METHODS.length - 1 ? [4, 4, 0, 0] : 0} />)}
                <Line type="monotone" dataKey="net" name="Net" stroke="#0f172a" strokeWidth={2} dot={timeline.length < 40 ? { r: 2.5, fill: '#0f172a' } : false} />
              </ComposedChart>
            </ResponsiveContainer>
          ) : <EmptyChart loading={loading} />}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{CASH_METHODS.map(m => <span key={m.key} className="flex items-center gap-1.5 text-[11px] text-slate-500"><i className="h-2 w-2 rounded-full" style={{ background: m.color }} />{m.label}</span>)}</div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <Donut title="Payment mix" rows={methodMix.map(m => ({ name: m.label, value: m.value, color: m.color }))} total={t.received} loading={loading} />
          <Donut title="By division" rows={divisions.map((d, i) => ({ name: DIVISION_LABEL[d.division] || d.division, value: d.received, color: DIVISION_COLOR[i % DIVISION_COLOR.length], extra: `${d.outlets} outlet${d.outlets === 1 ? '' : 's'}` }))} total={t.received} loading={loading} />
        </div>
      </section>

      {/* Every cash point */}
      <section className="rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black text-slate-800"><Store size={15} className="text-blue-700" />Cash points</h3>
            <p className="text-xs text-slate-400">
              {(data?.points || []).length} outlet{(data?.points || []).length === 1 ? '' : 's'} with activity
              {topPoint?.received > 0 && <> · top: <b className="text-slate-600">{topPoint.name}</b> ({pct(topPoint.received, t.received).toFixed(0)}%)</>}
            </p>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">
            <Search size={13} className="text-slate-400" />
            <input aria-label="Search cash points" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search outlet or branch" className="w-44 outline-none" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <SortHead k="name">Outlet</SortHead>
                <th className="px-3 py-2.5 font-bold">Mix</th>
                {CASH_METHODS.map(m => <SortHead key={m.key} k={m.key} className="text-right">{m.label}</SortHead>)}
                <SortHead k="credit" className="text-right">On credit</SortHead>
                <SortHead k="transactions" className="text-right">Sales</SortHead>
                <SortHead k="received" className="text-right">Received</SortHead>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {points.map(p => (
                <tr key={p.id} className="hover:bg-blue-50/40">
                  <td className="px-3 py-2.5">
                    <p className="font-bold text-slate-800">{p.name}{!p.active && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">inactive</span>}</p>
                    <p className="text-[11px] text-slate-400">{[p.branch, DIVISION_LABEL[p.division] || p.division].filter(Boolean).join(' · ')}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex h-2 w-28 overflow-hidden rounded-full bg-slate-100" title={CASH_METHODS.filter(m => p[m.key]).map(m => `${m.label} ${pct(p[m.key], p.received).toFixed(0)}%`).join(', ')}>
                      {CASH_METHODS.map(m => p[m.key] > 0 && <div key={m.key} style={{ width: `${pct(p[m.key], p.received)}%`, background: m.color }} />)}
                    </div>
                  </td>
                  {CASH_METHODS.map(m => <td key={m.key} className={`px-3 py-2.5 text-right tabular-nums ${p[m.key] ? 'text-slate-700' : 'text-slate-300'}`}>{p[m.key] ? compact(p[m.key]) : '—'}</td>)}
                  <td className={`px-3 py-2.5 text-right tabular-nums ${p.credit ? 'text-rose-600' : 'text-slate-300'}`}>{p.credit ? compact(p.credit) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{p.transactions.toLocaleString()}</td>
                  <td className="px-3 py-2.5 text-right font-black tabular-nums text-slate-900">{money(p.received)}</td>
                </tr>
              ))}
              {!points.length && <tr><td colSpan={10} className="px-3 py-10 text-center text-slate-400">{loading ? 'Loading cash points…' : search ? 'No outlet matches that search.' : 'No money recorded at any outlet in this period.'}</td></tr>}
            </tbody>
            {points.length > 1 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-black text-slate-800">
                <tr>
                  <td className="px-3 py-2.5" colSpan={2}>All outlets</td>
                  {CASH_METHODS.map(m => <td key={m.key} className="px-3 py-2.5 text-right tabular-nums">{t[m.key] ? compact(t[m.key]) : '—'}</td>)}
                  <td className="px-3 py-2.5 text-right tabular-nums text-rose-600">{t.credit ? compact(t.credit) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Number(t.transactions || 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(t.received)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}

function EmptyChart({ loading }) {
  return <div className="grid h-[280px] place-items-center text-xs text-slate-400">{loading ? 'Loading…' : 'Nothing recorded in this period.'}</div>;
}

function Donut({ title, rows, total, loading }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
      <h3 className="mb-1 text-sm font-black text-slate-800">{title}</h3>
      {rows.length ? (
        <div className="flex items-center gap-3">
          <div className="relative h-[120px] w-[120px] flex-shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart><Pie data={rows} dataKey="value" nameKey="name" innerRadius={38} outerRadius={56} paddingAngle={2} stroke="none">{rows.map(r => <Cell key={r.name} fill={r.color} />)}</Pie><Tooltip formatter={v => money(v)} /></PieChart>
            </ResponsiveContainer>
            <span className="pointer-events-none absolute inset-0 grid place-items-center text-xs font-black text-slate-700">{compact(total)}</span>
          </div>
          <ul className="min-w-0 flex-1 space-y-1.5">
            {rows.map(r => (
              <li key={r.name} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-1.5 text-slate-600"><i className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: r.color }} /><span className="truncate">{r.name}</span>{r.extra && <span className="text-[10px] text-slate-400">{r.extra}</span>}</span>
                <b className="tabular-nums text-slate-800">{pct(r.value, total).toFixed(0)}%</b>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="py-8 text-center text-xs text-slate-400">{loading ? 'Loading…' : 'No money in yet.'}</p>}
    </div>
  );
}

// Compact strip for the main dashboard: today's money by payment type.
export function CashStrip({ onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const load = () => api.cashflow({ period: 'today' }).then(r => { if (live) { setData(r); setError(''); } }).catch(e => live && setError(e.message));
    load(); const t = setInterval(load, 60000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const t = data?.totals || {};
  if (error) return null;
  return (
    <section className="rounded-2xl bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-800 p-4 text-white shadow-lg" data-testid="cash-strip">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-cyan-300">Money in today · all outlets</p>
          <p className="text-2xl font-black tabular-nums">{money(t.received)} <span className="ml-1 align-middle text-xs font-bold"><Change now={t.received || 0} before={data?.previous?.received || 0} light /></span></p>
        </div>
        {onOpen && <button type="button" onClick={onOpen} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-black text-blue-950 hover:bg-blue-50"><Activity size={13} />Open cash flow monitor</button>}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        {[...CASH_METHODS, OTHER_FLOWS[0], OTHER_FLOWS[1]].map(m => (
          <div key={m.key} className="rounded-xl bg-white/10 p-2.5 backdrop-blur">
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-blue-100"><m.icon size={12} style={{ color: m.color }} />{m.label}</p>
            <p className="mt-0.5 text-sm font-black tabular-nums">{money(t[m.key])}</p>
          </div>
        ))}
      </div>
      <div className="mt-3"><SalesLines lines={data?.lines} compact /></div>
    </section>
  );
}
