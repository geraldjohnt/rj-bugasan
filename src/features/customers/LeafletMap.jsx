/*
 * Map for customer pins (Phase 17, D-074). Leaflet is stored in vendor/leaflet and loaded only when a map is shown
 * (no CDN). Map pictures (tiles) come from the internet: OpenStreetMap (street) or Esri (satellite), no API key.
 * Without internet the map area says so; pins, coordinates and the Google Maps buttons still work.
 *
 * Props: markers [{ id, lat, lng, title, popup (HTML string, escaped by the caller), active }], pick { lat, lng } | null,
 *   onPick(lat, lng) (picker mode: tap the map or drag the pin), height, onMarkerClick(id).
 */
import { mapView } from '../../domain/customerMedia.js';
import { useOnline } from '../../app/useOnline.js';

let loading = null;
/** Load vendor/leaflet once. Resolves with window.L. */
export function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'vendor/leaflet/leaflet.js';
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error('Map library missing')));
    s.onerror = () => { loading = null; reject(new Error('Map library missing')); };
    document.head.appendChild(s);
  });
  return loading;
}

const LAYERS = {
  street: { label: 'Street', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' },
  satellite: { label: 'Satellite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' },
};

export function LeafletMap({ markers = [], pick = null, onPick = null, height = 360, onMarkerClick = null, label = 'Map' }) {
  const online = useOnline();
  const el = React.useRef(null);
  const map = React.useRef(null);
  const layer = React.useRef(null);
  const pinLayer = React.useRef(null);
  const pickPin = React.useRef(null);
  const handlers = React.useRef({});
  handlers.current = { onPick, onMarkerClick };
  const [state, setState] = React.useState('loading'); // loading | ready | failed
  const [tileError, setTileError] = React.useState(false);
  const [kind, setKind] = React.useState('street');

  // Create the map once.
  React.useEffect(() => {
    let alive = true;
    loadLeaflet().then((L) => {
      if (!alive || !el.current) return;
      const m = L.map(el.current, { zoomControl: true, attributionControl: true });
      map.current = m;
      pinLayer.current = L.layerGroup().addTo(m);
      if (onPick) {
        m.on('click', (e) => handlers.current.onPick && handlers.current.onPick(e.latlng.lat, e.latlng.lng));
      }
      const pts = pick ? [pick] : markers;
      const v = mapView(pts);
      if (v.bounds) m.fitBounds(v.bounds, { padding: [32, 32], maxZoom: 17 }); else m.setView([v.center.lat, v.center.lng], v.zoom);
      setState('ready');
    }).catch(() => alive && setState('failed'));
    return () => { alive = false; if (map.current) { map.current.remove(); map.current = null; } };
  }, []);

  // Tiles (street / satellite).
  React.useEffect(() => {
    if (state !== 'ready') return;
    const L = window.L;
    if (layer.current) layer.current.remove();
    const cfg = LAYERS[kind];
    setTileError(false);
    layer.current = L.tileLayer(cfg.url, { maxZoom: cfg.maxZoom, attribution: cfg.attribution, crossOrigin: false })
      .on('tileerror', () => setTileError(true))
      .on('tileload', () => setTileError(false))
      .addTo(map.current);
  }, [state, kind]);

  // Customer pins (map of all customers).
  React.useEffect(() => {
    if (state !== 'ready') return;
    const L = window.L;
    pinLayer.current.clearLayers();
    for (const mk of markers) {
      const marker = L.marker([mk.lat, mk.lng], { title: mk.title, alt: mk.title, keyboard: true });
      if (mk.popup) marker.bindPopup(mk.popup);
      marker.on('click', () => handlers.current.onMarkerClick && handlers.current.onMarkerClick(mk.id));
      marker.addTo(pinLayer.current);
    }
  }, [state, markers]);

  // Picker pin (draggable).
  React.useEffect(() => {
    if (state !== 'ready' || !onPick) return;
    const L = window.L;
    if (!pick) { if (pickPin.current) { pickPin.current.remove(); pickPin.current = null; } return; }
    if (!pickPin.current) {
      pickPin.current = L.marker([pick.lat, pick.lng], { draggable: true, title: 'Customer location', alt: 'Customer location' }).addTo(map.current);
      pickPin.current.on('dragend', (e) => { const p = e.target.getLatLng(); handlers.current.onPick && handlers.current.onPick(p.lat, p.lng); });
    } else pickPin.current.setLatLng([pick.lat, pick.lng]);
    const m = map.current;
    if (!m.getBounds().pad(-0.1).contains([pick.lat, pick.lng])) m.setView([pick.lat, pick.lng], Math.max(m.getZoom(), 16));
  }, [state, pick && pick.lat, pick && pick.lng]);

  return (
    <div className="map-wrap">
      <div className="map-toolbar" role="group" aria-label="Map type">
        {Object.entries(LAYERS).map(([k, l]) => (
          <button key={k} type="button" className={`map-kind ${kind === k ? 'is-on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{l.label}</button>
        ))}
      </div>
      <div ref={el} className="map" style={{ height }} role="application" aria-label={label} data-state={state} />
      {state === 'failed' && <div className="map-note">The map could not be loaded. You can still paste a Google Maps link or coordinates.</div>}
      {state === 'ready' && (!online || tileError) && (
        <div className="map-note">{online ? 'Map pictures could not be loaded right now.' : 'You are offline: the map pictures need internet.'} Pins still work, and Google Maps opens from the buttons.</div>
      )}
    </div>
  );
}
