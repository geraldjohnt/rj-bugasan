/*
 * Restock detail (Phase 8): order lines with ordered / received / remaining, receipts history, and actions:
 * Receive (BR-061, with the pre-checked "Update item cost" when the cost differs — BR-062, RQ-033), Edit, Cancel
 * (only while nothing was received — BR-060) and Close (a short delivery, D-038).
 * Phase 14: delivery expenses (D-060 … D-062) and editing a received delivery (D-063).
 * Phase 15: each line's own Expense (D-065) and Credit price (D-066).
 */
import { PageHeader, Panel, Banner, EmptyState, LoadingRows, DataTable } from '../../components/Feedback.jsx';
import { Button } from '../../components/Button.jsx';
import { Dialog } from '../../components/Dialog.jsx';
import { TextField } from '../../components/Field.jsx';
import { useToast } from '../../components/Toast.jsx';
import { Link, navigate } from '../../app/router.jsx';
import { useOnline } from '../../app/useOnline.js';
import { useAuth, usePerm } from '../../auth/AuthContext.jsx';
import { useDoc, useQuery, actorOf, errorMessage } from '../../data/useData.js';
import { receiveRestock, cancelRestock, closeRestock, editReceipt } from '../../data/purchasingService.js';
import { formatMoney, parseMoney, centavosToPlain } from '../../domain/money.js';
import { formatQty, parseQty, qtyToPlain } from '../../domain/quantity.js';
import { formatDate, today } from '../../domain/dates.js';
import { unitLabel } from '../../domain/inventory.js';
import { lineCost } from '../../domain/saleTotals.js';
import { remainingH, isOpenRestock, receivedValueC, costDiffers, planReceipt, parseExpenseLines, expenseBreakdown, receiptExpensesC, restockExpensesC, restockItemExpensesC, receiptLineCostC } from '../../domain/purchasing.js';
import { RestockStatusBadge, ExpenseLinesEditor, expenseRowsFrom } from './PurchasingParts.jsx';
import { useBatchCodes, liveBatchCodeError } from '../inventory/useBatchCodes.js';
import { batchCodeError, normalizeBatchCode, baseBatchCode } from '../../domain/batches.js';

/** D-061/D-097: "Cost incl. expenses ₱2,540 / sack · Profit ₱260 / sack" under a line; the cost incl. expenses is saved as the batch cost. */
function LandedCost({ b, unit, hasExpenses: shared }) {
  if (!b || b.landedC === null) return null;
  const hasExpenses = shared || b.itemExpenseC > 0;
  const per = `/ ${unitLabel(unit, false)}`;
  return (
    <span className="small landed-cost">
      {hasExpenses && <>Expenses {formatMoney(b.perUnitC)} {per} → cost incl. expenses <strong>{formatMoney(b.landedC)}</strong> {per} (batch cost)</>}
      {b.profitC !== null && <>{hasExpenses ? ' · ' : ''}Profit <strong className={b.profitC < 0 ? 'text-danger' : ''}>{formatMoney(b.profitC)}</strong> {per}</>}
    </span>
  );
}

/** Optional money field: '' → 0 (or null with nullable); returns { c, err }. */
function optMoney(text, { nullable = false, label = 'Amount' } = {}) {
  try {
    const c = parseMoney(text);
    if (c === null) return { c: nullable ? null : 0, err: null };
    if (c < 0) return { c: null, err: `${label} cannot be negative.` };
    return { c, err: null };
  } catch (x) { return { c: null, err: x.message }; }
}
const creditText = (item) => (item && Number.isInteger(item.installmentPriceC) ? centavosToPlain(item.installmentPriceC) : '');

function ReceiveDialog({ open, onClose, adapter, restock, itemsById }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const open_ = restock.lines.filter((l) => remainingH(l) > 0);
  const init = () => Object.fromEntries(open_.map((l) => [l.itemId, { qty: qtyToPlain(remainingH(l)), cost: centavosToPlain(l.unitCostC), price: itemsById[l.itemId] ? centavosToPlain(itemsById[l.itemId].priceC) : '', expense: '', credit: creditText(itemsById[l.itemId]), update: true }]));
  const [date, setDate] = React.useState(today());
  const [code, setCode] = React.useState('');
  const [vals, setVals] = React.useState(init);
  const [expRows, setExpRows] = React.useState([]);
  const [expErrs, setExpErrs] = React.useState({});
  const [err, setErr] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const usedCodes = useBatchCodes(adapter, open);
  React.useEffect(() => { if (open) { setVals(init()); setDate(today()); setCode(''); setErr(null); setExpRows([]); setExpErrs({}); } }, [open]);
  const codeErr = liveBatchCodeError(code, usedCodes);
  const set = (id, patch) => { setVals((v) => ({ ...v, [id]: { ...v[id], ...patch } })); setErr(null); };

  const parsed = open_.map((l) => {
    const v = vals[l.itemId] || { qty: '', cost: '', price: '', expense: '', credit: '', update: true };
    let qtyH = null, costC = null, priceC = null, qErr = null, cErr = null, pErr = null;
    try { qtyH = parseQty(v.qty, l.unit) ?? 0; } catch (x) { qErr = x.message; }
    try { costC = parseMoney(v.cost); if (costC === null) cErr = 'Required.'; } catch (x) { cErr = x.message; }
    try { priceC = parseMoney(v.price); if (priceC === null) pErr = 'Enter the selling price.'; else if (priceC < 0) pErr = 'Cannot be negative.'; } catch (x) { pErr = x.message; }
    if (!qErr && qtyH > remainingH(l)) qErr = `Only ${formatQty(remainingH(l), l.unit)} left on the order.`;
    const ex = optMoney(v.expense, { label: 'Expense' });
    const cr = optMoney(v.credit, { nullable: true, label: 'Credit price' });
    return { l, v, qtyH, costC, priceC, qErr, cErr, pErr, expenseC: ex.c, eErr: ex.err, creditC: cr.c, crErr: cr.err, item: itemsById[l.itemId] };
  });
  const totalC = parsed.reduce((s, p) => s + (p.qtyH && p.costC !== null ? lineCost(p.qtyH, p.costC) : 0), 0);
  const exp = parseExpenseLines(expRows);
  const breakdown = expenseBreakdown(parsed.map((p) => ({ qtyH: p.qtyH || 0, unitCostC: p.costC, priceC: p.priceC, expenseC: p.expenseC || 0 })), exp.totalC);
  const itemExpC = parsed.reduce((s, p) => s + (p.qtyH > 0 && p.expenseC ? p.expenseC : 0), 0);

  async function submit(e) {
    e.preventDefault();
    const cErr = batchCodeError(code, { used: usedCodes });
    if (cErr) { setErr(`Batch code: ${cErr}`); return; }
    const bad = parsed.find((p) => p.qErr || (p.qtyH > 0 && (p.cErr || p.pErr || p.eErr || p.crErr)));
    if (bad) { setErr(`${bad.l.itemName}: ${bad.qErr || bad.cErr || bad.pErr || bad.eErr || bad.crErr}`); return; }
    setExpErrs(exp.errors);
    if (Object.keys(exp.errors).length) { setErr('Check the expenses.'); return; }
    const input = { date, batchCode: normalizeBatchCode(code), today: today(), expenses: exp.lines, lines: parsed.map((p) => ({ itemId: p.l.itemId, qtyH: p.qtyH || 0, unitCostC: p.costC ?? 0, priceC: p.priceC ?? null, expenseC: p.qtyH > 0 ? (p.expenseC || 0) : 0, creditC: p.qtyH > 0 ? p.creditC : null, updateCost: !!p.v.update })) };
    try { planReceipt(restock, input); } catch (x) { setErr(x.message); return; }
    setBusy(true); setErr(null);
    try {
      const r = await receiveRestock(adapter, actorOf(auth.user), restock.id, input);
      toast({ message: (r.status === 'RECEIVED' ? `Received as batch ${r.batchId}. ${restock.id} is complete.` : `Received ${formatMoney(r.valueC)} as batch ${r.batchId}. The rest is still to come.`) + (r.expensesC ? ` Expenses of ${formatMoney(r.expensesC)} recorded on the Expenses page.` : '') });
      onClose();
    } catch (x) { setErr(errorMessage(x)); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={`Receive goods — ${restock.id}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="receive-form" icon="receive" loading={busy} disabled={!online}>Receive and add to stock</Button></>}>
      <form id="receive-form" onSubmit={submit} noValidate className="form-stack">
        {err && <Banner tone="danger">{err}</Banner>}
        <p className="muted">Enter what actually arrived, its cost, its own expense (total for the line, e.g. unloading), its cash price and its credit price. Leave 0 for items that did not come yet. This delivery becomes one batch with the batch code you type; older batches are sold first. Other expenses of the whole delivery go below, are split by value and are recorded on the Expenses page; an item's own expense stays on this restock. Both are added to the cost: the batch cost is the cost incl. expenses, which sales and reports use.</p>
        <TextField label="Date received" type="date" required value={date} max={today()} onChange={(e) => { setDate(e.target.value); setErr(null); }} className="receive-date"
          help={date && date < restock.orderDate ? `Before the order date (${formatDate(restock.orderDate)}); the order date will move back to this date.` : 'Change it when entering an older delivery.'} />
        <TextField label="Batch code" required value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(null); }} className="batch-code-field" maxLength={30} autoComplete="off"
          error={codeErr} help={codeErr ? null : 'Shared by every item in this delivery. Must not be used by another batch.'} />
        <div className="list-rows">
          {parsed.map((p, i) => {
            const differs = p.item && p.costC !== null && costDiffers(p.item, p.costC);
            return (
              <div className="receive-row" key={p.l.itemId}>
                <div className="receive-item"><strong>{p.l.itemName}</strong><span className="muted small">{p.item && p.item.sku ? <span className="sku">{p.item.sku}</span> : null}{p.item && p.item.sku ? ' · ' : ''}{formatQty(remainingH(p.l), p.l.unit)} to receive{p.item ? ` · in stock ${formatQty(p.item.qtyH, p.item.unit)}` : ''}</span></div>
                <TextField label="Received" aria-label={`Received ${p.l.itemName}`} value={p.v.qty} onChange={(e) => set(p.l.itemId, { qty: e.target.value })} inputMode="decimal" suffix={unitLabel(p.l.unit)} inputClassName="num" error={p.qErr} />
                <TextField label="Unit cost" aria-label={`Unit cost ${p.l.itemName}`} value={p.v.cost} onChange={(e) => set(p.l.itemId, { cost: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.qtyH ? p.cErr : null} />
                <TextField label="Expense" aria-label={`Expense ${p.l.itemName}`} value={p.v.expense} onChange={(e) => set(p.l.itemId, { expense: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" placeholder="0" error={p.qtyH ? p.eErr : null} />
                <TextField label="Cash price" aria-label={`Cash price ${p.l.itemName}`} value={p.v.price} onChange={(e) => set(p.l.itemId, { price: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.qtyH ? p.pErr : null} />
                <TextField label="Credit price" aria-label={`Credit price ${p.l.itemName}`} value={p.v.credit} onChange={(e) => set(p.l.itemId, { credit: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.qtyH ? p.crErr : null}
                  help={p.item && p.creditC !== null && p.creditC !== (Number.isInteger(p.item.installmentPriceC) ? p.item.installmentPriceC : null) ? 'Updates the item' : null} />
                <div className="receive-cost">
                  {(differs || (p.item && p.priceC !== null && p.priceC !== p.item.priceC)) && p.qtyH > 0 ? (
                    <label className="checkbox"><input type="checkbox" checked={!!p.v.update} onChange={(e) => set(p.l.itemId, { update: e.target.checked })} />
                      Make these the item's default cost and price</label>
                  ) : <span className="muted small">{p.item ? `Defaults: cost ${formatMoney(p.item.costC)}, price ${formatMoney(p.item.priceC)}` : ''}</span>}
                </div>
                {p.qtyH > 0 && <div className="receive-landed"><LandedCost b={breakdown[i]} unit={p.l.unit} hasExpenses={exp.totalC > 0} /></div>}
              </div>
            );
          })}
        </div>
        <div className="field-label">Other expenses of this delivery</div>
        <ExpenseLinesEditor adapter={adapter} rows={expRows} setRows={(f) => { setExpRows(f); setExpErrs({}); }} errors={expErrs} />
        <div className="summary-box">
          <div className="row"><span>Value received</span><strong>{formatMoney(totalC)}</strong></div>
          {itemExpC > 0 && <div className="row"><span>Item expenses (not on the Expenses page)</span><strong>{formatMoney(itemExpC)}</strong></div>}
          {exp.totalC > 0 && <div className="row"><span>Other expenses (split by value)</span><strong>{formatMoney(exp.totalC)}</strong></div>}
          {(itemExpC + exp.totalC) > 0 && <div className="row"><span>Total incl. expenses</span><strong>{formatMoney(totalC + itemExpC + exp.totalC)}</strong></div>}
        </div>
      </form>
    </Dialog>
  );
}


/** D-063: edit a received delivery — unit cost, cash price and its expenses; D-065/D-066 the line's expense and credit price. Quantities are fixed. */
function EditReceiptDialog({ open, onClose, adapter, restock, receipt, itemsById }) {
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const init = () => Object.fromEntries(receipt.lines.map((l) => [l.itemId, { cost: centavosToPlain(l.unitCostC), price: Number.isInteger(l.priceC) ? centavosToPlain(l.priceC) : '', expense: l.expenseC ? centavosToPlain(l.expenseC) : '', credit: creditText(itemsById[l.itemId]) }]));
  const [vals, setVals] = React.useState(init);
  const [date, setDate] = React.useState(receipt.date);
  const [code, setCode] = React.useState(() => baseBatchCode(receipt.batchId));
  const usedCodes = useBatchCodes(adapter, open);
  const codeErr = liveBatchCodeError(code, usedCodes, baseBatchCode(receipt.batchId));
  const codeChanged = normalizeBatchCode(code) !== baseBatchCode(receipt.batchId);
  const [expRows, setExpRows] = React.useState(() => expenseRowsFrom(receipt.expenses));
  const [expErrs, setExpErrs] = React.useState({});
  const [err, setErr] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const set = (id, patch) => { setVals((v) => ({ ...v, [id]: { ...v[id], ...patch } })); setErr(null); };
  const parsed = receipt.lines.map((l) => {
    const v = vals[l.itemId];
    let costC = null, priceC = null, cErr = null, pErr = null;
    try { costC = parseMoney(v.cost); if (costC === null) cErr = 'Required.'; else if (costC < 0) cErr = 'Cannot be negative.'; } catch (x) { cErr = x.message; }
    try { priceC = parseMoney(v.price); if (priceC === null) pErr = 'Enter the selling price.'; else if (priceC < 0) pErr = 'Cannot be negative.'; } catch (x) { pErr = x.message; }
    const ex = optMoney(v.expense, { label: 'Expense' });
    const cr = optMoney(v.credit, { nullable: true, label: 'Credit price' });
    const item = itemsById[l.itemId];
    return { l, v, costC, priceC, cErr, pErr, expenseC: ex.c, eErr: ex.err, creditC: cr.c, crErr: cr.err, item, oldCredit: item && Number.isInteger(item.installmentPriceC) ? item.installmentPriceC : null };
  });
  const exp = parseExpenseLines(expRows);
  const breakdown = expenseBreakdown(parsed.map((p) => ({ qtyH: p.l.qtyH, unitCostC: p.costC, priceC: p.priceC, expenseC: p.expenseC || 0 })), exp.totalC);
  const itemExpC = parsed.reduce((s, p) => s + (p.expenseC || 0), 0);
  const valueC = parsed.reduce((s, p) => s + (p.costC !== null ? lineCost(p.l.qtyH, p.costC) : 0), 0);
  // D-097: the batch cost is the cost incl. expenses, so a new unit cost or a new expense changes it.
  const costChanged = parsed.some((p, i) => breakdown[i].landedC !== null && breakdown[i].landedC !== receiptLineCostC(p.l));

  async function submit(e) {
    e.preventDefault();
    const bad = parsed.find((p) => p.cErr || p.pErr || p.eErr || p.crErr);
    if (bad) { setErr(`${bad.l.itemName}: ${bad.cErr || bad.pErr || bad.eErr || bad.crErr}`); return; }
    if (!date) { setErr('Enter the date received.'); return; }
    const cErr = batchCodeError(code, { used: usedCodes, self: baseBatchCode(receipt.batchId) });
    if (cErr) { setErr(`Batch code: ${cErr}`); return; }
    setExpErrs(exp.errors);
    if (Object.keys(exp.errors).length) { setErr('Check the expenses.'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await editReceipt(adapter, actorOf(auth.user), restock.id, receipt.batchId, {
        date, today: today(), batchCode: normalizeBatchCode(code),
        lines: parsed.map((p) => ({ itemId: p.l.itemId, unitCostC: p.costC, priceC: p.priceC, expenseC: p.expenseC || 0, creditC: p.creditC })), expenses: exp.lines,
      });
      toast({ message: !r.changed ? 'Nothing changed.' : `Delivery ${r.batchId || receipt.batchId} updated.` + (r.renamed ? ` Batch code changed from ${receipt.batchId}.` : '') + (r.salesUpdated ? ` Cost updated on ${r.salesUpdated} sale${r.salesUpdated === 1 ? '' : 's'}.` : '') });
      onClose();
    } catch (x) { setErr(errorMessage(x)); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={`Edit delivery ${receipt.batchId}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="edit-receipt-form" icon="save" loading={busy} disabled={!online}>Save changes</Button></>}>
      <form id="edit-receipt-form" onSubmit={submit} noValidate className="form-stack">
        {err && <Banner tone="danger">{err}</Banner>}
        <TextField label="Date received" type="date" required value={date} max={today()} onChange={(e) => { setDate(e.target.value); setErr(null); }} className="receive-date"
          help={date && date !== receipt.date ? `Was ${formatDate(receipt.date)}.` + (date < restock.orderDate ? ` The order date (${formatDate(restock.orderDate)}) will move back to this date.` : '') + ' The batch and its other expenses move to this date.' : null} />
        <TextField label="Batch code" required value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(null); }} className="batch-code-field" maxLength={30} autoComplete="off"
          error={codeErr} help={codeErr ? null : codeChanged ? `Was ${baseBatchCode(receipt.batchId)}. The new code replaces it on the items' batches, this delivery, its expenses and sales made from it (stock movement history keeps the old code).` : null} />
        <p className="muted">Quantities cannot change here (use a stock adjustment). A new cost or expense changes the batch cost (cost incl. expenses) and the profit of sales already made from this batch; a new price applies to the stock still in this batch.</p>
        <div className="list-rows">
          {parsed.map((p, i) => (
            <div className="receive-row receive-row-edit" key={p.l.itemId}>
              <div className="receive-item"><strong>{p.l.itemName}</strong><span className="muted small">{p.item && p.item.sku ? <><span className="sku">{p.item.sku}</span> · </> : null}{formatQty(p.l.qtyH, p.l.unit)} received</span></div>
              <TextField label="Unit cost" aria-label={`Unit cost ${p.l.itemName}`} value={p.v.cost} onChange={(e) => set(p.l.itemId, { cost: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.cErr} help={p.costC !== null && p.costC !== p.l.unitCostC ? `Was ${formatMoney(p.l.unitCostC)}` : null} />
              <TextField label="Expense" aria-label={`Expense ${p.l.itemName}`} value={p.v.expense} onChange={(e) => set(p.l.itemId, { expense: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" placeholder="0" error={p.eErr} help={p.expenseC !== null && p.expenseC !== (p.l.expenseC || 0) ? `Was ${formatMoney(p.l.expenseC || 0)}` : null} />
              <TextField label="Cash price" aria-label={`Cash price ${p.l.itemName}`} value={p.v.price} onChange={(e) => set(p.l.itemId, { price: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.pErr} help={Number.isInteger(p.l.priceC) && p.priceC !== null && p.priceC !== p.l.priceC ? `Was ${formatMoney(p.l.priceC)}` : null} />
              <TextField label="Credit price" aria-label={`Credit price ${p.l.itemName}`} value={p.v.credit} onChange={(e) => set(p.l.itemId, { credit: e.target.value })} inputMode="decimal" prefix="₱" inputClassName="num" error={p.crErr}
                help={p.creditC !== null && p.creditC !== p.oldCredit ? `Item's is ${p.oldCredit === null ? 'not set' : formatMoney(p.oldCredit)}` : null} />
              <div className="receive-landed"><LandedCost b={breakdown[i]} unit={p.l.unit} hasExpenses={exp.totalC > 0} /></div>
            </div>
          ))}
        </div>
        <div className="field-label">Other expenses of this delivery</div>
        <ExpenseLinesEditor adapter={adapter} rows={expRows} setRows={(f) => { setExpRows(f); setExpErrs({}); }} errors={expErrs} />
        {costChanged && <Banner tone="info">The batch cost changes. Profit on sales already made from batch {receipt.batchId} will be recalculated with the new cost incl. expenses.</Banner>}
        <div className="summary-box">
          <div className="row"><span>Value received</span><strong>{formatMoney(valueC)}</strong></div>
          {itemExpC > 0 && <div className="row"><span>Item expenses (not on the Expenses page)</span><strong>{formatMoney(itemExpC)}</strong></div>}
          <div className="row"><span>Other expenses</span><strong>{formatMoney(exp.totalC)}</strong></div>
        </div>
      </form>
    </Dialog>
  );
}

function ReasonDialog({ open, onClose, title, intro, label, confirmLabel, tone = 'danger', onConfirm }) {
  const online = useOnline();
  const [reason, setReason] = React.useState('');
  const [err, setErr] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setReason(''); setErr(null); } }, [open]);
  async function submit(e) {
    e.preventDefault();
    if (!reason.trim()) { setErr('Enter the reason.'); return; }
    setBusy(true); setErr(null);
    try { await onConfirm(reason); onClose(); } catch (x) { setErr(errorMessage(x)); }
    setBusy(false);
  }
  return (
    <Dialog open={open} onClose={onClose} size="sm" title={title}
      footer={<><Button onClick={onClose}>Back</Button><Button variant={tone} type="submit" form="reason-form" loading={busy} disabled={!online}>{confirmLabel}</Button></>}>
      <form id="reason-form" onSubmit={submit} noValidate className="form-stack">
        <p>{intro}</p>
        <TextField label={label} required value={reason} onChange={(e) => { setReason(e.target.value); setErr(null); }} error={err} data-autofocus />
      </form>
    </Dialog>
  );
}

export { ReasonDialog };

export function RestockDetailPage({ adapter, id }) {
  const perm = usePerm();
  const { doc: r, error } = useDoc(adapter, 'restocks', id);
  const { rows: items } = useQuery(adapter, 'items', { orderBy: [['nameLower', 'asc']] }, 'restock-items');
  const auth = useAuth();
  const toast = useToast();
  const online = useOnline();
  const [dialog, setDialog] = React.useState(null);
  const [editing, setEditing] = React.useState(null);
  if (r === undefined) return <div className="page"><LoadingRows label="Loading restock" /></div>;
  if (!r) return <div className="page stack"><Link to="/restocks" className="back-link">← Restocks</Link><EmptyState icon="restocks" title="Restock not found">{error ? errorMessage(error) : 'Check the restock number.'}</EmptyState></div>;
  const itemsById = Object.fromEntries((items || []).map((i) => [i.id, i]));
  const open = isOpenRestock(r);
  const actor = () => actorOf(auth.user);
  const lineCols = [
    { key: 'item', header: 'Item', className: 'key-col wrap', render: (l) => <><Link to={`/items/${l.itemId}`}>{l.itemName}</Link>{itemsById[l.itemId] && itemsById[l.itemId].sku && <span className="cell-sub sku">{itemsById[l.itemId].sku}</span>}</> },
    { key: 'ordered', header: 'Ordered', align: 'right', render: (l) => formatQty(l.qtyOrderedH, l.unit) },
    { key: 'received', header: 'Received', align: 'right', render: (l) => formatQty(l.qtyReceivedH || 0, l.unit) },
    { key: 'remaining', header: 'To receive', align: 'right', render: (l) => (remainingH(l) && r.status !== 'CANCELLED' && !r.closed ? <strong>{formatQty(remainingH(l), l.unit)}</strong> : '—') },
    { key: 'cost', header: 'Unit cost', align: 'right', render: (l) => formatMoney(l.unitCostC) },
    { key: 'amount', header: 'Amount', align: 'right', render: (l) => formatMoney(lineCost(l.qtyOrderedH, l.unitCostC)) },
  ];
  const receipts = (r.receipts || []).map((rc, i) => ({ ...rc, id: String(i) }));
  const receiptCols = [
    { key: 'date', header: 'Date', render: (rc) => formatDate(rc.date) },
    { key: 'batch', header: 'Batch', render: (rc) => rc.batchId || '—' },
    { key: 'lines', header: 'Received', className: 'wrap', render: (rc) => rc.lines.map((l) => `${formatQty(l.qtyH, l.unit)} ${l.itemName}${itemsById[l.itemId] && itemsById[l.itemId].sku ? ` [${itemsById[l.itemId].sku}]` : ''} @ ${formatMoney(l.unitCostC)}` + (receiptLineCostC(l) !== l.unitCostC ? ` (cost incl. expenses ${formatMoney(receiptLineCostC(l))})` : '') + (Number.isInteger(l.priceC) ? ` (sells ${formatMoney(l.priceC)})` : '')).join(', ') },
    { key: 'expenses', header: 'Expenses', className: 'wrap', render: (rc) => ((rc.expenses || []).length || rc.lines.some((l) => l.expenseC)
      ? <>{[...rc.lines.filter((l) => l.expenseC).map((l) => `${l.itemName} ${formatMoney(l.expenseC)} (item)`), ...(rc.expenses || []).map((x) => `${x.name} ${formatMoney(x.amountC)}`)].join(', ')}<span className="cell-sub">Total {formatMoney(receiptExpensesC(rc))}</span></>
      : <span className="muted">—</span>) },
    { key: 'by', header: 'By', render: (rc) => <>{rc.byName || '—'}{rc.edited && <span className="cell-sub">Edited {formatDate(rc.edited.at.slice(0, 10))}</span>}</> },
    { key: 'value', header: 'Value', align: 'right', render: (rc) => formatMoney(rc.lines.reduce((s, l) => s + lineCost(l.qtyH, l.unitCostC), 0)) },
    { key: 'actions', header: '', align: 'right', render: (rc) => (r.status !== 'CANCELLED' && rc.batchId
      && perm.can('restocks', 'edit') ? <Button size="sm" icon="edit" onClick={() => setEditing(rc.batchId)} disabled={!online}>Edit</Button> : null) },
  ];
  const editingReceipt = editing && (r.receipts || []).find((x) => x.batchId === editing);
  return (
    <div className="page stack">
      <Link to="/restocks" className="back-link">← Restocks</Link>
      <PageHeader title={<span className="page-title-row">{r.id}<RestockStatusBadge restock={r} today={today()} /></span>}
        description={<>From <Link to={`/suppliers/${r.supplierId}`}>{r.supplierName}</Link> · ordered {formatDate(r.orderDate)}{r.expectedDate ? ` · expected ${formatDate(r.expectedDate)}` : ''}</>}
        actions={open && <div className="button-row">
          {perm.can('restocks', 'edit') && <Button variant="primary" icon="receive" onClick={() => setDialog('receive')} disabled={!online || !items}>Receive goods</Button>}
          {perm.can('restocks', 'edit') && <Button icon="edit" onClick={() => navigate(`/restocks/${id}/edit`)} disabled={!online}>Edit order</Button>}
          {r.status === 'ORDERED' && perm.can('restocks', 'delete') && <Button icon="cancel" onClick={() => setDialog('cancel')} disabled={!online}>Cancel order</Button>}
          {r.status === 'PARTIALLY_RECEIVED' && perm.can('restocks', 'edit') && <Button icon="close2" onClick={() => setDialog('close')} disabled={!online}>Close order</Button>}
        </div>} />
      {r.status === 'CANCELLED' && <Banner tone="warning">Cancelled: {r.cancel && r.cancel.reason}</Banner>}
      {r.closed && <Banner tone="info">Closed without the rest of the goods: {r.closed.reason}</Banner>}
      <div className="stat-strip">
        <div className="stat"><div className="stat-label">Order total</div><div className="stat-value">{formatMoney(r.totalCostC)}</div></div>
        <div className="stat"><div className="stat-label">Received value</div><div className="stat-value">{formatMoney(receivedValueC(r))}</div></div>
        <div className="stat"><div className="stat-label">Expenses</div><div className="stat-value">{formatMoney(restockExpensesC(r))}</div><div className="stat-sub">on the Expenses page{restockItemExpensesC(r) ? ` · item expenses ${formatMoney(restockItemExpensesC(r))} not included` : ''}</div></div>
        <div className="stat"><div className="stat-label">Deliveries</div><div className="stat-value">{receipts.length}</div></div>
      </div>
      <Panel title="Order" flush><DataTable caption="Order lines" columns={lineCols} rows={r.lines.map((l) => ({ ...l, id: l.itemId }))} /></Panel>
      <Panel title="Deliveries received" flush>
        <DataTable caption="Deliveries" columns={receiptCols} rows={receipts} empty={<EmptyState icon="receive" title="Nothing received yet">{open ? 'Use “Receive goods” when the delivery arrives.' : null}</EmptyState>} />
      </Panel>
      {r.notes && <Panel title="Notes"><p>{r.notes}</p></Panel>}
      {dialog === 'receive' && <ReceiveDialog open onClose={() => setDialog(null)} adapter={adapter} restock={r} itemsById={itemsById} />}
      {editingReceipt && <EditReceiptDialog key={editing} open onClose={() => setEditing(null)} adapter={adapter} restock={r} receipt={editingReceipt} itemsById={itemsById} />}
      <ReasonDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} title={`Cancel ${r.id}?`} label="Reason" confirmLabel="Cancel order"
        intro="Nothing was received on this order, so stock does not change. A cancelled order cannot be reopened."
        onConfirm={async (why) => { await cancelRestock(adapter, actor(), id, why); toast({ message: `Order ${id} cancelled.` }); }} />
      <ReasonDialog open={dialog === 'close'} onClose={() => setDialog(null)} title={`Close ${r.id}?`} label="Reason" confirmLabel="Close order" tone="primary"
        intro="Use this when the rest of the order will not arrive. What was received stays in stock; the remaining quantities are no longer expected."
        onConfirm={async (why) => { await closeRestock(adapter, actor(), id, why); toast({ message: `Order ${id} closed.` }); }} />
    </div>
  );
}
