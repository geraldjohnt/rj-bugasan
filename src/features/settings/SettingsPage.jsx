import { PageHeader, Panel, Tabs, Banner } from '../../components/Feedback.jsx';
import { TextField, Segmented, SelectField, TextAreaField } from '../../components/Field.jsx';
import { Button } from '../../components/Button.jsx';
import { useToast } from '../../components/Toast.jsx';
import { navigate } from '../../app/router.jsx';
import { usePrefs, PALETTES } from '../../app/prefs.jsx';
import { useOnline } from '../../app/useOnline.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { canOpenSettingsTab, isAdmin, can } from '../../domain/permissions.js';
import { MembersPanel } from './MembersPanel.jsx';
import { ChangePasswordDialog } from '../../auth/AuthPages.jsx';
import { SystemChecks } from '../system/SystemCheckPage.jsx';
import { SampleDataPanel } from '../system/SampleData.jsx';
import { AndroidAppPanel } from '../system/AndroidAppPanel.jsx';
import { loadGeneralSettings, saveGeneralSettings, loadSalesSettings, saveSalesSettings } from '../../data/settingsRepo.js';
import { FREQUENCY_LABELS, ALLOWED_COUNTS } from '../../domain/schedule.js';
import { validateSalesSettings, RECEIPT_SIZES } from '../../domain/sales.js';
import { reminderText } from '../../domain/collections.js';

const TABS = [
  { value: 'general', label: 'General' },
  { value: 'sales', label: 'Sales' },
  { value: 'appearance', label: 'Appearance' },
  { value: 'account', label: 'Account' },
  { value: 'members', label: 'Members' },
  { value: 'system', label: 'System' },
];

export function SettingsPage({ tab = 'general', adapter, onGeneralSaved }) {
  const { user } = useAuth();
  // Phase 18 (D-078): members see only the tabs they may open (Appearance and Account always).
  const tabs = TABS.filter((t) => canOpenSettingsTab(user, t.value));
  const current = tabs.some((t) => t.value === tab) ? tab : tabs[0].value;
  return (
    <div className="page">
      <PageHeader title="Settings" description={isAdmin(user) ? 'Business details, appearance, your account and members.' : 'Appearance and your account.'} />
      <Tabs label="Settings sections" tabs={tabs} value={current} onChange={(v) => navigate('/settings/' + v, { replace: true })} />
      <div className="tab-panel">
        {current === 'general' && <GeneralSettings adapter={adapter} onSaved={onGeneralSaved} />}
        {current === 'sales' && <SalesSettings adapter={adapter} />}
        {current === 'appearance' && <AppearanceSettings />}
        {current === 'account' && <AccountSettings />}
        {current === 'members' && <MembersPanel />}
        {current === 'system' && <><Panel title="System check" flush><SystemChecks adapterKind={adapter.kind} /></Panel><AndroidAppPanel /><SampleDataPanel adapter={adapter} /></>}
      </div>
    </div>
  );
}

function GeneralSettings({ adapter, onSaved }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [values, setValues] = React.useState(null);
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  React.useEffect(() => { loadGeneralSettings(adapter).then(setValues); }, [adapter]);
  if (!values) return <p className="muted">Loading…</p>;
  const set = (k) => (e) => { setValues({ ...values, [k]: e.target.value }); if (errors[k]) setErrors({ ...errors, [k]: undefined }); };

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (!values.businessName.trim()) errs.businessName = 'Required.';
    const idle = Number(values.idleLockMinutes);
    if (!Number.isInteger(idle) || idle < 1 || idle > 480) errs.idleLockMinutes = 'Enter 1 to 480 minutes.';
    setErrors(errs); if (Object.keys(errs).length) return;
    setBusy(true); setError(null);
    try {
      const clean = { ...values, businessName: values.businessName.trim(), idleLockMinutes: idle };
      await saveGeneralSettings(adapter, clean, auth.user.uid);
      onSaved && onSaved(clean);
      toast({ message: 'Settings saved.' });
    } catch (err) { setError('Could not save. Check your connection and try again.'); }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate>
      <Panel title="Business" actions={can(auth.user, 'settings', 'edit') && <Button type="submit" variant="primary" loading={busy} disabled={!online}>Save changes</Button>}>
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="form-grid">
          <TextField label="Business name" required value={values.businessName} onChange={set('businessName')} error={errors.businessName} help="Shown on receipts and reports." />
          <TextField label="Contact number" value={values.contactNumber} onChange={set('contactNumber')} inputMode="tel" />
          <TextField label="Address" value={values.address} onChange={set('address')} className="span-2" />
          <TextField label="Email" type="email" value={values.email} onChange={set('email')} />
          <TextField label="Lock screen after" value={String(values.idleLockMinutes)} onChange={set('idleLockMinutes')} error={errors.idleLockMinutes}
            inputMode="numeric" suffix="minutes" help="Asks for the password after this much inactivity." />
          <SelectField label="Currency" value={values.currency} onChange={set('currency')} options={[{ value: 'PHP', label: 'Philippine Peso (₱)' }]} disabled />
          <SelectField label="Time zone" value={values.timeZone} onChange={set('timeZone')} options={[{ value: 'Asia/Manila', label: 'Asia/Manila (PHT, UTC+8)' }]} disabled />
        </div>
      </Panel>
    </form>
  );
}

function SalesSettings({ adapter }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [values, setValues] = React.useState(null);
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  React.useEffect(() => { loadSalesSettings(adapter).then((v) => setValues({ ...v, firstDueGapDays: String(v.firstDueGapDays) })); }, [adapter]);
  if (!values) return <p className="muted">Loading…</p>;
  const set = (k) => (e) => { setValues({ ...values, [k]: e && e.target ? e.target.value : e }); if (errors[k]) setErrors({ ...errors, [k]: undefined }); };
  const example = reminderText(values.reminderTemplate, { customer: 'Aling Nena', business: 'RJ Bugasan', amountC: 83300, saleNo: `${values.saleIdPrefix}2026-00012`, installment: 2, count: 3, dueDate: '2026-12-15' });

  async function submit(e) {
    e.preventDefault();
    const { data, errors: errs } = validateSalesSettings(values);
    setErrors(errs); if (Object.keys(errs).length) return;
    setBusy(true); setError(null);
    try { await saveSalesSettings(adapter, data, auth.user.uid); toast({ message: 'Sales settings saved.' }); }
    catch (err) { setError('Could not save. Check your connection and try again.'); }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate>
      <Panel title="Sales and installments" actions={can(auth.user, 'settings', 'edit') && <Button type="submit" variant="primary" loading={busy} disabled={!online}>Save changes</Button>}>
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="form-grid">
          <TextField label="Sale ID prefix" required value={values.saleIdPrefix} onChange={set('saleIdPrefix')} error={errors.saleIdPrefix}
            help={`Next sales look like ${values.saleIdPrefix}2026-00001. Numbering restarts every year.`} />
          <TextField label="First due date at least" value={values.firstDueGapDays} onChange={set('firstDueGapDays')} error={errors.firstDueGapDays}
            inputMode="numeric" suffix="days" help="after the sale date (default 7)." />
          <Segmented label="Default number of installments" value={String(values.defaultInstallmentCount)} onChange={(v) => setValues({ ...values, defaultInstallmentCount: Number(v) })}
            options={ALLOWED_COUNTS.map((n) => ({ value: String(n), label: String(n) }))} />
          <SelectField label="Default due dates" value={values.defaultFrequency} onChange={set('defaultFrequency')} options={Object.entries(FREQUENCY_LABELS).map(([value, label]) => ({ value, label }))} />
          <TextAreaField label="Reminder message" className="span-2" rows={3} value={values.reminderTemplate} onChange={set('reminderTemplate')} error={errors.reminderTemplate}
            help={<>Placeholders: {'{customer} {business} {amount} {sale} {installment} {dueDate}'}. Example: <em>{example}</em></>} />
          <TextField label="Receipt footer" className="span-2" value={values.receiptFooter} onChange={set('receiptFooter')} error={errors.receiptFooter} />
          <div className="span-2">
            <Segmented label="Receipt paper size" value={values.receiptSize || 'A5'} onChange={(v) => setValues({ ...values, receiptSize: v })}
              options={Object.entries(RECEIPT_SIZES).map(([value, o]) => ({ value, label: o.label }))} />
            <p className="field-help">{(RECEIPT_SIZES[values.receiptSize] || RECEIPT_SIZES.A5).help}. Used for sale and payment receipts; statements and reports print on A4. Choose the same paper in the print dialog if your printer asks.</p>
          </div>
        </div>
      </Panel>
    </form>
  );
}

function AppearanceSettings() {
  const { prefs, update } = usePrefs();
  return (
    <Panel title="Appearance">
      <p className="muted panel-intro">These preferences are saved for your account and apply on every device you sign in to.</p>
      <div className="form-stack narrow">
        <Segmented label="Theme" value={prefs.theme} onChange={(theme) => update({ theme })} options={[
          { value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }, { value: 'system', label: 'Match system', icon: 'system' }]} />
        <div className="field">
          <div className="field-label" id="palette-label">Color palette</div>
          <div className="palette-grid" role="radiogroup" aria-labelledby="palette-label">
            {PALETTES.map((p) => (
              <label key={p.value} className={`palette-option ${prefs.palette === p.value ? 'is-selected' : ''}`}>
                <input type="radio" name="palette" value={p.value} checked={prefs.palette === p.value} onChange={() => update({ palette: p.value })} />
                <span className="swatch" style={{ background: p.swatch }} aria-hidden="true" />{p.label}
              </label>
            ))}
          </div>
        </div>
        <Segmented label="Density" value={prefs.density} onChange={(density) => update({ density })} options={[
          { value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
        <Segmented label="Sidebar" value={prefs.sidebarCollapsed ? 'collapsed' : 'expanded'} onChange={(v) => update({ sidebarCollapsed: v === 'collapsed' })} options={[
          { value: 'expanded', label: 'Show labels' }, { value: 'collapsed', label: 'Icons only' }]} />
      </div>
    </Panel>
  );
}

function AccountSettings() {
  const auth = useAuth();
  const toast = useToast();
  const [pwOpen, setPwOpen] = React.useState(false);
  return (
    <Panel title="Your account">
      <dl className="detail-list">
        <div><dt>Name</dt><dd>{auth.user.displayName}</dd></div>
        <div><dt>Username</dt><dd>{auth.user.username}</dd></div>
        <div><dt>Role</dt><dd>{isAdmin(auth.user) ? 'Admin' : 'Member'}</dd></div>
        {isAdmin(auth.user)
          ? <div><dt>Recovery email</dt><dd>{auth.user.email}</dd></div>
          : <div><dt>Forgot your password?</dt><dd>Ask the admin to set a new one.</dd></div>}
      </dl>
      <div className="button-row">
        <Button icon="key" onClick={() => setPwOpen(true)}>Change password</Button>
        <Button icon="logout" onClick={() => auth.signOut()}>Sign out</Button>
      </div>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => toast({ message: 'Password changed.' })} />
    </Panel>
  );
}
