import React, { useEffect, useMemo, useState } from 'react';
import {
  Home, LayoutGrid, ClipboardList, UserRound, ShoppingCart, ArrowLeft, Search, X, Bell, LogOut, Lock,
  Camera, Globe, TrendingUp, Receipt, PackageX, CalendarDays, ChevronRight, Sparkles,
} from 'lucide-react';
import { api } from '../api.js';
import { MENU_GROUPS } from './SideMenu.jsx';
import './mobile-shell.css';

const money = n => `GH₵${Number(n || 0).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`;
const SELL_ORDER = [
  { id: 'pos', label: 'Sell' }, { id: 'mkt', label: 'Sell' }, { id: 'rest', label: 'Orders' },
  { id: 'hotel', label: 'Front desk' }, { id: 'fuel', label: 'Fuel' },
];
const QUICK = [
  { id: 'pos', label: 'Tyres POS' }, { id: 'mkt', label: 'Supermarket' }, { id: 'rest', section: 'Orders & Tables', label: 'Restaurant' },
  { id: 'hotel', section: 'Front Desk', label: 'Guest House' }, { id: 'fuel', section: 'Fuel Sales', label: 'Fuel sales' },
  { id: 'sales', label: 'All Sales' }, { id: 'cash', label: 'Cash Flow' }, { id: 'expenses', label: 'Expenses' }, { id: 'inv', label: 'Inventory' },
  { id: 'cust', label: 'Customers' }, { id: 'attendance', label: 'Attendance' }, { id: 'rep', label: 'Reports' },
];
const SECTIONED = new Set(['rest', 'hotel', 'fuel', 'fleet']);
// Only Fuel hides its own section menu (hideNavigation); the others show theirs.
const SHELL_CHIPS = new Set(['fuel']);

function groupsFor(allowed) {
  return MENU_GROUPS.map(g => ({ ...g, items: g.items.filter(i => allowed.includes(i.id)) })).filter(g => g.items.length);
}
function itemMeta(id, section) {
  for (const g of MENU_GROUPS) {
    const item = g.items.find(i => i.id === id && (!section || !i.section || i.section === section));
    if (item) return { ...item, color: g.color, group: g.name, groupIcon: g.icon };
  }
  return { id, label: id, color: '#3B82F6', icon: LayoutGrid };
}

function Tile({ icon: Icon, label, color, onClick, badge }) {
  return (
    <button type="button" onClick={onClick} className="m-tile group/tile flex flex-col items-center gap-1.5 text-center">
      <span className="relative grid place-items-center w-14 h-14 rounded-2xl shadow-sm" style={{ background: `linear-gradient(145deg, ${color}, ${color}CC)`, boxShadow: `0 8px 18px -8px ${color}` }}>
        <Icon size={22} className="text-white" strokeWidth={2.2} />
        {badge > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-white text-[10px] font-black grid place-items-center ring-2 ring-white">{badge}</span>}
      </span>
      <span className="text-[11px] leading-tight font-bold text-slate-700 line-clamp-2">{label}</span>
    </button>
  );
}

function Sheet({ title, onClose, children }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onClose} className="m-fade absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]" />
      <div className="m-sheet absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-[28px] bg-white pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-2xl">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur px-5 pt-3 pb-3 border-b border-slate-100">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-8 h-8 rounded-full bg-slate-100 text-slate-500"><X size={16} /></button>
          </div>
        </div>
        <div className="px-5 pt-4">{children}</div>
      </div>
    </div>
  );
}

function HomeScreen({ user, greeting, now, assignment, roleLabel, allowed, onOpen, pendingApprovals, onAvatar, avatar }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const seesMoney = allowed.includes('dash');
  useEffect(() => {
    if (!seesMoney) return;
    let live = true;
    api.dashboard().then(r => live && setD(r)).catch(e => live && setErr(e.message));
    return () => { live = false; };
  }, [seesMoney]);
  const quick = QUICK.filter(q => allowed.includes(q.id)).slice(0, 8);
  const quickKeys = new Set(quick.map(q => q.id + '|' + (q.section || '')));
  // Everything else the user can open, without repeating the quick actions.
  const groups = groupsFor(allowed)
    .map(g => ({ ...g, items: g.items.filter(i => !quickKeys.has(i.id + '|' + (i.section || '')) && !(i.section && quickKeys.has(i.id + '|') ) && !(!i.section && [...quickKeys].some(k => k.startsWith(i.id + '|')))) }))
    .filter(g => g.items.length);
  const firstName = String(user?.name || '').split(' ')[0] || 'there';

  return (
    <div className="pb-6">
      <section className="m-hero relative overflow-hidden px-5 pt-[calc(env(safe-area-inset-top)+18px)] pb-24 text-white">
        <div className="m-orb m-orb-a" /><div className="m-orb m-orb-b" />
        <div className="relative flex items-center justify-between">
          <button type="button" onClick={onAvatar} className="flex items-center gap-3 text-left" aria-label="Open my profile">
            {avatar}
            <div>
              <p className="text-[12px] text-blue-200 font-semibold">{greeting},</p>
              <p className="text-lg font-black leading-tight">{firstName} 👋</p>
            </div>
          </button>
          {allowed.includes('approvals') && (
            <button type="button" onClick={() => onOpen('approvals')} aria-label="Approvals" className="relative grid place-items-center w-11 h-11 rounded-2xl bg-white/10 border border-white/15 backdrop-blur">
              <Bell size={19} />
              {pendingApprovals > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-[10px] font-black grid place-items-center ring-2 ring-blue-900">{pendingApprovals}</span>}
            </button>
          )}
        </div>
        <div className="relative mt-4 flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-1">{roleLabel}</span>
          <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-1 truncate max-w-[60vw]">{assignment}</span>
          <span className="rounded-full bg-emerald-400/20 border border-emerald-300/30 text-emerald-100 px-2.5 py-1 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />{now.toLocaleTimeString('en-GH', { timeZone: 'Africa/Accra', hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </section>

      <div className="relative -mt-20 px-4 space-y-5">
        {seesMoney ? (
          <section className="m-card m-rise rounded-[26px] bg-white p-5 shadow-xl shadow-blue-950/10 border border-slate-100">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-black tracking-widest text-slate-400 flex items-center gap-1.5"><CalendarDays size={13} /> TODAY'S SALES</p>
              {allowed.includes('cash') && <button type="button" onClick={() => onOpen('cash')} className="text-[11px] font-black text-blue-700 flex items-center">Cash Flow <ChevronRight size={13} /></button>}
            </div>
            {d ? <p className="mt-1 text-[34px] leading-none font-black tracking-tight text-slate-900">{money(d.todayRevenue)}</p>
              : <div className="mt-2 h-9 w-44 rounded-xl m-skeleton" />}
            {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { icon: TrendingUp, label: 'This period', value: d && money(d.revenue), tint: 'bg-blue-50 text-blue-700' },
                { icon: Receipt, label: 'Expenses', value: d && money(d.expenses), tint: 'bg-rose-50 text-rose-700' },
                { icon: PackageX, label: 'Low stock', value: d && String(d.lowStockCount ?? 0), tint: 'bg-amber-50 text-amber-700' },
              ].map(k => (
                <div key={k.label} className={`rounded-2xl ${k.tint} px-2.5 py-2.5`}>
                  <k.icon size={14} />
                  <p className="mt-1 text-[13px] font-black truncate">{k.value ?? '—'}</p>
                  <p className="text-[10px] font-bold opacity-70">{k.label}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="m-card m-rise rounded-[26px] bg-white p-5 shadow-xl shadow-blue-950/10 border border-slate-100">
            <p className="text-[11px] font-black tracking-widest text-slate-400 flex items-center gap-1.5"><Sparkles size={13} /> READY TO WORK</p>
            <p className="mt-1 text-xl font-black text-slate-900">Have a great shift, {firstName}.</p>
            <p className="mt-1 text-xs text-slate-500">Your tools for {assignment} are below.</p>
          </section>
        )}

        {quick.length > 0 && (
          <section className="m-rise" style={{ animationDelay: '60ms' }}>
            <h3 className="px-1 mb-3 text-[13px] font-black text-slate-800">Quick actions</h3>
            <div className="grid grid-cols-4 gap-y-4 gap-x-2">
              {quick.map(q => { const m = itemMeta(q.id, q.section); return <Tile key={q.id + (q.section || '')} icon={m.icon} color={m.color} label={q.label} badge={q.id === 'approvals' ? pendingApprovals : 0} onClick={() => onOpen(q.id, q.section)} />; })}
            </div>
          </section>
        )}

        {d?.alerts?.length > 0 && (
          <section className="m-rise rounded-3xl bg-amber-50 border border-amber-100 p-4" style={{ animationDelay: '100ms' }}>
            <h3 className="text-[13px] font-black text-amber-900 mb-2">Needs attention</h3>
            <ul className="space-y-1.5">{d.alerts.slice(0, 4).map((a, i) => <li key={i} className="text-xs font-semibold text-amber-900 flex gap-2"><span>{a.i}</span><span>{a.m}</span></li>)}</ul>
          </section>
        )}

        {groups.map((g, gi) => (
          <section key={g.key} className="m-rise rounded-3xl bg-white border border-slate-100 p-4 shadow-sm" style={{ animationDelay: `${120 + gi * 40}ms` }}>
            <div className="flex items-center gap-2 mb-3.5">
              <span className="w-1.5 h-4 rounded-full" style={{ background: g.color }} />
              <h3 className="text-[13px] font-black text-slate-800">{g.name}</h3>
            </div>
            <div className="grid grid-cols-4 gap-y-4 gap-x-2">
              {g.items.map(i => <Tile key={i.id + (i.section || '')} icon={i.icon} color={g.color} label={i.label} badge={i.id === 'approvals' ? pendingApprovals : 0} onClick={() => onOpen(i.id, i.section)} />)}
            </div>
          </section>
        ))}

        {d?.recentTransactions?.length > 0 && (
          <section className="m-rise rounded-3xl bg-white border border-slate-100 p-4 shadow-sm">
            <h3 className="text-[13px] font-black text-slate-800 mb-2">Recent sales</h3>
            <ul className="divide-y divide-slate-100">
              {d.recentTransactions.map(t => (
                <li key={t.id} className="py-2.5 flex items-center gap-3">
                  <span className="grid place-items-center w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600"><ShoppingCart size={16} /></span>
                  <div className="min-w-0 flex-1"><p className="text-xs font-bold text-slate-800 truncate">{t.item || t.id}</p><p className="text-[10px] text-slate-400">{t.id} · {t.mth} · {t.time}</p></div>
                  <p className="text-sm font-black text-slate-900">{money(t.amt)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

export default function MobileShell({
  user, roleLabel, roleColor, assignment, initials, allowedModules, active, section, onNavigate, renderView,
  pendingApprovals = 0, onProfile, onChangePassword, onSignOut, onWebsite, greeting, now,
}) {
  const [screen, setScreen] = useState(() => sessionStorage.getItem('admabs_phone_screen') === 'module' ? 'module' : 'home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [meOpen, setMeOpen] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => { sessionStorage.setItem('admabs_phone_screen', screen); }, [screen]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen, active, section]);

  const open = (id, sec) => { onNavigate(id, sec); setScreen('module'); setMenuOpen(false); setQuery(''); };
  const meta = itemMeta(active, section);
  const sell = SELL_ORDER.find(s => allowedModules.includes(s.id));
  const groups = useMemo(() => groupsFor(allowedModules), [allowedModules.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = query.trim() ? groups.flatMap(g => g.items.map(i => ({ ...i, color: g.color, group: g.name }))).filter(i => `${i.label} ${i.full || ''} ${i.group}`.toLowerCase().includes(query.trim().toLowerCase())) : null;
  const sectionsOf = id => MENU_GROUPS.flatMap(g => g.items).filter(i => i.id === id && i.section);

  const avatar = (
    <span className={`grid place-items-center w-11 h-11 rounded-2xl ${roleColor} text-white text-sm font-black overflow-hidden ring-2 ring-white/30`}>
      {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" /> : initials}
    </span>
  );

  const tabs = [
    { key: 'home', label: 'Home', icon: Home, on: screen === 'home', go: () => setScreen('home') },
    ...(sell ? [{ key: 'sell', label: sell.label, icon: itemMeta(sell.id).icon, on: screen === 'module' && active === sell.id, go: () => open(sell.id, itemMeta(sell.id).section) }] : []),
    { key: 'menu', label: 'Menu', icon: LayoutGrid, center: true, go: () => setMenuOpen(true) },
    ...(allowedModules.includes('approvals') ? [{ key: 'appr', label: 'Approvals', icon: ClipboardList, badge: pendingApprovals, on: screen === 'module' && active === 'approvals', go: () => open('approvals') }] : []),
    { key: 'me', label: 'Me', icon: UserRound, go: () => setMeOpen(true) },
  ];

  return (
    <div className="admabs-app admabs-phone min-h-[100dvh] bg-slate-100" style={{ fontFamily: 'system-ui,-apple-system,"Segoe UI",sans-serif' }}>
      {screen === 'home' ? (
        <HomeScreen user={user} greeting={greeting} now={now} assignment={assignment} roleLabel={roleLabel} allowed={allowedModules}
          onOpen={open} pendingApprovals={pendingApprovals} onAvatar={() => setMeOpen(true)} avatar={avatar} />
      ) : (
        <>
          <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-xl border-b border-slate-200/70 pt-[env(safe-area-inset-top)]">
            <div className="flex items-center gap-3 px-3 py-2.5">
              <button type="button" onClick={() => setScreen('home')} aria-label="Back to home" className="grid place-items-center w-10 h-10 rounded-2xl bg-slate-100 text-slate-700"><ArrowLeft size={18} /></button>
              <span className="grid place-items-center w-9 h-9 rounded-xl text-white" style={{ background: meta.color }}><meta.icon size={17} /></span>
              <div className="min-w-0 flex-1">
                <h1 className="text-[15px] font-black text-slate-900 truncate">{SECTIONED.has(active) ? meta.group : (meta.full || meta.label)}</h1>
                <p className="text-[11px] text-slate-400 truncate">{SECTIONED.has(active) ? section : assignment}</p>
              </div>
            </div>
            {SHELL_CHIPS.has(active) && (
              <nav className="m-chips flex gap-2 overflow-x-auto px-3 pb-2.5" aria-label="Sections">
                {sectionsOf(active).map(i => {
                  const on = i.section === section;
                  return (
                    <button key={i.section} type="button" onClick={() => onNavigate(active, i.section)}
                      className={`shrink-0 flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border ${on ? 'text-white border-transparent shadow' : 'bg-white text-slate-600 border-slate-200'}`}
                      style={on ? { background: meta.color } : undefined}>
                      <i.icon size={13} />{i.label}
                    </button>
                  );
                })}
              </nav>
            )}
          </header>
          <main className="m-module px-3 pt-3 pb-4">{renderView()}</main>
        </>
      )}

      <div className="h-[calc(env(safe-area-inset-bottom)+84px)]" />
      <nav className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(env(safe-area-inset-bottom)+8px)]" aria-label="Main">
        <div className="m-tabbar mx-auto max-w-md flex items-end justify-around rounded-[26px] bg-white/90 backdrop-blur-xl border border-slate-200/80 shadow-[0_12px_40px_-12px_rgba(15,23,42,.35)] px-2 pt-2 pb-2">
          {tabs.map(t => t.center ? (
            <button key={t.key} type="button" onClick={t.go} aria-label="All modules" className="-mt-7 flex flex-col items-center gap-1">
              <span className="grid place-items-center w-14 h-14 rounded-[20px] bg-gradient-to-br from-blue-700 via-blue-800 to-indigo-900 text-white shadow-lg shadow-blue-900/40 ring-4 ring-slate-100"><t.icon size={22} /></span>
              <span className="text-[10px] font-black text-slate-500">{t.label}</span>
            </button>
          ) : (
            <button key={t.key} type="button" onClick={t.go} className={`relative flex flex-col items-center gap-1 w-16 py-1 rounded-2xl ${t.on ? 'text-blue-800' : 'text-slate-400'}`} aria-current={t.on ? 'page' : undefined}>
              <span className={`grid place-items-center w-10 h-7 rounded-full ${t.on ? 'bg-blue-100' : ''}`}><t.icon size={19} strokeWidth={t.on ? 2.5 : 2} /></span>
              <span className="text-[10px] font-black">{t.label}</span>
              {t.badge > 0 && <span className="absolute top-0 right-3 min-w-[16px] h-4 px-1 rounded-full bg-orange-500 text-white text-[9px] font-black grid place-items-center">{t.badge}</span>}
            </button>
          ))}
        </div>
      </nav>

      {menuOpen && (
        <Sheet title="All modules" onClose={() => { setMenuOpen(false); setQuery(''); }}>
          <label className="flex items-center gap-2 rounded-2xl bg-slate-100 px-3.5 py-3 mb-4">
            <Search size={16} className="text-slate-400" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a page…" className="flex-1 bg-transparent text-sm outline-none text-slate-800" />
          </label>
          {found ? (
            <ul className="space-y-1 pb-2">
              {found.length ? found.map(i => (
                <li key={i.id + (i.section || '')}><button type="button" onClick={() => open(i.id, i.section)} className="w-full flex items-center gap-3 rounded-2xl px-2 py-2.5 hover:bg-slate-50 text-left">
                  <span className="grid place-items-center w-10 h-10 rounded-xl text-white" style={{ background: i.color }}><i.icon size={17} /></span>
                  <span className="flex-1"><span className="block text-sm font-bold text-slate-800">{i.full || i.label}</span><span className="block text-[11px] text-slate-400">{i.group}</span></span>
                  <ChevronRight size={16} className="text-slate-300" />
                </button></li>
              )) : <li className="text-sm text-slate-400 py-6 text-center">No page matches “{query}”.</li>}
            </ul>
          ) : groups.map(g => (
            <section key={g.key} className="mb-5">
              <p className="text-[11px] font-black tracking-widest mb-3" style={{ color: g.color }}>{g.name.toUpperCase()}</p>
              <div className="grid grid-cols-4 gap-y-4 gap-x-2">
                {g.items.map(i => <Tile key={i.id + (i.section || '')} icon={i.icon} color={g.color} label={i.label} badge={i.id === 'approvals' ? pendingApprovals : 0} onClick={() => open(i.id, i.section)} />)}
              </div>
            </section>
          ))}
        </Sheet>
      )}

      {meOpen && (
        <Sheet title="My account" onClose={() => setMeOpen(false)}>
          <div className="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-800 p-4 text-white mb-4">
            <span className={`grid place-items-center w-16 h-16 rounded-2xl ${roleColor} text-lg font-black overflow-hidden ring-2 ring-white/30`}>{user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" /> : initials}</span>
            <div className="min-w-0"><p className="text-base font-black truncate">{user?.name}</p><p className="text-xs text-blue-200">{roleLabel}</p><p className="text-[11px] text-blue-300 truncate">{assignment}</p></div>
          </div>
          <ul className="rounded-3xl border border-slate-100 divide-y divide-slate-100 overflow-hidden mb-3">
            {[
              { icon: Camera, label: 'Profile picture', go: () => { setMeOpen(false); onProfile(); } },
              { icon: Lock, label: 'Change password', go: () => { setMeOpen(false); onChangePassword(); } },
              ...(onWebsite ? [{ icon: Globe, label: 'Company website', go: () => { setMeOpen(false); onWebsite(); } }] : []),
            ].map(r => (
              <li key={r.label}><button type="button" onClick={r.go} className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50">
                <span className="grid place-items-center w-9 h-9 rounded-xl bg-slate-100 text-slate-600"><r.icon size={16} /></span>
                <span className="flex-1 text-sm font-bold text-slate-800">{r.label}</span><ChevronRight size={16} className="text-slate-300" />
              </button></li>
            ))}
          </ul>
          <button type="button" onClick={() => { setMeOpen(false); onSignOut(); }} className="w-full flex items-center justify-center gap-2 rounded-2xl bg-rose-50 text-rose-700 py-3.5 text-sm font-black mb-2"><LogOut size={16} /> Sign out</button>
        </Sheet>
      )}
    </div>
  );
}
