/*
 * Notification bell (Phase 20, D-087 … D-089): top bar, left of the user's name. Worked out live from the data;
 * nothing is stored and there is no read/unread state. Pinned backup notice (owner), "Needs attention" and today's
 * items (payments due, promised payments, deliveries, restocks, calendar events), filtered by page permissions.
 * On phones the panel spans the screen width under the top bar.
 */
import { Link, navigate } from './router.jsx';
import { Icon } from '../components/Icon.jsx';
import { Button } from '../components/Button.jsx';
import { useQuery, useDoc } from '../data/useData.js';
import { useAuth, usePerm } from '../auth/AuthContext.jsx';
import { today, formatDate } from '../domain/dates.js';
import { buildNotifications } from '../domain/notifications.js';

/** Live data for the bell (same query keys as the Dashboard, so the listeners are the same shape). */
function useNotifications(adapter) {
  const auth = useAuth();
  const perm = usePerm();
  const now = today();
  const rows = useQuery(adapter, 'installments', { where: [['status', 'in', ['PENDING', 'PARTIAL']]] }, 'collections-open');
  const items = useQuery(adapter, 'items', { orderBy: [['nameLower', 'asc']] }, 'dash-items');
  const pending = useQuery(adapter, 'sales', { where: [['fulfillment', '==', 'PENDING']] }, 'dash-pending');
  const restocks = useQuery(adapter, 'restocks', { where: [['status', 'in', ['ORDERED', 'PARTIALLY_RECEIVED']]] }, 'dash-restocks');
  const custom = useQuery(adapter, 'calendarEvents', { where: [['date', '==', now]] }, `bell-events-${now}`);
  const { doc: backup } = useDoc(adapter, 'settings', 'backup');
  const all = [rows, items, pending, restocks, custom];
  if (!all.every((q) => q.rows)) return { loading: true, now };
  const n = buildNotifications({ rows: rows.rows, items: items.rows, pending: pending.rows, restocks: restocks.rows, custom: custom.rows, backup }, now,
    { can: (page) => perm.can(page, 'view'), isOwner: !!auth.user && auth.user.role === 'owner' });
  return { ...n, loading: false, now };
}

export function NotificationBell({ adapter, path }) {
  const n = useNotifications(adapter);
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => { setOpen(false); }, [path]);
  React.useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const count = n.loading ? 0 : n.count;
  const label = n.loading ? 'Notifications' : count ? `Notifications, ${count}` : 'Notifications, none';
  const go = (to) => { setOpen(false); navigate(to); };

  return (
    <div className="notif" ref={ref}>
      <button type="button" className="btn btn-ghost btn-md btn-icon notif-button" aria-label={label} title="Notifications"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="bell" size={20} />
        {count > 0 && <span className={`notif-badge ${n.pinned || n.attention.some((a) => a.tone === 'danger') ? 'is-danger' : ''}`} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <div><div className="notif-title">Notifications</div><div className="notif-sub">Today, {formatDate(n.now)}</div></div>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Close notifications" onClick={() => setOpen(false)}><Icon name="close" size={16} /></button>
          </div>
          <div className="notif-body">
            {n.loading && <p className="muted notif-empty">Loading…</p>}
            {!n.loading && n.pinned && (
              <div className="notif-pinned" data-notif="backup">
                <Icon name="pinned" size={16} className="notif-pin" />
                <div className="notif-pinned-text"><strong>{n.pinned.text}</strong><span>{n.pinned.detail}</span>
                  <span><Button size="sm" icon="backup" onClick={() => go('/backup')}>Back up now</Button></span></div>
              </div>
            )}
            {!n.loading && n.attention.length > 0 && (
              <section className="notif-section" aria-label="Needs attention">
                <h3 className="notif-section-title">Needs attention</h3>
                <div className="attention-list">
                  {n.attention.map((a) => (
                    <Link key={a.id} to={a.to} onClick={() => setOpen(false)} className={`attention attention-${a.tone}`}>
                      <Icon name={a.icon} size={18} /><span>{a.text}</span><Icon name="next" size={16} />
                    </Link>
                  ))}
                </div>
              </section>
            )}
            {!n.loading && (
              <section className="notif-section" aria-label="Today">
                <h3 className="notif-section-title">Today</h3>
                {n.today.length ? (
                  <ul className="notif-list">
                    {n.today.map((t) => (
                      <li key={t.id}>
                        <Link to={t.to} onClick={() => setOpen(false)} className="notif-item">
                          <Icon name={t.icon} size={18} />
                          <span className="notif-item-text">
                            <span className="notif-kind">{t.kind}{t.time ? ` · ${t.time}` : ''}</span>
                            <span className="notif-item-title">{t.title}</span>
                            {t.detail && <span className="notif-item-detail">{t.detail}</span>}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted notif-empty">Nothing scheduled for today.</p>}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
