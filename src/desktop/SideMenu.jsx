import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard, ClipboardList, BarChart2, ShoppingCart, Users, Fuel, Gauge, ClipboardCheck,
  Building, CarFront, CreditCard, FileText, ArrowLeftRight, Cylinder, PieChart, Plug, Package,
  Truck, Wallet, Receipt, Landmark, Banknote, UserCheck, Clock, Award, Send, Settings, Globe,
  Wrench, Search, LogOut, ShoppingBasket, UtensilsCrossed, BedDouble, Map as MapIcon, Navigation, Bell, ListChecks, Route, PanelLeftClose, PanelLeftOpen, ChevronDown, Droplets, Briefcase, Store, Shield, ReceiptText,
} from 'lucide-react';
import { FUEL_SECTIONS } from '../FuelMenu.jsx';
import { FLEET_SECTIONS } from './FleetView.jsx';
import { RESTAURANT_SECTIONS, RESTAURANT_ICONS } from './RestaurantView.jsx';
import { HOTEL_SECTIONS, HOTEL_ICONS } from './HotelView.jsx';
import './side-menu.css';

// Pages grouped by what people are trying to do. Each group has its own colour.
// `id` is the module id used by DesktopApp; fuel tiles carry the fuel section too.
const FUEL_ICONS = {
  'Fuel Dashboard': Gauge, 'Fuel Sales': Droplets, 'Meter Readings': Gauge, 'Shift Reconciliation': ClipboardCheck,
  'Company Accounts': Building, 'Vehicles and Drivers': CarFront, 'Payments': CreditCard,
  'Statements and Invoices': FileText, 'Inter-station Fuel': ArrowLeftRight, 'Tanks and Stock': Cylinder,
  'Reports': PieChart, 'Integration Settings': Plug,
};

export const MENU_GROUPS = [
  { key: 'overview', name: 'Overview', color: '#3B82F6', icon: LayoutDashboard, items: [
    { id: 'dash', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'cash', label: 'Cash Flow', icon: Banknote },
    { id: 'approvals', label: 'Approvals', icon: ClipboardList },
    { id: 'rep', label: 'Reports', icon: BarChart2 },
  ] },
  { key: 'sales', name: 'Sales & Customers', color: '#EF4444', icon: ShoppingCart, items: [
    { id: 'sales', label: 'All Sales', full: 'All Sales Register', icon: ReceiptText },
    { id: 'pos', label: 'Point of Sale', full: 'Tyres, Rims & Batteries POS', icon: ShoppingCart },
    { id: 'mkt', label: 'Supermarket', full: 'Supermarket POS', icon: ShoppingBasket },
    { id: 'cust', label: 'Customers', icon: Users },
  ] },
  { key: 'restaurant', name: 'Restaurant', color: '#F43F5E', icon: UtensilsCrossed, items: RESTAURANT_SECTIONS.map(section => ({
    id: 'rest', section, label: section, full: `Restaurant · ${section}`, icon: RESTAURANT_ICONS[section] || UtensilsCrossed,
  })) },
  { key: 'hotel', name: 'Guest House', color: '#8B5CF6', icon: BedDouble, items: HOTEL_SECTIONS.map(section => ({
    id: 'hotel', section, label: section, full: `Guest House · ${section}`, icon: HOTEL_ICONS[section] || BedDouble,
  })) },
  { key: 'fuel', name: 'Fuel Station', color: '#F97316', icon: Fuel, items: FUEL_SECTIONS.map(section => ({
    id: 'fuel', section, label: section, full: `Fuel Station · ${section}`, icon: FUEL_ICONS[section] || Fuel,
  })) },
  { key: 'fleet', name: 'Fleet Tracking', color: '#06B6D4', icon: Navigation, items: FLEET_SECTIONS.map(section => ({
    id: 'fleet', section, label: section, full: `Fleet Tracking · ${section}`, icon: { 'Live Map': MapIcon, Vehicles: Truck, Trips: Route, Alerts: Bell }[section] || ListChecks,
  })) },
  { key: 'stock', name: 'Stock & Supply', color: '#14B8A6', icon: Package, items: [
    { id: 'inv', label: 'Inventory', icon: Package },
    { id: 'proc', label: 'Procurement', icon: Truck },
  ] },
  { key: 'money', name: 'Money', color: '#22C55E', icon: Landmark, items: [
    { id: 'fin', label: 'Finance', icon: Landmark },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'reconcile', label: 'Daily Close', full: 'Daily Reconciliation', icon: Wallet },
    { id: 'payroll', label: 'Payroll', icon: Banknote },
  ] },
  { key: 'people', name: 'People', color: '#A855F7', icon: Briefcase, items: [
    { id: 'staff', label: 'Staff', full: 'Staff Directory', icon: UserCheck },
    { id: 'attendance', label: 'Attendance', full: 'Attendance & Shifts', icon: Clock },
    { id: 'performance', label: 'Rewards', full: 'Performance & Rewards', icon: Award },
    { id: 'sms', label: 'SMS Centre', icon: Send },
  ] },
  { key: 'admin', name: 'Admin & Setup', color: '#64748B', icon: Settings, items: [
    { id: 'sett', label: 'Branches', full: 'Company & Branches', icon: Store },
    { id: 'website', label: 'Website', full: 'Website Manager', icon: Globe },
    { id: 'tools', label: 'Admin Tools', icon: Wrench },
  ] },
];

const isActive = (item, active, activeSection) => item.id === active && (!item.section || item.section === activeSection);

export default function SideMenu({
  open, onToggleOpen, allowedModules, active, activeSection, onNavigate, help = {},
  user, roleLabel, roleColor, assignment, initials, onProfile, onSignOut, onWebsite, pendingApprovals = 0,
}) {
  const allowedKey = allowedModules.join(',');
  const groups = useMemo(() => MENU_GROUPS
    .map(g => ({ ...g, items: g.items.filter(i => allowedModules.includes(i.id)) }))
    .filter(g => g.items.length), [allowedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const groupOf = id => groups.find(g => g.items.some(i => i.id === id))?.key;

  const [openKey, setOpenKey] = useState(() => groupOf(active) || groups[0]?.key);
  const [justOpened, setJustOpened] = useState(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);

  // Follow the current page: when it changes from elsewhere (header bell, restore), open its group.
  useEffect(() => { const k = groupOf(active); if (k) setOpenKey(k); }, [active, allowedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl/Cmd+K focuses the page search.
  useEffect(() => {
    const onKey = e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!open) onToggleOpen(); setTimeout(() => searchRef.current?.focus(), 50); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onToggleOpen]);

  const toggleGroup = key => {
    if (!open) { onToggleOpen(); setOpenKey(key); setJustOpened(key); return; }
    setOpenKey(k => (k === key ? null : key));
    setJustOpened(key);
  };

  const q = query.trim().toLowerCase();
  const results = q ? groups.flatMap(g => g.items
    .filter(i => `${i.label} ${i.full || ''} ${g.name} ${help[i.id] || ''}`.toLowerCase().includes(q))
    .map(i => ({ ...i, color: g.color }))) : [];

  const go = item => { onNavigate(item.id, item.section); if (q) setQuery(''); };

  const badgeFor = item => (item.id === 'approvals' && pendingApprovals > 0 ? pendingApprovals : null);
  const tile = (item, color, index) => {
    const Ic = item.icon;
    const on = isActive(item, active, activeSection);
    const badge = badgeFor(item);
    return (
      <li key={`${item.id}-${item.section || ''}`}><button type="button" onClick={() => go(item)}
        className={`asm-tile${on ? ' is-active' : ''}`} style={{ '--c': color, '--d': `${index * 30}ms` }}
        aria-current={on ? 'page' : undefined}
        title={`${item.full || item.label}${help[item.id] && !item.section ? ` — ${help[item.id]}` : ''}`}>
        <span className="asm-ico"><Ic size={15} /></span>
        <span className="asm-lbl">{item.label}</span>
        {badge && <span className="asm-badge">{badge}</span>}
      </button></li>
    );
  };

  return (
    <aside className={`asm${open ? '' : ' is-collapsed'}`}>
      <div className="asm-top">
        <div className="asm-brand">
          <img src="/admabs-app-icon.png" alt="ADMABS" />
          {open && <div className="asm-brand-txt"><b>ADMABS</b><small>Business Platform</small></div>}
          {open && onWebsite && <button type="button" className="asm-web" onClick={onWebsite} title="Back to the company website"><Globe size={14} /></button>}
        </div>
        {open && (
          <button type="button" className="asm-user" onClick={onProfile} title="My profile & password">
            <span className={`asm-av ${roleColor || ''}`}>{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}</span>
            <span className="asm-who"><b>{user?.name || roleLabel}</b><small>{user?.role === 'super_admin' && <Shield size={10} />} {roleLabel} · {assignment}</small></span>
          </button>
        )}
        {open && (
          <label className="asm-search">
            <Search size={14} />
            <input ref={searchRef} type="search" value={query} placeholder="Find a page…" aria-label="Find a page"
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && results[0]) { e.preventDefault(); go(results[0]); } if (e.key === 'Escape') setQuery(''); }} />
            {!q && <kbd>⌘K</kbd>}
          </label>
        )}
      </div>

      <nav className="asm-nav" aria-label="Main menu">
        {q ? (
          results.length
            ? <ul className="asm-grid asm-results" aria-label="Search results">{results.map((r, i) => tile(r, r.color, i))}</ul>
            : <p className="asm-empty">No page matches “{query}”</p>
        ) : groups.map(g => {
          const isOpen = open && openKey === g.key;
          const hasActive = g.items.some(i => i.id === active);
          const GIc = g.icon;
          const groupBadge = g.items.some(i => i.id === 'approvals') && pendingApprovals > 0;
          return (
            <section key={g.key} className={`asm-group${isOpen ? ' is-open' : ''}${hasActive ? ' has-active' : ''}${justOpened === g.key ? ' just-opened' : ''}`} style={{ '--c': g.color }}>
              <button type="button" className="asm-head" onClick={() => toggleGroup(g.key)} aria-expanded={isOpen} aria-label={g.name} title={g.name}>
                <span className="asm-gico"><GIc size={16} />{!open && groupBadge && <i className="asm-dot" />}</span>
                {open && <>
                  <span className="asm-gname">{g.name}</span>
                  {groupBadge && !isOpen ? <span className="asm-badge static">{pendingApprovals}</span> : <span className="asm-count">{g.items.length}</span>}
                  <ChevronDown size={13} className="asm-arrow" />
                </>}
              </button>
              {open && (
                <div className="asm-body" inert={isOpen ? undefined : ''} aria-hidden={!isOpen}>
                  <ul className="asm-grid" aria-label={`${g.name} sections`}>{g.items.map((item, i) => tile(item, g.color, i))}</ul>
                </div>
              )}
            </section>
          );
        })}
      </nav>

      <div className="asm-foot">
        <button type="button" className="asm-foot-btn danger" onClick={onSignOut} title="Sign out"><LogOut size={14} />{open && <span>Sign out</span>}</button>
        <button type="button" className="asm-foot-btn" onClick={onToggleOpen} title={open ? 'Collapse menu' : 'Expand menu'}>
          {open ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}{open && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
