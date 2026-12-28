import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { mapAssetIcon } from './fleet-icons.js';

// Fleet map for the Admabs app.
// Default: Google road map, using the Google Maps key configured in Babstech Tracking.
// Fallback: open street map (MapLibre) when Google is not configured or rejects the key.
// Each vehicle shows its name with the Babstech top-view vehicle icon underneath,
// turned to the direction of travel.

const STATUS_COLOR = { moving: '#16a34a', idle: '#f59e0b', parked: '#2563eb', waiting: '#64748b', offline: '#94a3b8', disabled: '#475569' };
const GHANA = { lat: 7.9465, lng: -1.0232 };
const clean = v => String(v ?? '').replace(/[<>&"']/g, '').slice(0, 24);

function pinHtml(d, selected, custom) {
  const heading = Number.isFinite(d.position?.heading) ? d.position.heading : 0;
  const color = STATUS_COLOR[d.status] || STATUS_COLOR.offline;
  return `<span class="fleet-name" style="--pin:${color}">${clean(d.name)}</span>`
    + `<span class="fleet-car${selected ? ' is-selected' : ''}" style="--pin:${color};transform:rotate(${heading}deg)">${mapAssetIcon(d.category || 'vehicle', custom)}</span>`;
}
function pinElement(d, onSelect) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'fleet-pin';
  el.onclick = e => { e.stopPropagation(); onSelect(d.id); };
  return el;
}
function paint(el, d, selected, custom) {
  el.title = `${d.name} · ${d.status}${d.position ? ` · ${Math.round(d.position.speed)} km/h` : ''}`;
  el.classList.toggle('is-stale', !!d.position_stale);
  el.style.zIndex = selected ? 10 : 1;
  const html = pinHtml(d, selected, custom);
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

// ---- Google Maps -----------------------------------------------------------------
let googleLoad = null, googleRejected = false;
function loadGoogle(key) {
  if (googleRejected) return Promise.reject(new Error('Google Maps rejected the key'));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (googleLoad) return googleLoad;
  googleLoad = new Promise((resolve, reject) => {
    const cb = '__admabsGoogleReady';
    const timer = setTimeout(() => reject(new Error('Google Maps took too long to load')), 15000);
    window[cb] = () => { clearTimeout(timer); resolve(window.google.maps); };
    window.gm_authFailure = () => { googleRejected = true; window.dispatchEvent(new Event('admabs-google-rejected')); };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&callback=${cb}&loading=async`;
    s.async = true;
    s.onerror = () => { clearTimeout(timer); googleLoad = null; reject(new Error('Google Maps could not be loaded')); };
    document.head.appendChild(s);
  });
  return googleLoad;
}

function googleEngine(maps, container, onSelect) {
  const map = new maps.Map(container, {
    center: GHANA, zoom: 7, mapTypeId: 'roadmap', mapTypeControl: false, streetViewControl: false,
    fullscreenControl: true, clickableIcons: false, gestureHandling: 'greedy',
  });
  class Pin extends maps.OverlayView {
    constructor(el) { super(); this.el = el; this.pos = null; }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.el); }
    draw() {
      const projection = this.getProjection();
      if (!this.pos || !projection) return; // Google calls draw() again once the map is ready
      const p = projection.fromLatLngToDivPixel(this.pos);
      if (p) { this.el.style.left = `${p.x}px`; this.el.style.top = `${p.y}px`; }
    }
    onRemove() { this.el.remove(); }
    move(lat, lng) { this.pos = new maps.LatLng(lat, lng); this.draw(); }
  }
  const pins = new Map();
  let route = null;
  return {
    kind: 'google',
    setType: type => map.setMapTypeId(type === 'satellite' ? 'hybrid' : 'roadmap'),
    sync(devices, selected, custom) {
      const seen = new Set();
      for (const d of devices) {
        if (!d.position) continue;
        seen.add(d.id);
        let pin = pins.get(d.id);
        if (!pin) { pin = new Pin(pinElement(d, onSelect)); pin.setMap(map); pins.set(d.id, pin); }
        paint(pin.el, d, d.id === selected, custom);
        pin.move(d.position.lat, d.position.lon);
      }
      for (const [id, pin] of pins) if (!seen.has(id)) { pin.setMap(null); pins.delete(id); }
    },
    focus(lat, lng) { map.panTo({ lat, lng }); if (map.getZoom() < 14) map.setZoom(14); },
    fit(points) {
      if (!points.length) return;
      if (points.length === 1) { map.setCenter({ lat: points[0][1], lng: points[0][0] }); map.setZoom(14); return; }
      const b = new maps.LatLngBounds(); points.forEach(([lng, lat]) => b.extend({ lat, lng })); map.fitBounds(b, 60);
    },
    route(points) {
      route?.setMap(null); route = null;
      if (points?.length > 1) {
        route = new maps.Polyline({ path: points.map(p => ({ lat: p.lat, lng: p.lon })), strokeColor: '#dc2626', strokeOpacity: 0.9, strokeWeight: 4, map });
        this.fit(points.map(p => [p.lon, p.lat]));
      }
    },
    destroy() { pins.forEach(p => p.setMap(null)); pins.clear(); route?.setMap(null); },
  };
}

// ---- Open street map (fallback) ----------------------------------------------------
async function openEngine(container, config, onSelect) {
  const [mod] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
  const lib = mod.default || mod;
  const map = new lib.Map({
    container,
    style: { version: 8, sources: { street: { type: 'raster', tiles: [config.street], tileSize: 256, attribution: config.streetAttribution } }, layers: [{ id: 'street', type: 'raster', source: 'street' }] },
    center: [GHANA.lng, GHANA.lat], zoom: 6, attributionControl: { compact: true },
  });
  map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
  await new Promise(r => map.on('load', r));
  const pins = new Map();
  return {
    kind: 'open',
    setType: () => {},
    sync(devices, selected, custom) {
      const seen = new Set();
      for (const d of devices) {
        if (!d.position) continue;
        seen.add(d.id);
        let m = pins.get(d.id);
        if (!m) { m = new lib.Marker({ element: pinElement(d, onSelect), anchor: 'top-left' }).setLngLat([d.position.lon, d.position.lat]).addTo(map); pins.set(d.id, m); }
        paint(m.getElement(), d, d.id === selected, custom);
        m.setLngLat([d.position.lon, d.position.lat]);
      }
      for (const [id, m] of pins) if (!seen.has(id)) { m.remove(); pins.delete(id); }
    },
    focus(lat, lng) { map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 14) }); },
    fit(points) {
      if (!points.length) return;
      if (points.length === 1) { map.jumpTo({ center: points[0], zoom: 14 }); return; }
      const b = points.reduce((acc, p) => acc.extend(p), new lib.LngLatBounds(points[0], points[0]));
      map.fitBounds(b, { padding: 60, maxZoom: 15, duration: 0 });
    },
    route(points) {
      if (map.getLayer('route')) map.removeLayer('route');
      if (map.getSource('route')) map.removeSource('route');
      if (points?.length > 1) {
        const coords = points.map(p => [p.lon, p.lat]);
        map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } } });
        map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#dc2626', 'line-width': 4, 'line-opacity': 0.85 } });
        this.fit(coords);
      }
    },
    destroy() { pins.forEach(m => m.remove()); pins.clear(); map.remove(); },
  };
}

const STYLE = `
.fleet-pin{all:unset;position:absolute;cursor:pointer;width:0;height:0;}
.fleet-pin .fleet-car{position:absolute;left:-16px;top:-25px;width:32px;height:50px;display:block;transition:transform .6s ease;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35));}
.fleet-pin .fleet-car svg{width:32px;height:50px;display:block}
.fleet-pin .fleet-car.is-selected{filter:drop-shadow(0 0 0 #dc2626) drop-shadow(0 0 5px #dc2626);}
.fleet-pin .fleet-name{position:absolute;left:0;top:-29px;transform:translate(-50%,-100%);white-space:nowrap;font:800 11px/1 system-ui;color:#fff;background:var(--pin);padding:4px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.25);}
.fleet-pin .fleet-name::after{content:'';position:absolute;left:50%;bottom:-6px;transform:translateX(-50%);border:4px solid transparent;border-top-color:#fff;}
.fleet-pin.is-stale .fleet-name{opacity:.65;font-style:italic}
.fleet-pin.is-stale .fleet-car{opacity:.6}
.fleet-pin:focus-visible .fleet-name{outline:3px solid #2563eb;outline-offset:1px}
`;

export default function FleetMap({ devices, selected, onSelect, route, height = 460 }) {
  const box = useRef(null), engine = useRef(null), fitted = useRef(false), selectRef = useRef(onSelect);
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [kind, setKind] = useState(''), [type, setType] = useState('roadmap'), [custom, setCustom] = useState([]);
  selectRef.current = onSelect;

  useEffect(() => {
    let cancelled = false;
    const select = id => selectRef.current?.(id);
    const start = async () => {
      const [config, types] = await Promise.all([api.fleetMapConfig(), api.fleetAssetTypes().catch(() => [])]);
      if (cancelled) return;
      setCustom(Array.isArray(types) ? types : []);
      let e = null;
      if (config.googleKey && !googleRejected) {
        try { const maps = await loadGoogle(config.googleKey); if (!cancelled && !googleRejected) e = googleEngine(maps, box.current, select); }
        catch { e = null; }
      }
      if (!e && !cancelled) { box.current.replaceChildren(); e = await openEngine(box.current, config, select); }
      if (cancelled) { e?.destroy(); return; }
      engine.current = e; setKind(e.kind); setReady(true);
    };
    const fallback = async () => {
      if (engine.current?.kind !== 'google') return;
      engine.current.destroy(); engine.current = null; setReady(false);
      try { box.current.replaceChildren(); const config = await api.fleetMapConfig(); const e = await openEngine(box.current, config, select); if (!cancelled) { engine.current = e; setKind('open'); fitted.current = false; setReady(true); } } catch (x) { setError(x.message); }
    };
    window.addEventListener('admabs-google-rejected', fallback);
    start().catch(x => !cancelled && setError(x.message || 'Map could not load'));
    return () => { cancelled = true; window.removeEventListener('admabs-google-rejected', fallback); engine.current?.destroy(); engine.current = null; };
  }, []);

  // Map problems must never take the whole page down.
  const safely = fn => { try { if (engine.current) fn(engine.current); } catch (x) { console.error('Fleet map', x); } };
  useEffect(() => { if (ready) safely(e => e.sync(devices, selected, custom)); }, [ready, devices, selected, custom]);
  useEffect(() => {
    if (!ready) return;
    const chosen = devices.find(d => d.id === selected && d.position);
    if (chosen) safely(e => e.focus(chosen.position.lat, chosen.position.lon));
    else if (!fitted.current && !route) {
      const pts = devices.filter(d => d.position).map(d => [d.position.lon, d.position.lat]);
      if (pts.length) { fitted.current = true; safely(e => e.fit(pts)); }
    }
  }, [ready, selected, devices, route]);
  useEffect(() => { if (ready) safely(e => e.route(route)); }, [ready, route]);
  useEffect(() => { if (ready) safely(e => e.setType(type)); }, [ready, type]);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-slate-100" style={{ height }}>
      <style>{STYLE}</style>
      <div ref={box} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      {kind === 'google' && <div className="absolute top-3 left-3 flex rounded-xl overflow-hidden shadow-md border border-gray-200 bg-white text-xs font-bold">
        {[['roadmap', 'Map'], ['satellite', 'Satellite']].map(([k, l]) => <button key={k} onClick={() => setType(k)} className={`px-3 py-1.5 ${type === k ? 'bg-blue-900 text-white' : 'text-gray-600'}`}>{l}</button>)}
      </div>}
      {kind === 'open' && <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-white/90 text-gray-500 rounded px-2 py-1">Street map · Google map not available</span>}
      {!ready && !error && <div className="absolute inset-0 grid place-items-center text-xs text-gray-500">Loading map…</div>}
      {error && <div className="absolute inset-0 grid place-items-center text-xs text-red-600 p-4 text-center">{error}</div>}
    </div>
  );
}
