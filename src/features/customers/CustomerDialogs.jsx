/* Customer form and alternate-contact dialogs (Phase 5). */
import { Dialog } from '../../components/Dialog.jsx';
import { Button } from '../../components/Button.jsx';
import { Banner } from '../../components/Feedback.jsx';
import { TextField, SelectField, TextAreaField } from '../../components/Field.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useOnline } from '../../app/useOnline.js';
import { actorOf, errorMessage } from '../../data/useData.js';
import { centavosToPlain } from '../../domain/money.js';
import { CUSTOMER_TYPES, validateCustomerForm, validateContactForm, workSuggestions, WORK_FIELDS, workKey } from '../../domain/customers.js';
import { createCustomer, updateCustomer, saveContact } from '../../data/customerService.js';

const focusFirstError = (formEl) => setTimeout(() => { const el = formEl && formEl.querySelector('[aria-invalid="true"]'); if (el) el.focus(); }, 0);

const blankWork = Object.fromEntries(WORK_FIELDS.map(([k]) => [workKey(k), '']));

function initialCustomer(c) {
  if (!c) return { name: '', type: 'Household', contactNumber: '', email: '', address: '', facebook: '', creditLimit: '', notes: '', ...blankWork, careOfName: '', careOfContact: '', careOfNotes: '' };
  return {
    name: c.name, type: c.type || 'Other', contactNumber: c.contactNumber || '', email: c.email || '', address: c.address || '',
    facebook: c.facebook || '', ...Object.fromEntries(WORK_FIELDS.map(([k]) => [workKey(k), (c.work && c.work[k]) || ''])), creditLimit: c.creditLimitC == null ? '' : centavosToPlain(c.creditLimitC), notes: c.notes || '',
    careOfName: (c.careOf && c.careOf.name) || '', careOfContact: (c.careOf && c.careOf.contactNumber) || '', careOfNotes: (c.careOf && c.careOf.notes) || '',
  };
}

export function CustomerFormDialog({ open, onClose, adapter, customer, customers = [], onSaved }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const isNew = !customer;
  const [form, setForm] = React.useState(() => initialCustomer(customer));
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  const formRef = React.useRef(null);
  React.useEffect(() => { if (open) { setForm(initialCustomer(customer)); setErrors({}); setError(null); } }, [open, customer && customer.id]);
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined })); };
  const companies = React.useMemo(() => workSuggestions(customers, 'company'), [customers]);
  const positions = React.useMemo(() => workSuggestions(customers, 'position'), [customers]);
  const sameName = form.name.trim() && customers.find((c) => c.nameLower === form.name.trim().toLowerCase() && (!customer || c.id !== customer.id));

  async function submit(e) {
    e.preventDefault();
    const { data, errors: errs } = validateCustomerForm(form);
    setErrors(errs);
    if (Object.keys(errs).length) { focusFirstError(formRef.current); return; }
    setBusy(true); setError(null);
    try {
      const actor = actorOf(auth.user);
      if (isNew) { const id = await createCustomer(adapter, actor, data); toast({ message: `${data.name} added.` }); onSaved && onSaved(id); }
      else { await updateCustomer(adapter, actor, customer.id, data); toast({ message: 'Changes saved.' }); onSaved && onSaved(customer.id); }
      onClose();
    } catch (err) { setError(errorMessage(err)); }
    setBusy(false);
  }

  return (
    <Dialog open={open} onClose={onClose} size="lg" title={isNew ? 'Add customer' : `Edit ${customer.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="customer-form" loading={busy} disabled={!online}>{isNew ? 'Add customer' : 'Save changes'}</Button></>}>
      <form id="customer-form" ref={formRef} onSubmit={submit} noValidate className="form-stack">
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="form-grid">
          <TextField label="Name" required value={form.name} onChange={set('name')} error={errors.name} data-autofocus placeholder="Person or business name" className="span-2" />
          <SelectField label="Customer type" required value={form.type} onChange={set('type')} error={errors.type} options={CUSTOMER_TYPES.map((t) => ({ value: t, label: t }))} />
          <TextField label="Contact number" required value={form.contactNumber} onChange={set('contactNumber')} error={errors.contactNumber} inputMode="tel" placeholder="0917 123 4567" help="Used for collection reminders." />
          <TextField label="Address" value={form.address} onChange={set('address')} className="span-2" />
          <TextField label="Email" type="email" value={form.email} onChange={set('email')} error={errors.email} />
          <TextField label="Facebook" value={form.facebook} onChange={set('facebook')} placeholder="Profile name or link" />
          <TextField label="Credit limit" value={form.creditLimit} onChange={set('creditLimit')} error={errors.creditLimit} inputMode="decimal" prefix="₱" inputClassName="num"
            help="Optional. You are warned when unpaid balances would go over it." />
          <TextAreaField label="Notes" value={form.notes} onChange={set('notes')} rows={2} className="span-2" />
        </div>
        <fieldset className="form-section">
          <legend>Work details <span className="muted">(optional)</span></legend>
          <p className="muted small">Where the customer works. Only the company is used in searches. Do not record salary or other pay amounts.</p>
          <div className="form-grid">
            <TextField label="Work (company)" value={form.workCompany} onChange={set('workCompany')} error={errors.workCompany} list="work-company-names" autoComplete="off" placeholder="Company where the customer works" />
            <datalist id="work-company-names">{companies.map((w) => <option key={w} value={w} />)}</datalist>
            <TextField label="Position" value={form.workPosition} onChange={set('workPosition')} error={errors.workPosition} list="work-position-names" autoComplete="off" placeholder="e.g. Machine operator" />
            <datalist id="work-position-names">{positions.map((w) => <option key={w} value={w} />)}</datalist>
            <TextField label="Department" value={form.workDepartment} onChange={set('workDepartment')} error={errors.workDepartment} placeholder="e.g. Production" />
            <TextField label="Payday schedule" value={form.workPayday} onChange={set('workPayday')} error={errors.workPayday} placeholder="e.g. 15th and 30th" help="When they get paid, not how much." />
            <TextField label="Work address / branch" value={form.workAddress} onChange={set('workAddress')} error={errors.workAddress} className="span-2" placeholder="e.g. Plant 2, Km 7 Highway" />
            <TextAreaField label="Work notes" value={form.workNotes} onChange={set('workNotes')} error={errors.workNotes} rows={2} className="span-2" placeholder="e.g. Night shift; visit after 6 PM" />
          </div>
        </fieldset>
        <fieldset className="form-section">
          <legend>Care of <span className="muted">(optional)</span></legend>
          <p className="muted small">The person who orders, receives deliveries and pays on behalf of this customer. Leave blank if none.</p>
          <div className="form-grid">
            <TextField label="Care of" value={form.careOfName} onChange={set('careOfName')} error={errors.careOfName} placeholder="Person handling this customer" />
            <TextField label="Care of contact number" value={form.careOfContact} onChange={set('careOfContact')} error={errors.careOfContact} inputMode="tel" placeholder="0917 123 4567" />
            <TextAreaField label="Care of notes" value={form.careOfNotes} onChange={set('careOfNotes')} error={errors.careOfNotes} rows={2} className="span-2" placeholder="e.g. Handles delivery and collection" />
          </div>
        </fieldset>
        {sameName && <Banner tone="warning">Another customer is already named “{sameName.name}”. Check that this is not the same person.</Banner>}
      </form>
    </Dialog>
  );
}

const blankContact = { name: '', relationship: '', contactNumber: '', email: '', facebook: '', address: '', notes: '', isPrimary: false };

export function ContactDialog({ open, onClose, adapter, customer, contact }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [form, setForm] = React.useState(blankContact);
  const [errors, setErrors] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  const formRef = React.useRef(null);
  React.useEffect(() => { if (open) { setForm(contact ? { ...blankContact, ...contact } : { ...blankContact, isPrimary: !(customer.alternateContacts || []).length }); setErrors({}); setError(null); } }, [open]);
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  async function submit(e) {
    e.preventDefault();
    const { data, errors: errs } = validateContactForm(form);
    setErrors(errs);
    if (Object.keys(errs).length) { focusFirstError(formRef.current); return; }
    setBusy(true); setError(null);
    try {
      await saveContact(adapter, actorOf(auth.user), customer.id, { ...data, id: contact ? contact.id : undefined });
      toast({ message: contact ? 'Contact saved.' : `${data.name} added as a contact.` });
      onClose();
    } catch (err) { setError(errorMessage(err)); }
    setBusy(false);
  }

  return (
    <Dialog open={open} onClose={onClose} title={contact ? `Edit contact ${contact.name}` : `Add contact for ${customer.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="contact-form" loading={busy} disabled={!online}>Save contact</Button></>}>
      <form id="contact-form" ref={formRef} onSubmit={submit} noValidate className="form-stack">
        {error && <Banner tone="danger">{error}</Banner>}
        <p className="muted">Someone who can be reached about this customer's account, e.g. a relative or neighbor. Not a customer.</p>
        <div className="form-grid">
          <TextField label="Name" required value={form.name} onChange={set('name')} error={errors.name} data-autofocus />
          <TextField label="Relationship" value={form.relationship} onChange={set('relationship')} placeholder="e.g. Son, Neighbor" />
          <TextField label="Contact number" value={form.contactNumber} onChange={set('contactNumber')} error={errors.contactNumber} inputMode="tel" />
          <TextField label="Email" type="email" value={form.email} onChange={set('email')} error={errors.email} />
          <TextField label="Facebook" value={form.facebook} onChange={set('facebook')} />
          <TextField label="Address" value={form.address} onChange={set('address')} />
          <TextAreaField label="Notes" value={form.notes} onChange={set('notes')} rows={2} className="span-2" />
        </div>
        <label className="checkbox"><input type="checkbox" checked={form.isPrimary} onChange={set('isPrimary')} />Primary alternate contact</label>
      </form>
    </Dialog>
  );
}
