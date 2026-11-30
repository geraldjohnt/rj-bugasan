/*
 * Settings → Members (Phase 18, D-075 … D-080). Admin only.
 * List members; Add / Edit (name, permissions, on/off); Set password (no current password needed); Delete.
 */
import { Panel, Banner, Badge, DataTable, LoadingRows } from '../../components/Feedback.jsx';
import { TextField, PasswordField } from '../../components/Field.jsx';
import { Button } from '../../components/Button.jsx';
import { Dialog } from '../../components/Dialog.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useOnline } from '../../app/useOnline.js';
import { friendlyAuthError, MIN_PASSWORD } from '../../auth/authService.js';
import { PAGES, ACTION_LABELS, ACTIONS, normalizePermissions, emptyPermissions, fullPermissions, permissionSummary } from '../../domain/permissions.js';

const actorOf = (u) => ({ uid: u.uid, displayName: u.displayName || u.username });

export function MembersPanel() {
  const auth = useAuth();
  const online = useOnline();
  const toast = useToast();
  const svc = auth.service;
  const [rows, setRows] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [editing, setEditing] = React.useState(null);     // null | 'new' | member
  const [pwFor, setPwFor] = React.useState(null);
  const [delFor, setDelFor] = React.useState(null);
  const load = React.useCallback(() => {
    setError(null);
    svc.listMembers().then(setRows).catch((e) => { setRows([]); setError(friendlyAuthError(e)); });
  }, [svc]);
  React.useEffect(load, [load]);
  const done = (msg) => { toast({ message: msg }); load(); };

  const columns = [
    { key: 'name', header: 'Name', render: (m) => <span className="cell-main">{m.displayName}</span> },
    { key: 'username', header: 'Username', render: (m) => '@' + m.username },
    { key: 'role', header: 'Role', render: (m) => (m.role === 'owner' ? <Badge tone="info">Admin</Badge> : m.active ? <Badge tone="success">Member</Badge> : <Badge tone="neutral">Switched off</Badge>) },
    { key: 'access', header: 'Access', render: (m) => (m.role === 'owner' ? 'Everything' : permissionSummary(m.permissions)) },
    {
      key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right',
      render: (m) => (m.role === 'owner' ? <span className="muted">Cannot be changed here</span> : (
        <div className="button-row button-row-tight">
          <Button size="sm" icon="edit" onClick={() => setEditing(m)} disabled={!online} aria-label={`Edit ${m.username}`}>Edit</Button>
          <Button size="sm" icon="key" onClick={() => setPwFor(m)} disabled={!online} aria-label={`Set password for ${m.username}`}>Set password</Button>
          <Button size="sm" icon="trash" variant="danger" onClick={() => setDelFor(m)} disabled={!online} aria-label={`Delete ${m.username}`}>Delete</Button>
        </div>
      )),
    },
  ];

  return (
    <Panel title="Members" actions={<Button variant="primary" icon="addCustomer" onClick={() => setEditing('new')} disabled={!online}>Add member</Button>}>
      <p className="muted">Members sign in with their own username and password and see only the pages you allow. Only you (the admin) can open this tab.</p>
      {!online && <Banner tone="warning">Connect to the internet to add or change members.</Banner>}
      {error && <Banner tone="danger">{error}</Banner>}
      {!rows ? <LoadingRows label="Loading members" /> : <DataTable columns={columns} rows={rows} rowKey="uid" caption="Members" />}
      {editing && <MemberDialog member={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={(m) => { setEditing(null); done(m); }} />}
      {pwFor && <SetPasswordDialog member={pwFor} onClose={() => setPwFor(null)} onDone={() => { const m = pwFor; setPwFor(null); done(`New password set for @${m.username}.`); }} />}
      {delFor && <DeleteMemberDialog member={delFor} onClose={() => setDelFor(null)} onDone={() => { const m = delFor; setDelFor(null); done(`Deleted @${m.username}.`); }} />}
    </Panel>
  );
}

/** Add (member = null) or edit a member. */
function MemberDialog({ member, onClose, onSaved }) {
  const auth = useAuth();
  const isNew = !member;
  const [form, setForm] = React.useState(() => ({
    displayName: member ? member.displayName : '', username: member ? member.username : '', password: '', confirm: '',
    active: member ? member.active : true, permissions: normalizePermissions(member ? member.permissions : emptyPermissions()),
  }));
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setErrors({ ...errors, [k]: undefined }); };

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (!form.displayName.trim()) errs.displayName = 'Required.';
    if (isNew) {
      if (!/^[a-z0-9._-]{3,32}$/.test(form.username.trim().toLowerCase())) errs.username = '3–32 characters: lowercase letters, numbers, dot, dash or underscore.';
      if (form.password.length < MIN_PASSWORD) errs.password = `At least ${MIN_PASSWORD} characters.`;
      else if (form.password !== form.confirm) errs.confirm = 'The passwords do not match.';
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setError(null);
    try {
      if (isNew) {
        await auth.service.addMember({ displayName: form.displayName, username: form.username, password: form.password, permissions: form.permissions }, actorOf(auth.user));
        onSaved(`Added @${form.username.trim().toLowerCase()}.`);
      } else {
        await auth.service.updateMember(member.uid, { displayName: form.displayName, permissions: form.permissions, active: form.active }, actorOf(auth.user));
        onSaved(`Saved @${member.username}.`);
      }
    } catch (err) { setError(friendlyAuthError(err)); setBusy(false); }
  }

  return (
    <Dialog open title={isNew ? 'Add member' : `Edit @${member.username}`} onClose={onClose} size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="member-form" loading={busy}>{isNew ? 'Add member' : 'Save'}</Button></>}>
      <form id="member-form" onSubmit={submit} noValidate>
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="form-grid">
          <TextField label="Name" required value={form.displayName} onChange={set('displayName')} error={errors.displayName} maxLength={60} data-autofocus />
          {isNew
            ? <TextField label="Username" required value={form.username} onChange={set('username')} error={errors.username} autoComplete="off" help="Used to sign in. Cannot be changed later." />
            : <TextField label="Username" value={'@' + member.username} disabled help="Usernames cannot be changed." />}
          {isNew && <PasswordField label="Password" required value={form.password} onChange={set('password')} error={errors.password} autoComplete="new-password" />}
          {isNew && <PasswordField label="Confirm password" required value={form.confirm} onChange={set('confirm')} error={errors.confirm} autoComplete="new-password" />}
        </div>
        {!isNew && (
          <label className="checkbox"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />Can sign in (untick to switch this member off for now)</label>
        )}
        <PermissionGrid value={form.permissions} onChange={(p) => setForm({ ...form, permissions: p })} />
      </form>
    </Dialog>
  );
}

/** Checkbox grid: one row per page, columns View / Add / Edit / Delete, plus See costs & profit. */
export function PermissionGrid({ value, onChange }) {
  const p = normalizePermissions(value);
  const toggle = (page, action, on) => {
    const row = { ...p[page] , [action]: on };
    if (action === 'view' && !on) for (const a of Object.keys(row)) row[a] = false;   // no View = nothing on that page
    onChange(normalizePermissions({ ...p, [page]: row }));
  };
  return (
    <fieldset className="perm-grid">
      <legend>Pages and permissions</legend>
      <p className="muted small">Pages without <strong>View</strong> are hidden from this member's menu. Members, Backup and Settings → System stay admin-only.</p>
      <div className="button-row button-row-tight">
        <Button size="sm" onClick={() => onChange(fullPermissions())}>Tick everything</Button>
        <Button size="sm" onClick={() => onChange(emptyPermissions())}>Clear all</Button>
      </div>
      <div className="table-wrap">
        <table className="table perm-table">
          <thead><tr><th scope="col">Page</th>{ACTIONS.map((a) => <th key={a} scope="col" className="perm-col">{ACTION_LABELS[a]}</th>)}</tr></thead>
          <tbody>
            {PAGES.map((page) => (
              <tr key={page.key}>
                <th scope="row" className="perm-page">{page.label}
                  {Object.keys(page.help).length > 0 && <span className="perm-help">{page.actions.filter((a) => page.help[a]).map((a) => `${ACTION_LABELS[a]}: ${page.help[a]}`).join(' · ')}</span>}
                </th>
                {ACTIONS.map((a) => (
                  <td key={a} className="perm-col">
                    {page.actions.includes(a)
                      ? <input type="checkbox" aria-label={`${page.label}: ${ACTION_LABELS[a]}`} data-perm={`${page.key}.${a}`} checked={p[page.key][a]} onChange={(e) => toggle(page.key, a, e.target.checked)} />
                      : <span className="muted" aria-hidden="true">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="checkbox"><input type="checkbox" data-perm="seeCosts" checked={p.seeCosts} onChange={(e) => onChange(normalizePermissions({ ...p, seeCosts: e.target.checked }))} />See costs &amp; profit (cost prices, profit, margins, stock value)</label>
    </fieldset>
  );
}

function SetPasswordDialog({ member, onClose, onDone }) {
  const auth = useAuth();
  const [pw, setPw] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (pw.length < MIN_PASSWORD) errs.pw = `At least ${MIN_PASSWORD} characters.`;
    else if (pw !== confirm) errs.confirm = 'The passwords do not match.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setError(null);
    try { await auth.service.setMemberPassword(member.uid, pw, actorOf(auth.user)); onDone(); }
    catch (err) { setError(friendlyAuthError(err)); setBusy(false); }
  }
  return (
    <Dialog open title={`Set password for @${member.username}`} onClose={onClose} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="member-pw-form" loading={busy}>Set password</Button></>}>
      <form id="member-pw-form" onSubmit={submit} noValidate>
        {error && <Banner tone="danger">{error}</Banner>}
        <p className="muted">The current password is not needed. {member.displayName} is signed out on every device and signs in again with the new password.</p>
        <PasswordField label="New password" required value={pw} onChange={(e) => setPw(e.target.value)} error={errors.pw} autoComplete="new-password" data-autofocus />
        <PasswordField label="Confirm new password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} autoComplete="new-password" />
      </form>
    </Dialog>
  );
}

function DeleteMemberDialog({ member, onClose, onDone }) {
  const auth = useAuth();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  async function go() {
    setBusy(true); setError(null);
    try { await auth.service.deleteMember(member.uid, actorOf(auth.user)); onDone(); }
    catch (err) { setError(friendlyAuthError(err)); setBusy(false); }
  }
  return (
    <Dialog open title={`Delete @${member.username}?`} onClose={onClose} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" icon="trash" onClick={go} loading={busy}>Delete member</Button></>}>
      {error && <Banner tone="danger">{error}</Banner>}
      <p>{member.displayName} can no longer sign in and leaves this list. Their name stays on the sales, payments and log entries they made.</p>
      <p className="muted">The username <strong>@{member.username}</strong> stays reserved and cannot be given to someone else.</p>
    </Dialog>
  );
}
