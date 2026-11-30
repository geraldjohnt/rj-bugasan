/*
 * Customer photos and map pin (Phase 17, D-071 … D-074).
 *   CustomerAvatar   — main photo thumbnail, or initials.
 *   PhotosSection    — 3 labelled slots (Customer, House / Store, ID): add, take, view, replace, delete, set main.
 *   LocationSection  — pin on a small map, Open in Google Maps, Directions, set / move / remove pin.
 */
import { Panel, Banner, Badge } from '../../components/Feedback.jsx';
import { Button, IconButton } from '../../components/Button.jsx';
import { Dialog } from '../../components/Dialog.jsx';
import { TextField } from '../../components/Field.jsx';
import { Icon } from '../../components/Icon.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useOnline } from '../../app/useOnline.js';
import { useAuth, usePerm } from '../../auth/AuthContext.jsx';
import { actorOf, errorMessage } from '../../data/useData.js';
import { savePhoto, deletePhoto, setMainPhoto, getPhoto, setLocation } from '../../data/customerService.js';
import { PHOTO_SLOTS, PHOTO_LABELS, mainSlotOf, avatarOf, parseLocation, validLatLng, roundCoord, formatLatLng, googleMapsUrl, googleDirectionsUrl } from '../../domain/customerMedia.js';
import { shrinkPhoto } from './photoShrink.js';
import { LeafletMap } from './LeafletMap.jsx';
import { ConfirmDialog } from '../inventory/InventoryDialogs.jsx';

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const kb = (bytes) => `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`;

export function CustomerAvatar({ customer, size = 36 }) {
  const src = avatarOf(customer);
  return src
    ? <img className="avatar" src={src} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="avatar avatar-initials" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>{initials(customer && customer.name)}</span>;
}

/** Hidden file input + button. camera: opens the phone camera directly where supported. */
function PickButton({ label, icon, camera = false, onFile, disabled, variant = 'secondary' }) {
  const ref = React.useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" {...(camera ? { capture: 'environment' } : {})}
        onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) onFile(f); }} />
      <Button size="sm" variant={variant} icon={icon} disabled={disabled} onClick={() => ref.current && ref.current.click()}>{label}</Button>
    </>
  );
}

export function PhotosSection({ adapter, customer }) {
  const perm = usePerm();
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [busy, setBusy] = React.useState(null);   // slot being saved
  const [error, setError] = React.useState(null);
  const [viewing, setViewing] = React.useState(null); // slot
  const [deleting, setDeleting] = React.useState(null);
  const canEdit = online && !customer.system && perm.can('customers', 'edit');
  const main = mainSlotOf(customer);
  const photos = customer.photos || {};

  async function upload(slot, file) {
    setBusy(slot); setError(null);
    try {
      const p = await shrinkPhoto(file);
      const { replaced } = await savePhoto(adapter, actorOf(auth.user), customer.id, slot, p);
      toast({ message: `${PHOTO_LABELS[slot]} photo ${replaced ? 'replaced' : 'saved'} (${kb(p.originalBytes)} → ${kb(p.bytes)}).` });
    } catch (e) { setError(errorMessage(e)); }
    setBusy(null);
  }

  return (
    <div className="photo-section">
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="photo-grid">
        {PHOTO_SLOTS.map((slot) => {
          const p = photos[slot];
          return (
            <div key={slot} className="photo-card" data-slot={slot}>
              <div className="photo-card-head"><strong>{PHOTO_LABELS[slot]}</strong>{p && main === slot && <Badge tone="info">Main</Badge>}</div>
              {p ? (
                <button type="button" className="photo-thumb" onClick={() => setViewing(slot)} aria-label={`View ${PHOTO_LABELS[slot]} photo`}>
                  <img src={p.thumb} alt="" />
                </button>
              ) : (
                <div className="photo-thumb is-empty"><Icon name="image" size={28} /><span>No photo</span></div>
              )}
              {p && <span className="muted photo-meta">{p.width} × {p.height} · {kb(p.bytes)}</span>}
              {!customer.system && (
                <div className="photo-actions">
                  {busy === slot ? <span className="muted">Shrinking and saving…</span> : <>
                    <PickButton label={p ? 'Replace' : 'Choose photo'} icon="image" onFile={(f) => upload(slot, f)} disabled={!canEdit || !!busy} />
                    <PickButton label="Camera" icon="camera" camera onFile={(f) => upload(slot, f)} disabled={!canEdit || !!busy} variant="ghost" />
                    {p && main !== slot && <IconButton icon="star" size="sm" label={`Set ${PHOTO_LABELS[slot]} as main photo`} disabled={!canEdit || !!busy}
                      onClick={() => setMainPhoto(adapter, actorOf(auth.user), customer.id, slot).then(() => toast({ message: 'Main photo changed.' }), (e) => setError(errorMessage(e)))} />}
                    {p && <IconButton icon="trash" size="sm" label={`Delete ${PHOTO_LABELS[slot]} photo`} disabled={!canEdit || !!busy} onClick={() => setDeleting(slot)} />}
                  </>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="muted field-help">Photos are made smaller before saving (about 150–400 KB each). Replacing or deleting a photo removes the old one.</p>
      <PhotoViewer adapter={adapter} customer={customer} slot={viewing} onClose={() => setViewing(null)} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={`Delete ${deleting ? PHOTO_LABELS[deleting] : ''} photo?`} confirmLabel="Delete photo" tone="danger"
        onConfirm={async () => { await deletePhoto(adapter, actorOf(auth.user), customer.id, deleting); toast({ message: 'Photo deleted.' }); }}>
        <p>The photo is removed from the database and cannot be brought back (except from a backup that includes photos).</p>
      </ConfirmDialog>
    </div>
  );
}

function PhotoViewer({ adapter, customer, slot, onClose }) {
  const [photo, setPhoto] = React.useState(undefined);
  const [error, setError] = React.useState(null);
  const at = slot && customer.photos && customer.photos[slot] && customer.photos[slot].at;
  React.useEffect(() => {
    if (!slot) return undefined;
    let alive = true;
    setPhoto(undefined); setError(null);
    getPhoto(adapter, customer.id, slot).then((p) => alive && setPhoto(p), (e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [slot, at]);
  return (
    <Dialog open={!!slot} onClose={onClose} size="lg" title={slot ? `${customer.name} — ${PHOTO_LABELS[slot]}` : ''}
      footer={<Button onClick={onClose}>Close</Button>}>
      {error && <Banner tone="danger">{error}</Banner>}
      {photo === undefined && !error && <p className="muted">Loading photo…</p>}
      {photo === null && <Banner tone="warning">This photo is not available (it may have been deleted, or it was left out of a restored backup).</Banner>}
      {photo && <div className="photo-full"><img src={photo.dataUrl} alt={`${PHOTO_LABELS[slot]} photo of ${customer.name}`} /></div>}
      {photo && <p className="muted">{photo.width} × {photo.height} px · {kb(photo.bytes)}</p>}
    </Dialog>
  );
}

/* ------------------------------------------------------------------------------------------ location */

export function MapLinks({ location, size = 'sm' }) {
  return (
    <span className="button-row">
      <a className={`btn btn-secondary btn-${size}`} href={googleMapsUrl(location)} target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} />Open in Google Maps</a>
      <a className={`btn btn-ghost btn-${size}`} href={googleDirectionsUrl(location)} target="_blank" rel="noopener noreferrer"><Icon name="directions" size={16} />Directions</a>
    </span>
  );
}

export function LocationSection({ adapter, customer }) {
  const perm = usePerm();
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [editing, setEditing] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const loc = customer.location;
  const markers = React.useMemo(() => (loc ? [{ id: customer.id, lat: loc.lat, lng: loc.lng, title: customer.name }] : []), [loc && loc.lat, loc && loc.lng]);
  return (
    <div className="location-section">
      {loc ? (
        <>
          <div className="location-head">
            <div><Icon name="pin" size={16} /> <span className="mono">{formatLatLng(loc)}</span>{loc.note && <div className="muted">{loc.note}</div>}</div>
            <MapLinks location={loc} />
          </div>
          <LeafletMap key={`${loc.lat},${loc.lng}`} markers={markers} height={260} label={`Map pin of ${customer.name}`} />
        </>
      ) : <p className="muted">No map pin yet. Set it on the map, with your phone's location, or by pasting a Google Maps link.</p>}
      {!customer.system && perm.can('customers', 'edit') && (
        <div className="button-row">
          <Button icon="pin" onClick={() => setEditing(true)} disabled={!online}>{loc ? 'Move pin' : 'Set location'}</Button>
          {loc && <Button variant="ghost" icon="trash" onClick={() => setRemoving(true)} disabled={!online}>Remove pin</Button>}
        </div>
      )}
      <LocationDialog open={editing} onClose={() => setEditing(false)} adapter={adapter} customer={customer} />
      <ConfirmDialog open={removing} onClose={() => setRemoving(false)} title="Remove the map pin?" confirmLabel="Remove pin" tone="danger"
        onConfirm={async () => { await setLocation(adapter, actorOf(auth.user), customer.id, null); toast({ message: 'Map pin removed.' }); }}>
        <p>{customer.name} will no longer appear on the customers map.</p>
      </ConfirmDialog>
    </div>
  );
}

function LocationDialog({ open, onClose, adapter, customer }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [pin, setPin] = React.useState(null);
  const [note, setNote] = React.useState('');
  const [link, setLink] = React.useState('');
  const [linkError, setLinkError] = React.useState(null);
  const [gps, setGps] = React.useState(null); // null | 'busy' | error text
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  React.useEffect(() => {
    if (!open) return;
    const l = customer.location;
    setPin(l ? { lat: l.lat, lng: l.lng } : null); setNote(l ? l.note || '' : ''); setLink(''); setLinkError(null); setGps(null); setError(null);
  }, [open]);

  const place = (lat, lng) => setPin({ lat: roundCoord(lat), lng: roundCoord(lng) });
  function fromLink() {
    setLinkError(null);
    try { const p = parseLocation(link); setPin(p); } catch (e) { setLinkError(errorMessage(e)); }
  }
  function fromGps() {
    if (!navigator.geolocation) { setGps('This device cannot share its location.'); return; }
    setGps('busy');
    navigator.geolocation.getCurrentPosition(
      (p) => { place(p.coords.latitude, p.coords.longitude); setGps(p.coords.accuracy > 100 ? `Location found (accurate to about ${Math.round(p.coords.accuracy)} m). Drag the pin if needed.` : null); },
      (e) => setGps(e.code === 1 ? 'Location permission was refused. Allow location for this app in the browser or phone settings.' : 'Your location could not be found. Try again outside, or set the pin on the map.'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }
  async function save() {
    setBusy(true); setError(null);
    try {
      await setLocation(adapter, actorOf(auth.user), customer.id, { ...pin, note });
      toast({ message: 'Map pin saved.' });
      onClose();
    } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={`Location of ${customer.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="save" onClick={save} loading={busy} disabled={!online || !pin || !validLatLng(pin.lat, pin.lng)}>Save pin</Button></>}>
      {error && <Banner tone="danger">{error}</Banner>}
      <p className="muted">Tap the map to drop the pin, then drag it to the exact house. Or use one of the options below.</p>
      {open && <LeafletMap pick={pin} onPick={place} height={320} label="Tap to set the customer location" />}
      <div className="location-tools">
        <div className="button-row">
          <Button icon="locate" onClick={fromGps} loading={gps === 'busy'}>Use my location</Button>
          <span className="muted">{pin ? <>Pin: <span className="mono location-coords">{formatLatLng(pin)}</span></> : 'No pin yet.'}</span>
        </div>
        {gps && gps !== 'busy' && <Banner tone="info">{gps}</Banner>}
        <div className="location-link">
          <TextField label="Google Maps link or coordinates" value={link} onChange={(e) => { setLink(e.target.value); setLinkError(null); }} error={linkError}
            placeholder="https://www.google.com/maps/place/…  or  14.5995, 120.9842" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fromLink(); } }} />
          <Button onClick={fromLink} disabled={!link.trim()}>Use link</Button>
        </div>
        <TextField label="Landmark or directions (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Green gate beside the chapel" maxLength={200} />
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------------------------------ all customers */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** Map of every customer with a pin (Customers → Map). popupOf(customer) returns plain-text lines. */
export function CustomersMap({ customers, popupOf }) {
  const pinned = customers.filter((c) => c.location && validLatLng(c.location.lat, c.location.lng));
  const markers = React.useMemo(() => pinned.map((c) => ({
    id: c.id, lat: c.location.lat, lng: c.location.lng, title: c.name,
    popup: `<strong><a href="#/customers/${esc(c.id)}">${esc(c.name)}</a></strong>${popupOf(c).map((l) => `<br>${esc(l)}`).join('')}`
      + `<br><a href="${esc(googleMapsUrl(c.location))}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a> · <a href="${esc(googleDirectionsUrl(c.location))}" target="_blank" rel="noopener noreferrer">Directions</a>`,
  })), [pinned.map((c) => `${c.id}:${c.location.lat},${c.location.lng}:${c.outstandingC}`).join('|')]);
  return (
    <div className="panel-body stack">
      <p className="muted">{pinned.length} of {customers.length} shown customer{customers.length === 1 ? '' : 's'} have a map pin. Tap a pin for the balance and directions.</p>
      <LeafletMap key={markers.length} markers={markers} height={480} label="Customers map" />
    </div>
  );
}
