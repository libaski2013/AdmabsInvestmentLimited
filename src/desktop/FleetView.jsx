import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Truck, Radio, Navigation, PauseCircle, WifiOff, Bell, RefreshCw, MapPin, Route, Gauge, Clock, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';

export const FLEET_SECTIONS = ['Live Map', 'Vehicles', 'Trips', 'Alerts'];

const STATUS = {
  moving: { label: 'Moving', color: '#16a34a', bg: 'bg-green-100 text-green-800' },
  idle: { label: 'Idle', color: '#f59e0b', bg: 'bg-amber-100 text-amber-800' },
  parked: { label: 'Parked', color: '#2563eb', bg: 'bg-blue-100 text-blue-800' },
  waiting: { label: 'No GPS yet', color: '#64748b', bg: 'bg-slate-100 text-slate-700' },
  offline: { label: 'Offline', color: '#94a3b8', bg: 'bg-gray-100 text-gray-600' },
  disabled: { label: 'Disabled', color: '#475569', bg: 'bg-gray-200 text-gray-700' },
};
const when = v => (v ? new Date(v).toLocaleString('en-GH', { timeZone: 'Africa/Accra', dateStyle: 'medium', timeStyle: 'short' }) : '—');
const ago = v => {
  if (!v) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(v)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
const hours = s => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`);
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const localInput = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function Badge({ status }) {
  const s = STATUS[status] || STATUS.offline;
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${s.bg}`}><span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />{s.label}</span>;
}

// MapLibre is loaded only when a map is shown, to keep the rest of the app light.
function FleetMap({ devices, selected, onSelect, route, height = 460 }) {
  const box = useRef(null), map = useRef(null), lib = useRef(null), markers = useRef(new Map());
  const [ready, setReady] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [maplibre, config] = await Promise.all([import('maplibre-gl'), api.fleetMapConfig(), import('maplibre-gl/dist/maplibre-gl.css')]);
        if (cancelled || !box.current) return;
        lib.current = maplibre.default || maplibre;
        map.current = new lib.current.Map({
          container: box.current,
          style: { version: 8, sources: { street: { type: 'raster', tiles: [config.street], tileSize: 256, attribution: config.streetAttribution } }, layers: [{ id: 'street', type: 'raster', source: 'street' }] },
          center: [-1.0232, 7.9465], zoom: 6, attributionControl: { compact: true },
        });
        map.current.addControl(new lib.current.NavigationControl({ showCompass: false }), 'top-right');
        map.current.on('load', () => !cancelled && setReady(true));
      } catch (e) { if (!cancelled) setError(e.message || 'Map could not load'); }
    })();
    return () => { cancelled = true; markers.current.forEach(m => m.remove()); markers.current.clear(); map.current?.remove(); map.current = null; };
  }, []);

  // Vehicle markers
  useEffect(() => {
    if (!ready) return;
    const seen = new Set();
    for (const d of devices) {
      if (!d.position) continue;
      seen.add(d.id);
      const s = STATUS[d.status] || STATUS.offline;
      let m = markers.current.get(d.id);
      if (!m) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'fleet-pin';
        el.onclick = e => { e.stopPropagation(); onSelect(d.id); };
        m = new lib.current.Marker({ element: el, anchor: 'bottom' }).setLngLat([d.position.lon, d.position.lat]).addTo(map.current);
        markers.current.set(d.id, m);
      }
      const el = m.getElement();
      el.style.setProperty('--pin', s.color);
      el.classList.toggle('is-selected', d.id === selected);
      el.classList.toggle('is-stale', !!d.position_stale);
      el.title = `${d.name} · ${s.label}`;
      el.innerHTML = `<span>${(d.name || '?').replace(/[<>&"]/g, '').slice(0, 18)}</span>`;
      m.setLngLat([d.position.lon, d.position.lat]);
    }
    for (const [id, m] of markers.current) if (!seen.has(id)) { m.remove(); markers.current.delete(id); }
  }, [devices, selected, ready, onSelect]);

  // Fit to fleet once, then follow the selected vehicle
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const pts = devices.filter(d => d.position).map(d => [d.position.lon, d.position.lat]);
    const chosen = devices.find(d => d.id === selected && d.position);
    if (chosen) map.current.easeTo({ center: [chosen.position.lon, chosen.position.lat], zoom: Math.max(map.current.getZoom(), 13) });
    else if (!fitted.current && pts.length) {
      fitted.current = true;
      if (pts.length === 1) map.current.jumpTo({ center: pts[0], zoom: 13 });
      else { const b = pts.reduce((acc, p) => acc.extend(p), new lib.current.LngLatBounds(pts[0], pts[0])); map.current.fitBounds(b, { padding: 60, maxZoom: 14, duration: 0 }); }
    }
  }, [ready, selected, devices]);

  // Trip route
  useEffect(() => {
    if (!ready) return;
    const m = map.current;
    if (m.getLayer('route')) m.removeLayer('route');
    if (m.getSource('route')) m.removeSource('route');
    if (route?.length > 1) {
      const coords = route.map(p => [p.lon, p.lat]);
      m.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } } });
      m.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#dc2626', 'line-width': 4, 'line-opacity': 0.85 } });
      const b = coords.reduce((acc, p) => acc.extend(p), new lib.current.LngLatBounds(coords[0], coords[0]));
      m.fitBounds(b, { padding: 50, maxZoom: 15 });
    }
  }, [route, ready]);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-slate-100" style={{ height }}>
      <div ref={box} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      {!ready && !error && <div className="absolute inset-0 grid place-items-center text-xs text-gray-500">Loading map…</div>}
      {error && <div className="absolute inset-0 grid place-items-center text-xs text-red-600 p-4 text-center">{error}</div>}
    </div>
  );
}

export default function FleetView({ section = 'Live Map', onSection }) {
  const [status, setStatus] = useState(null);
  const [overview, setOverview] = useState(null);
  const [devices, setDevices] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [openOnly, setOpenOnly] = useState(true);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const [o, d] = await Promise.all([api.fleetOverview(), api.fleetDevices()]);
      setOverview(o); setDevices(d); setUpdatedAt(new Date()); setError('');
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { api.fleetStatus().then(setStatus).catch(e => setError(e.message)); }, []);
  useEffect(() => {
    if (!status?.configured) return;
    refresh();
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
    return () => clearInterval(t);
  }, [status?.configured]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!status?.configured || section !== 'Alerts') return;
    api.fleetAlerts(openOnly).then(setAlerts).catch(e => setError(e.message));
  }, [status?.configured, section, openOnly, updatedAt]);

  if (!status && !error) return <p className="text-sm text-gray-400">Connecting to Babstech Tracking…</p>;
  if (status && !status.configured) return (
    <div className="max-w-xl bg-white border rounded-2xl p-6 space-y-3">
      <div className="flex items-center gap-3"><span className="w-10 h-10 rounded-xl bg-cyan-600 text-white grid place-items-center"><Truck size={18} /></span><div><h2 className="font-black text-blue-950">Fleet Tracking is not connected yet</h2><p className="text-xs text-gray-500">Powered by Babstech Tracking</p></div></div>
      <ol className="text-sm text-gray-600 list-decimal pl-5 space-y-1">
        <li>In Babstech Tracking: Companies → Admabs Investment → <b>Integrations</b> → Create key.</li>
        <li>In Railway (Admabs service) → Variables: add <code className="bg-gray-100 px-1 rounded">TRACKING_API_KEY</code> with that key.</li>
        <li>Give staff the <b>fleet › view</b> privilege under Staff Directory.</li>
      </ol>
    </div>
  );

  const counts = [
    { label: 'Vehicles', value: overview?.devices ?? devices.length, icon: Truck, tone: 'from-blue-900 to-blue-700' },
    { label: 'Online', value: overview?.online ?? 0, icon: Radio, tone: 'from-cyan-700 to-cyan-500' },
    { label: 'Moving', value: overview?.moving ?? 0, icon: Navigation, tone: 'from-green-700 to-green-500' },
    { label: 'Idle', value: overview?.idle ?? 0, icon: PauseCircle, tone: 'from-amber-600 to-amber-400' },
    { label: 'Offline', value: overview?.offline ?? 0, icon: WifiOff, tone: 'from-slate-600 to-slate-400' },
  ];

  return (
    <div className="space-y-5">
      <style>{`.fleet-pin{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;transform:translateY(2px)}.fleet-pin span{font:800 10px system-ui;color:#fff;background:var(--pin);padding:3px 7px;border-radius:999px;box-shadow:0 4px 12px rgba(0,0,0,.25);white-space:nowrap;border:2px solid #fff}.fleet-pin::after{content:'';width:10px;height:10px;margin-top:-3px;background:var(--pin);border:2px solid #fff;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,.3)}.fleet-pin.is-stale span{opacity:.6;font-style:italic}.fleet-pin.is-selected span{outline:3px solid #dc2626;outline-offset:1px}`}</style>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-blue-950">Fleet Tracking · {section}</h2>
          <p className="text-xs text-gray-500 flex items-center gap-1.5"><ShieldCheck size={12} className="text-green-600" /> Admabs vehicles only · read-only view from Babstech Tracking · updated {updatedAt ? ago(updatedAt) : '…'}</p>
        </div>
        <div className="flex gap-2">
          {FLEET_SECTIONS.map(s => <button key={s} onClick={() => onSection?.(s)} className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${s === section ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-gray-600 border-gray-200'}`}>{s}</button>)}
          <button onClick={refresh} title="Refresh now" className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-gray-600"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /></button>
        </div>
      </div>
      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-100 rounded-xl p-3">{error}</p>}

      {section === 'Live Map' && <>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {counts.map(c => { const I = c.icon; return <div key={c.label} className={`rounded-2xl p-4 text-white bg-gradient-to-br ${c.tone} shadow-sm`}><div className="flex items-center justify-between"><p className="text-xs font-bold opacity-80 uppercase tracking-wide">{c.label}</p><I size={16} className="opacity-80" /></div><p className="text-2xl font-black mt-1">{c.value}</p></div>; })}
        </div>
        <div className="grid xl:grid-cols-[1fr_320px] gap-4">
          <FleetMap devices={devices} selected={selected} onSelect={setSelected} />
          <div className="bg-white border rounded-2xl overflow-hidden flex flex-col" style={{ maxHeight: 460 }}>
            <div className="px-4 py-3 border-b flex items-center justify-between"><p className="font-black text-sm text-blue-950">Vehicles</p>{selected && <button onClick={() => setSelected(null)} className="text-xs font-bold text-blue-700">Show all</button>}</div>
            <div className="overflow-y-auto divide-y">
              {devices.length === 0 && <p className="p-4 text-xs text-gray-400">No Admabs vehicles are registered in Babstech Tracking yet.</p>}
              {devices.map(d => <button key={d.id} onClick={() => setSelected(d.id === selected ? null : d.id)} className={`w-full text-left px-4 py-3 hover:bg-blue-50 ${d.id === selected ? 'bg-blue-50' : ''}`}>
                <div className="flex items-center justify-between gap-2"><p className="font-bold text-sm text-gray-900 truncate">{d.name}</p><Badge status={d.status} /></div>
                <p className="text-xs text-gray-500 mt-0.5">{d.registration_number || d.identifier}{d.driver_name ? ` · ${d.driver_name}` : ''}</p>
                <p className="text-xs text-gray-400 mt-0.5">{d.position ? `${Math.round(d.position.speed)} km/h · GPS ${ago(d.position.recorded_at)}` : 'Waiting for first GPS fix'}</p>
              </button>)}
            </div>
          </div>
        </div>
      </>}

      {section === 'Vehicles' && <div className="bg-white border rounded-2xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50"><tr>{['Vehicle', 'Registration', 'Status', 'Speed', 'Speed limit', 'Ignition', 'Fuel', 'Driver', 'Last GPS fix', 'Last contact', ''].map(h => <th key={h} className="p-3 text-left text-gray-400 uppercase">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {devices.map(d => <tr key={d.id}>
              <td className="p-3 font-bold text-gray-900">{d.name}<p className="font-normal text-gray-400">{d.identifier}</p></td>
              <td className="p-3">{d.registration_number || '—'}</td>
              <td className="p-3"><Badge status={d.status} /></td>
              <td className="p-3">{d.position ? `${Math.round(d.position.speed)} km/h` : '—'}</td>
              <td className="p-3">{d.speed_limit} km/h</td>
              <td className="p-3">{d.position?.ignition == null ? '—' : d.position.ignition ? 'On' : 'Off'}</td>
              <td className="p-3">{d.position?.fuel == null ? '—' : `${Math.round(d.position.fuel)}%`}</td>
              <td className="p-3">{d.driver_name || '—'}</td>
              <td className="p-3">{when(d.position?.recorded_at)}</td>
              <td className="p-3">{ago(d.last_received_at)}</td>
              <td className="p-3 whitespace-nowrap"><button onClick={() => { setSelected(d.id); onSection?.('Live Map'); }} className="text-blue-700 font-bold inline-flex items-center gap-1"><MapPin size={12} />Map</button> <button onClick={() => { setSelected(d.id); onSection?.('Trips'); }} className="ml-2 text-blue-700 font-bold inline-flex items-center gap-1"><Route size={12} />Trips</button></td>
            </tr>)}
            {devices.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-gray-400">No Admabs vehicles are registered in Babstech Tracking yet.</td></tr>}
          </tbody>
        </table>
      </div>}

      {section === 'Trips' && <Trips devices={devices} selected={selected} setSelected={setSelected} />}

      {section === 'Alerts' && <div className="space-y-3">
        <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-600"><input type="checkbox" checked={openOnly} onChange={e => setOpenOnly(e.target.checked)} />Only unacknowledged</label>
        <div className="bg-white border rounded-2xl divide-y">
          {alerts.length === 0 && <p className="p-6 text-center text-xs text-gray-400">No alerts.</p>}
          {alerts.map(a => <div key={a.id} className="p-4 flex items-start gap-3">
            <span className={`w-8 h-8 rounded-xl grid place-items-center flex-shrink-0 ${a.acknowledged_at ? 'bg-gray-100 text-gray-500' : 'bg-red-100 text-red-600'}`}><Bell size={14} /></span>
            <div className="min-w-0 flex-1"><p className="text-sm font-bold text-gray-900">{a.message}</p><p className="text-xs text-gray-500">{a.device_name} · {a.type} · {when(a.recorded_at)}</p></div>
            <span className="text-xs font-bold text-gray-400">{a.acknowledged_at ? 'Acknowledged' : 'Open'}</span>
          </div>)}
        </div>
        <p className="text-xs text-gray-400">Alerts are acknowledged by Babstech operations staff.</p>
      </div>}
    </div>
  );
}

function Trips({ devices, selected, setSelected }) {
  const [from, setFrom] = useState(localInput(dayStart()));
  const [to, setTo] = useState(localInput(new Date()));
  const [data, setData] = useState(null), [points, setPoints] = useState([]), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const device = devices.find(d => d.id === selected);
  const load = async () => {
    if (!selected) return;
    setBusy(true); setErr('');
    try {
      const a = new Date(from).toISOString(), b = new Date(to).toISOString();
      const [t, h] = await Promise.all([api.fleetTrips(selected, a, b), api.fleetHistory(selected, a, b)]);
      setData(t); setPoints(h.points || []);
    } catch (e) { setErr(e.message); setData(null); setPoints([]); } finally { setBusy(false); }
  };
  useEffect(() => { setData(null); setPoints([]); if (selected) load(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = data?.summary;
  const mapDevices = useMemo(() => (device ? [device] : []), [device]);
  return (
    <div className="space-y-4">
      <div className="bg-white border rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-bold text-gray-500">Vehicle<select value={selected || ''} onChange={e => setSelected(e.target.value || null)} className="mt-1 block border rounded-xl p-2 bg-white text-sm min-w-[200px]"><option value="">Choose a vehicle</option>{devices.map(d => <option key={d.id} value={d.id}>{d.name}{d.registration_number ? ` · ${d.registration_number}` : ''}</option>)}</select></label>
        <label className="text-xs font-bold text-gray-500">From<input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} className="mt-1 block border rounded-xl p-2 text-sm" /></label>
        <label className="text-xs font-bold text-gray-500">To<input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} className="mt-1 block border rounded-xl p-2 text-sm" /></label>
        <button onClick={load} disabled={!selected || busy} className="px-4 py-2.5 bg-blue-900 text-white rounded-xl text-xs font-black disabled:opacity-50">{busy ? 'Loading…' : 'Load journeys'}</button>
      </div>
      {err && <p className="text-xs font-bold text-red-700 bg-red-50 rounded-xl p-3">{err}</p>}
      {summary && <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[[Route, 'Distance', `${summary.distance_km} km`], [Gauge, 'Top speed', `${Math.round(summary.max_speed_kmh)} km/h`], [Clock, 'Moving time', hours(summary.moving_seconds)], [MapPin, 'GPS points', summary.records]].map(([I, l, v]) =>
          <div key={l} className="bg-white border rounded-2xl p-4"><p className="text-xs text-gray-400 font-bold uppercase flex items-center gap-1.5"><I size={12} />{l}</p><p className="text-xl font-black text-blue-950 mt-1">{v}</p></div>)}
      </div>}
      {selected && <FleetMap devices={mapDevices} selected={null} onSelect={() => {}} route={points} height={380} />}
      {data && <div className="bg-white border rounded-2xl overflow-x-auto">
        <table className="w-full text-xs"><thead className="bg-gray-50"><tr>{['Started', 'Ended', 'Duration', 'Distance', 'Top speed'].map(h => <th key={h} className="p-3 text-left text-gray-400 uppercase">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{data.trips.map((t, i) => <tr key={i}><td className="p-3">{when(t.start)}</td><td className="p-3">{when(t.end)}</td><td className="p-3">{hours(t.observed_seconds)}</td><td className="p-3 font-bold">{t.distance_km} km</td><td className="p-3">{Math.round(t.max_speed_kmh)} km/h</td></tr>)}
            {data.trips.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-gray-400">No journeys in this period.</td></tr>}</tbody></table>
      </div>}
      {!selected && <p className="text-xs text-gray-400">Choose a vehicle to see its journeys.</p>}
    </div>
  );
}
