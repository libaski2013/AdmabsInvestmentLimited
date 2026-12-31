import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReceiptText, Search, Download, ArrowUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight,
  TrendingUp, Hash, Calculator, Percent, Tag, RotateCcw,
} from 'lucide-react';
import { api } from '../api.js';
import { Modal } from './shared.jsx';

const fmt = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const short = n => `GH₵ ${Number(n || 0).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`;
export const LINE_LABELS = { fuel: '⛽ Fuel', tyres: '🛞 Tyres', rims: '⚙️ Rims', batteries: '🔋 Batteries', lubricants: '🛢️ Lubricants', services: '🔧 Services', supermarket: '🛒 Supermarket', restaurant: '🍽️ Restaurant', hotel: '🛏️ Guest House', other: '📦 Other', mixed: '🧺 Mixed' };
export const METHOD_LABELS = { cash: 'Cash', momo: 'Mobile Money', card: 'Card', bank: 'Bank transfer', cheque: 'Cheque', credit: 'Credit / account', other: 'Other', split: 'Split payment' };
const METHOD_COLORS = { cash: 'bg-emerald-50 text-emerald-700', momo: 'bg-yellow-50 text-yellow-800', card: 'bg-sky-50 text-sky-700', bank: 'bg-indigo-50 text-indigo-700', cheque: 'bg-slate-100 text-slate-700', credit: 'bg-rose-50 text-rose-700', other: 'bg-gray-100 text-gray-600', split: 'bg-violet-50 text-violet-700' };
const PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']];
const GROUPS = [['branch', 'Branch'], ['outlet', 'Outlet'], ['line', 'Business line'], ['method', 'Payment'], ['cashier', 'Cashier'], ['day', 'Day']];
const COLUMNS = [
  { key: 'date', label: 'Date & time' }, { key: 'invoice', label: 'Receipt' }, { key: 'branch', label: 'Branch' }, { key: 'outlet', label: 'Outlet' },
  { key: 'line', label: 'Line' }, { key: null, label: 'Items' }, { key: 'cashier', label: 'Cashier' }, { key: 'method', label: 'Payment' }, { key: 'amount', label: 'Total', right: true },
];
const today = () => new Date().toISOString().slice(0, 10);
const when = d => new Date(d).toLocaleString('en-GH', { timeZone: 'Africa/Accra', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function SalesRegisterView({ user }) {
  const companyWide = ['super_admin', 'ceo', 'gm'].includes(user?.role);
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [f, setF] = useState({ branch: '', outlet: '', line: '', method: '', cashier: '', status: 'posted' });
  const [qText, setQText] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [group, setGroup] = useState('branch');
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [branches, setBranches] = useState([]);
  const [outlets, setOutlets] = useState([]);
  const [cashiers, setCashiers] = useState([]);
  const [detail, setDetail] = useState(null);
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);

  useEffect(() => { Promise.all([api.branches(), api.outlets()]).then(([b, o]) => { setBranches(b); setOutlets(o); }).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => { setQ(qText.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [qText]);

  const params = useMemo(() => ({
    period, ...(period === 'custom' ? { from, to } : {}), ...f, q, sort: sort.key, dir: sort.dir, page, limit,
  }), [period, from, to, f, q, sort, page, limit]);

  useEffect(() => {
    const n = ++seq.current;
    setLoading(true);
    api.salesRegister(params).then(res => {
      if (n !== seq.current) return;
      setD(res); setErr('');
      if (!f.cashier) setCashiers(res.breakdown.cashier.filter(c => c.id));
    }).catch(e => n === seq.current && setErr(e.message)).finally(() => n === seq.current && setLoading(false));
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const idOf = x => String(x?._id || x || '');
  const myBranchIds = [...new Set([user?.branch, ...(user?.branches || [])].filter(Boolean).map(idOf))];
  const myOutletIds = (user?.outlets || []).map(idOf);
  const branchChoices = companyWide ? branches : branches.filter(b => myBranchIds.includes(idOf(b)));
  const outletChoices = (companyWide ? outlets : outlets.filter(o => myOutletIds.length ? myOutletIds.includes(idOf(o)) : myBranchIds.includes(idOf(o.branch))))
    .filter(o => !f.branch || idOf(o.branch) === f.branch);

  const set = (key, value) => { setF(x => ({ ...x, [key]: value, ...(key === 'branch' ? { outlet: '' } : {}) })); setPage(1); };
  const toggleSort = key => { if (!key) return; setSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' })); setPage(1); };
  const reset = () => { setF({ branch: '', outlet: '', line: '', method: '', cashier: '', status: 'posted' }); setQText(''); setSort({ key: 'date', dir: 'desc' }); setPage(1); };
  const active = Object.entries(f).filter(([k, v]) => v && !(k === 'status' && v === 'posted')).length + (q ? 1 : 0);
  const drill = (kind, row) => {
    if (kind === 'day') { setPeriod('custom'); setFrom(row.id.length === 7 ? `${row.id}-01` : row.id); setTo(row.id.length === 7 ? new Date(Date.UTC(+row.id.slice(0, 4), +row.id.slice(5, 7), 0)).toISOString().slice(0, 10) : row.id); setPage(1); return; }
    if (!row.id) return;
    if (kind === 'outlet') { const o = outlets.find(x => idOf(x) === row.id); setF(x => ({ ...x, outlet: row.id, branch: o ? idOf(o.branch) : x.branch })); setPage(1); return; }
    set(kind, row.id);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await api.salesRegister({ ...params, page: 1, limit: 5000, export: '1' });
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['Date', 'Receipt', 'Branch', 'Outlet', 'Business line', 'Items', 'Quantity', 'Cashier', 'Customer', 'Payment', 'Subtotal', 'VAT', 'Discount', 'Total', 'Status'],
        ...all.rows.map(r => [when(r.at), r.number, r.branch?.name, r.outlet?.name, (LINE_LABELS[r.line] || r.line).replace(/^\S+\s/, ''), r.items.map(i => `${i.name} x${i.qty}`).join('; '), r.qty, r.cashier?.name, r.customer?.name, METHOD_LABELS[r.method] || r.method, r.subtotal, r.tax, r.discount, r.total, r.status])];
      const blob = new Blob([rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `admabs-sales-${all.range.label.toLowerCase().replace(/\s+/g, '-')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      if (all.total > all.rows.length) window.alert(`Exported the first ${all.rows.length} of ${all.total} sales. Narrow the dates or filters to export the rest.`);
    } catch (e) { setErr(e.message); } finally { setExporting(false); }
  };

  const s = d?.summary;
  const pages = d ? Math.max(1, Math.ceil(d.total / limit)) : 1;
  const bars = (d?.breakdown?.[group] || []).slice(0, group === 'day' ? 62 : 12);
  const maxBar = Math.max(1, ...bars.map(b => Math.abs(b.total)));
  const label = (kind, row) => kind === 'line' ? (LINE_LABELS[row.id] || row.id) : kind === 'method' ? (METHOD_LABELS[row.id] || row.id) : row.name;
  const select = 'border border-gray-200 rounded-xl px-3 py-2 text-xs bg-white outline-none focus:border-blue-400 min-w-0';

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-800 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-white/15 grid place-items-center"><ReceiptText size={21} /></span>
            <div><h2 className="text-xl font-black">All Sales</h2><p className="text-xs text-blue-200">Every sale across {companyWide ? 'the company' : 'your branches and outlets'} — shop, supermarket, restaurant, guest house and fuel</p></div>
          </div>
          <button onClick={exportCsv} disabled={exporting || !d?.total} className="flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-2 text-xs font-black disabled:opacity-50"><Download size={14} />{exporting ? 'Exporting…' : 'Export CSV'}</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {PERIODS.map(([k, l]) => <button key={k} onClick={() => { setPeriod(k); setPage(1); }} className={`rounded-full px-3 py-1.5 text-xs font-bold border ${period === k ? 'bg-white text-blue-950 border-white' : 'bg-white/10 border-white/15 text-blue-50 hover:bg-white/20'}`}>{l}</button>)}
          {period === 'custom' && <span className="flex items-center gap-1.5 text-xs"><input type="date" aria-label="From date" value={from} max={to} onChange={e => { setFrom(e.target.value); setPage(1); }} className="rounded-lg px-2 py-1 text-blue-950" /> to <input type="date" aria-label="To date" value={to} min={from} onChange={e => { setTo(e.target.value); setPage(1); }} className="rounded-lg px-2 py-1 text-blue-950" /></span>}
        </div>
        <div className="mt-4 grid grid-cols-2 md:grid-cols-5 gap-2.5">
          {[
            { Ic: TrendingUp, l: 'Total sales', v: s && fmt(s.total) },
            { Ic: Hash, l: 'Transactions', v: s && s.count.toLocaleString() },
            { Ic: Calculator, l: 'Average sale', v: s && fmt(s.average) },
            { Ic: Percent, l: 'VAT collected', v: s && fmt(s.tax) },
            { Ic: Tag, l: 'Discounts given', v: s && fmt(s.discount) },
          ].map((k, i) => (
            <div key={k.l} className={`rounded-2xl bg-white/10 border border-white/15 px-3.5 py-3 ${i === 0 ? 'col-span-2 md:col-span-1' : ''}`}>
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-blue-200"><k.Ic size={13} />{k.l}</p>
              <p className="mt-1 text-lg font-black truncate">{k.v ?? '…'}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
          <label className="col-span-2 flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2 focus-within:border-blue-400"><Search size={14} className="text-gray-400" /><input value={qText} onChange={e => setQText(e.target.value)} placeholder="Receipt number or item…" className="flex-1 min-w-0 text-xs outline-none" /></label>
          <select aria-label="Branch" value={f.branch} onChange={e => set('branch', e.target.value)} className={select}><option value="">{companyWide ? 'All branches' : 'All my branches'}</option>{branchChoices.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select>
          <select aria-label="Outlet" value={f.outlet} onChange={e => set('outlet', e.target.value)} className={select}><option value="">All outlets</option>{outletChoices.map(o => <option key={o._id} value={o._id}>{o.name}</option>)}</select>
          <select aria-label="Business line" value={f.line} onChange={e => set('line', e.target.value)} className={select}><option value="">All business lines</option>{Object.entries(LINE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select aria-label="Payment method" value={f.method} onChange={e => set('method', e.target.value)} className={select}><option value="">All payments</option>{Object.entries(METHOD_LABELS).filter(([k]) => k !== 'split').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select aria-label="Cashier" value={f.cashier} onChange={e => set('cashier', e.target.value)} className={select}><option value="">All cashiers</option>{cashiers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {[['posted', 'Completed sales'], ['cancelled', 'Returned / voided'], ['all', 'Everything']].map(([k, l]) => <button key={k} onClick={() => set('status', k)} className={`rounded-full px-3 py-1 text-xs font-bold border ${f.status === k ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-gray-600 border-gray-200'}`}>{l}</button>)}
          </div>
          {active > 0 && <button onClick={reset} className="flex items-center gap-1 text-xs font-bold text-blue-700"><RotateCcw size={12} /> Clear {active} filter{active === 1 ? '' : 's'}</button>}
        </div>
      </section>

      {err && <p className="text-xs text-red-600 bg-red-50 rounded-xl p-3">{err}</p>}

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-black text-gray-800">Sales by {GROUPS.find(g => g[0] === group)[1].toLowerCase()}</h3>
          <div className="flex flex-wrap gap-1.5">{GROUPS.map(([k, l]) => <button key={k} onClick={() => setGroup(k)} className={`rounded-lg px-2.5 py-1 text-xs font-bold ${group === k ? 'bg-blue-100 text-blue-900' : 'text-gray-500 hover:bg-gray-50'}`}>{l}</button>)}</div>
        </div>
        {!bars.length ? <p className="text-xs text-gray-400 py-4 text-center">No sales in this view.</p> : group === 'day' ? (
          <div className="flex items-end gap-1 h-36 overflow-x-auto pb-5 relative">
            {bars.map(b => (
              <button key={b.id} onClick={() => drill('day', b)} title={`${b.name}: ${fmt(b.total)} · ${b.count} sales`} className="group/bar relative flex-1 min-w-[14px] h-full flex flex-col justify-end items-center">
                <span className="w-full rounded-t-md bg-gradient-to-t from-blue-700 to-indigo-400 group-hover/bar:from-red-600 group-hover/bar:to-orange-400" style={{ height: `${Math.max(3, Math.abs(b.total) / maxBar * 100)}%` }} />
                <span className="absolute -bottom-5 text-[9px] text-gray-400 whitespace-nowrap">{b.name.slice(b.name.length === 7 ? 2 : 5)}</span>
              </button>
            ))}
          </div>
        ) : (
          <ul className="space-y-2">
            {bars.map(b => {
              const share = s?.total ? Math.round(b.total / s.total * 1000) / 10 : 0;
              return (
                <li key={b.id || b.name}>
                  <button onClick={() => drill(group, b)} disabled={!b.id} className="w-full text-left group/row" title={b.id ? 'Show only these sales' : undefined}>
                    <div className="flex items-center justify-between text-xs mb-1"><span className="font-bold text-gray-700 group-hover/row:text-blue-800 truncate">{label(group, b)}</span><span className="font-black text-gray-900 whitespace-nowrap">{fmt(b.total)} <span className="font-semibold text-gray-400">· {b.count} · {share}%</span></span></div>
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-blue-700 to-indigo-400" style={{ width: `${Math.max(1.5, Math.abs(b.total) / maxBar * 100)}%` }} /></div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
          <p className="text-xs text-gray-500">{d ? <><b className="text-gray-800">{d.total.toLocaleString()}</b> sale{d.total === 1 ? '' : 's'} · {d.range.label}{loading && ' · updating…'}</> : 'Loading…'}</p>
          <label className="text-xs text-gray-500 flex items-center gap-1.5">Rows <select aria-label="Rows per page" value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }} className="border border-gray-200 rounded-lg px-1.5 py-1">{[25, 50, 100, 200].map(n => <option key={n}>{n}</option>)}</select></label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr>{COLUMNS.map(c => (
              <th key={c.label} className={`px-3 py-2.5 font-semibold text-gray-400 uppercase whitespace-nowrap ${c.right ? 'text-right' : 'text-left'}`}>
                {c.key ? <button onClick={() => toggleSort(c.key)} className={`inline-flex items-center gap-1 uppercase ${sort.key === c.key ? 'text-blue-800' : 'hover:text-gray-600'}`} aria-label={`Sort by ${c.label}`}>
                  {c.label}{sort.key === c.key ? (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />) : <ArrowUpDown size={11} className="opacity-50" />}
                </button> : c.label}
              </th>))}</tr></thead>
            <tbody className={`divide-y divide-gray-50 ${loading ? 'opacity-60' : ''}`}>
              {d?.rows.map(r => (
                <tr key={r.kind + r.id} onClick={() => setDetail(r)} className="hover:bg-blue-50/50 cursor-pointer">
                  <td className="px-3 py-2.5 text-gray-500 whitespace-nowrap">{when(r.at)}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-blue-700 whitespace-nowrap">{r.number}{r.status !== 'posted' && <span className="ml-1.5 rounded bg-rose-100 text-rose-700 px-1.5 py-0.5 font-sans text-[10px]">{r.status}</span>}</td>
                  <td className="px-3 py-2.5 font-semibold text-gray-700 whitespace-nowrap">{r.branch?.name || '—'}</td>
                  <td className="px-3 py-2.5 text-gray-500 max-w-[180px] truncate" title={r.outlet?.name}>{r.outlet?.name || '—'}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{LINE_LABELS[r.line] || r.line}</td>
                  <td className="px-3 py-2.5 text-gray-600 max-w-[220px] truncate" title={r.items.map(i => `${i.name} ×${i.qty}`).join(', ')}>{r.items.map(i => `${i.name} ×${i.qty}`).join(', ')}</td>
                  <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">{r.cashier?.name || '—'}</td>
                  <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${METHOD_COLORS[r.method] || METHOD_COLORS.other}`}>{METHOD_LABELS[r.method] || r.method}</span></td>
                  <td className={`px-3 py-2.5 text-right font-black whitespace-nowrap ${r.total < 0 ? 'text-rose-600' : 'text-gray-900'}`}>{fmt(r.total)}</td>
                </tr>
              ))}
              {d && !d.rows.length && <tr><td colSpan={COLUMNS.length} className="px-3 py-10 text-center text-gray-400">No sales match these filters.</td></tr>}
            </tbody>
            {d?.rows.length > 0 && <tfoot className="bg-gray-50"><tr><td colSpan={COLUMNS.length - 1} className="px-3 py-2.5 text-right text-xs font-bold text-gray-500">Total of all {d.total.toLocaleString()} matching sales</td><td className="px-3 py-2.5 text-right font-black text-blue-900 whitespace-nowrap">{fmt(s.total)}</td></tr></tfoot>}
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-xs">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 font-bold disabled:opacity-40"><ChevronLeft size={13} /> Previous</button>
            <span className="text-gray-500">Page <b className="text-gray-800">{page}</b> of {pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(p => p + 1)} className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 font-bold disabled:opacity-40">Next <ChevronRight size={13} /></button>
          </div>
        )}
      </section>

      {detail && (
        <Modal title={`Sale ${detail.number}`} onClose={() => setDetail(null)}>
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2">
              {[['Date', when(detail.at)], ['Status', detail.status], ['Branch', detail.branch?.name || '—'], ['Outlet', detail.outlet?.name || '—'], ['Cashier', detail.cashier?.name || '—'], ['Customer', detail.customer ? `${detail.customer.name}${detail.customer.phone ? ` · ${detail.customer.phone}` : ''}` : 'Walk-in'], ['Business line', LINE_LABELS[detail.line] || detail.line], ['Source', detail.kind === 'fuel' ? 'Fuel Operations' : 'Point of sale']].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-gray-50 px-3 py-2"><p className="text-[10px] font-bold text-gray-400 uppercase">{k}</p><p className="font-bold text-gray-800">{v}</p></div>
              ))}
            </div>
            <table className="w-full"><thead><tr className="text-gray-400 uppercase text-[10px]"><th className="text-left py-1">Item</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-gray-100">{detail.items.map((i, n) => <tr key={n}><td className="py-1.5 font-semibold">{i.name}</td><td className="text-right">{i.qty}</td><td className="text-right">{fmt(i.price)}</td><td className="text-right font-bold">{fmt(i.price * i.qty)}</td></tr>)}</tbody></table>
            <div className="rounded-xl bg-blue-50 p-3 space-y-1">
              {[['Subtotal', detail.subtotal], ['Discount', -detail.discount], ['VAT', detail.tax]].map(([k, v]) => <p key={k} className="flex justify-between text-blue-900"><span>{k}</span><span>{fmt(v)}</span></p>)}
              <p className="flex justify-between font-black text-blue-950 text-sm pt-1 border-t border-blue-100"><span>Total</span><span>{fmt(detail.total)}</span></p>
            </div>
            <div><p className="font-bold text-gray-700 mb-1.5">Payments</p><div className="flex flex-wrap gap-1.5">{detail.payments.map((p, n) => <span key={n} className={`rounded-full px-2.5 py-1 font-bold ${METHOD_COLORS[p.method] || METHOD_COLORS.other}`}>{METHOD_LABELS[p.method] || p.method} · {short(p.amount)}{p.reference ? ` · ${p.reference}` : ''}</span>)}</div></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
