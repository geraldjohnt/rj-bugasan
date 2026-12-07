/*
 * Reports (Phase 10, RQ-036 … RQ-039): Sales, Profit by item, Profit & loss (net profit), Cash collected,
 * Receivables aging, Inventory valuation, Movements & losses, Restocks by supplier. The customer statement lives on
 * each customer's page (Statement tab). Every report has a date range (where it applies), Print / Save as PDF and
 * CSV export. URL: #/reports/{tab}?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Phase 19 (D-085, D-086): a Search box (all reports but Profit & loss) that filters the rows and totals, also by a
 * customer's Care of and company; customer reports get a Care of column when a shown row has one; print and CSV
 * state the search; Receivables aging shows each customer's earliest unpaid due date.
 */
import { PageHeader, Panel, Banner, EmptyState, LoadingRows, Tabs, DataTable } from '../../components/Feedback.jsx';
import { Button } from '../../components/Button.jsx';
import { TextField, SelectField } from '../../components/Field.jsx';
import { useToast } from '../../components/Toast.jsx';
import { Link, navigate } from '../../app/router.jsx';
import { useQuery, errorMessage } from '../../data/useData.js';
import { formatMoney } from '../../domain/money.js';
import { formatQty } from '../../domain/quantity.js';
import { formatDate, today, isValidDate } from '../../domain/dates.js';
import { TERMS_LABELS, METHOD_LABELS, PAYMENT_STATUS_LABELS } from '../../domain/sales.js';
import { ALL_EXPENSE_CATEGORIES } from '../../domain/purchasing.js';
import {
  presets, monthBounds, periodLabel, salesSummary, profitByItem, profitAndLoss, cashCollected, receivablesAging, inventoryValuation,
  movementReport, restocksBySupplier, AGING, AGING_LABELS, METHOD_ORDER, formatPct, toCsv, csvMoney, csvQty, saleCostC,
  filterReportData, filterItemRows, csvLine, salesByBatch, filterBatchRows, marginBp,
} from '../../domain/reports.js';
import { BATCH_SOURCE_LABELS } from '../../domain/batches.js';
import { matchesCustomer, careOfName } from '../../domain/customers.js';
import { usePrint, useBusiness } from '../sales/Print.jsx';
import { usePerm } from '../../auth/AuthContext.jsx';
import { useEnsureLandedCosts } from '../purchasing/PurchasingParts.jsx';

export const REPORTS = [
  { value: 'sales', label: 'Sales' },
  { value: 'profit', label: 'Profit by item', costs: true },
  { value: 'pnl', label: 'Profit & loss', costs: true, noSearch: true },
  { value: 'cash', label: 'Cash collected' },
  { value: 'aging', label: 'Receivables aging', noRange: true },
  { value: 'inventory', label: 'Inventory valuation', noRange: true, costs: true },
  { value: 'movements', label: 'Movements & losses' },
  { value: 'restocks', label: 'Restocks by supplier' },
];

/*
 * Phase 18 (D-079): without "See costs & profit" the cost-only reports are hidden and the others lose their
 * cost, profit and value columns and figures (screen, print and CSV alike).
 */
const COST_COLUMNS = { sales: ['cogs', 'profit', 'm'], movements: ['v', 'in', 'out'], restocks: ['v'] };
const COST_STATS = /profit|cost|loss|value/i;
export function hideCosts(tab, report) {
  if (!report) return report;
  const drop = COST_COLUMNS[tab] || [];
  return {
    ...report,
    stats: (report.stats || []).filter(([label]) => !COST_STATS.test(label)),
    note: tab === 'movements' ? null : report.note,
    sections: report.sections.map((sec) => {
      const keep = sec.columns.map((c) => !drop.includes(c.key));
      return { ...sec, columns: sec.columns.filter((c, i) => keep[i]), footer: sec.footer ? sec.footer.filter((f, i) => keep[i]) : sec.footer };
    }),
  };
}

/** Download text as a file (works from file:// in Chromium, Edge and Firefox). */
export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿' + text], { type }); // BOM so Excel reads ₱ and ñ correctly
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* Each report: data needs + build(data, range) → { stats: [[label, value]], sections: [{ title, columns, rows, footer, csv }] }.
 * columns: [{ key, header, align, render(row), csv(row), csvOnly }] — csv() gives the plain value for export; csvOnly
 * columns are left off the screen and the printout (see onScreen). */
const money = (k) => ({ align: 'right', render: (r) => formatMoney(r[k]), csv: (r) => csvMoney(r[k]) });

/** A section without its csvOnly columns (and their footer cells), for the screen and the printout. */
const onScreen = (sec) => {
  if (!sec.columns.some((c) => c.csvOnly)) return sec;
  const keep = sec.columns.map((c) => !c.csvOnly);
  return { ...sec, columns: sec.columns.filter((c, i) => keep[i]), footer: sec.footer ? sec.footer.filter((f, i) => keep[i]) : sec.footer };
};

/** D-067: an item's SKU from the loaded items ('' when unknown). */
const skuOf = (d, itemId) => { const i = (d.items || []).find((x) => x.id === itemId); return (i && i.sku) || ''; };

/** What each report's Search looks in (placeholder text). */
const SEARCH_HINTS = {
  sales: 'Customer, care of, company, sale no., item, SKU or batch', cash: 'Customer, care of, company, payment or sale no.',
  aging: 'Customer, care of, company or sale no.', profit: 'Item name or SKU', inventory: 'Item name or SKU',
  movements: 'Item name, SKU or reason', restocks: 'Supplier or order no.',
};

/*
 * D-085: customer reports get a "Care of" column right after the customer column, only when a shown row's customer
 * has a Care of. The footer (positional) gets an empty cell in the same place.
 */
const CUSTOMER_COL = { sales: 'cust', cash: 'cust', aging: 'c' };
export function addCareOfColumn(tab, report, customersById) {
  const after = CUSTOMER_COL[tab];
  if (!report || !after) return report;
  const coOf = (r) => careOfName(customersById.get(r.customerId));
  return {
    ...report,
    sections: report.sections.map((sec) => {
      const at = sec.columns.findIndex((c) => c.key === after);
      if (at < 0 || !sec.rows.some(coOf)) return sec;
      const col = { key: 'careof', header: 'Care of', className: 'wrap', render: (r) => coOf(r) || '—', csv: (r) => coOf(r) };
      const columns = [...sec.columns.slice(0, at + 1), col, ...sec.columns.slice(at + 1)];
      const footer = sec.footer ? [...sec.footer.slice(0, at + 1), '', ...sec.footer.slice(at + 1)] : sec.footer;
      return { ...sec, columns, footer };
    }),
  };
}

function buildReport(tab, data, from, to, now, search = '', ctx = {}) {
  const d = filterReportData(tab, data, search, ctx);
  if (tab === 'sales') {
    // D-095: one row per stock batch, summed over the sales of the period.
    const s = salesSummary(d.sales, from, to);
    const rows = filterBatchRows(salesByBatch(d.sales, from, to), search, ctx.skuById);
    const t = rows.reduce((a, r) => ({ rev: a.rev + r.revenueC, cogs: a.cogs + r.cogsC }), { rev: 0, cogs: 0 });
    const srcOf = (r) => (r.batchId ? (r.supplierName || BATCH_SOURCE_LABELS[r.source] || '') : '');
    return {
      stats: [['Sales', s.count], ['Revenue', formatMoney(s.revenueC)], ['Gross profit', `${formatMoney(s.grossProfitC)} (${formatPct(s.marginBp)})`], ['Still to collect', formatMoney(s.balanceC)]],
      note: [
        'One row per stock batch. A sale that took stock from two batches counts in both rows; its discount is spread over them.',
        s.cancelledCount ? `${s.cancelledCount} cancelled sale(s) in this period are not counted.` : null,
        s.chargesC ? `Other charges (${formatMoney(s.chargesC)}, delivery fee …) are in the Revenue figure above but not in the batch rows.` : null,
      ].filter(Boolean).join(' '),
      sections: [{
        title: 'Sales by batch', rows,
        columns: [
          { key: 'batch', header: 'Batch', render: (r) => (r.batchId ? <span className="sku">{r.batchId}</span> : <span className="muted">No batch</span>), csv: (r) => r.batchId || '' },
          { key: 'bdate', header: 'Batch date', render: (r) => (r.batchDate ? formatDate(r.batchDate) : '—'), csv: (r) => r.batchDate || '' },
          { key: 'item', header: 'Item', className: 'wrap', render: (r) => <><Link to={`/items/${r.itemId}`}>{r.itemName}</Link>{skuOf(d, r.itemId) && <span className="cell-sub sku">{skuOf(d, r.itemId)}</span>}</>, csv: (r) => r.itemName },
          { key: 'sku', header: 'SKU', csvOnly: true, render: (r) => skuOf(d, r.itemId), csv: (r) => skuOf(d, r.itemId) },
          { key: 'src', header: 'Supplier / source', className: 'wrap', render: (r) => srcOf(r) || '—', csv: (r) => srcOf(r) },
          { key: 'qty', header: 'Quantity sold', align: 'right', render: (r) => formatQty(r.qtyH, r.unit), csv: (r) => csvQty(r.qtyH) },
          { key: 'unit', header: 'Unit', csvOnly: true, render: (r) => (r.unit === 'SACK' ? 'sack' : 'kg'), csv: (r) => (r.unit === 'SACK' ? 'sack' : 'kg') },
          { key: 'n', header: 'Sales', align: 'right', render: (r) => r.sales, csv: (r) => r.sales },
          { key: 'rev', header: 'Revenue', ...money('revenueC') },
          { key: 'cogs', header: 'Cost', ...money('cogsC') },
          { key: 'profit', header: 'Gross profit', ...money('profitC') },
          { key: 'm', header: 'Margin', align: 'right', render: (r) => formatPct(r.marginBp), csv: (r) => (r.marginBp === null ? '' : (r.marginBp / 100).toFixed(2)) },
        ],
        footer: ['Total', '', '', '', '', '', '', '', formatMoney(t.rev), formatMoney(t.cogs), formatMoney(t.rev - t.cogs), formatPct(marginBp(t.rev - t.cogs, t.rev))],
      }],
    };
  }
  if (tab === 'profit') {
    const rows = filterItemRows(profitByItem(d.sales, from, to), search, ctx.skuById).map((r) => ({ ...r, id: r.itemId }));
    const t = rows.reduce((a, r) => ({ rev: a.rev + r.revenueC, cogs: a.cogs + r.cogsC }), { rev: 0, cogs: 0 });
    return {
      stats: [['Items sold', rows.length], ['Revenue', formatMoney(t.rev)], ['Cost of goods', formatMoney(t.cogs)], ['Gross profit', formatMoney(t.rev - t.cogs)], ['Other charges', formatMoney(salesSummary(d.sales, from, to).chargesC)]],
      note: 'Sale discounts are spread over the items of each sale in proportion to their amounts. Cost is the cost of the batches each sale took (oldest first). Other charges (delivery fee …) are not item revenue; see Profit & loss.',
      sections: [{
        title: 'Profit by item', rows,
        columns: [
          { key: 'item', header: 'Item', className: 'wrap', render: (r) => <Link to={`/items/${r.itemId}`}>{r.itemName}</Link>, csv: (r) => r.itemName },
          { key: 'sku', header: 'SKU', render: (r) => <span className="sku">{skuOf(d, r.itemId)}</span>, csv: (r) => skuOf(d, r.itemId) },
          { key: 'qty', header: 'Quantity sold', align: 'right', render: (r) => formatQty(r.qtyH, r.unit), csv: (r) => csvQty(r.qtyH) },
          { key: 'unit', header: 'Unit', render: (r) => (r.unit === 'SACK' ? 'sack' : 'kg'), csv: (r) => (r.unit === 'SACK' ? 'sack' : 'kg') },
          { key: 'rev', header: 'Revenue', ...money('revenueC') },
          { key: 'cogs', header: 'Cost', ...money('cogsC') },
          { key: 'profit', header: 'Gross profit', ...money('profitC') },
          { key: 'm', header: 'Margin', align: 'right', render: (r) => formatPct(r.marginBp), csv: (r) => (r.marginBp === null ? '' : (r.marginBp / 100).toFixed(2)) },
        ],
        footer: ['Total', '', '', '', formatMoney(t.rev), formatMoney(t.cogs), formatMoney(t.rev - t.cogs), ''],
      }],
    };
  }
  if (tab === 'pnl') {
    const p = profitAndLoss(d.sales, d.expenses, from, to);
    const lines = [
      { id: 'prod', label: 'Product sales (after discounts)', v: p.productRevenueC },
      { id: 'chg', label: 'Other charges (delivery fee …)', v: p.chargesC },
      { id: 'rev', label: 'Revenue (sales at sale date)', v: p.revenueC, strong: true },
      { id: 'cogs', label: 'Cost of goods sold', v: -p.cogsC },
      { id: 'gross', label: 'Gross profit', v: p.grossProfitC, strong: true },
      ...ALL_EXPENSE_CATEGORIES.filter((c) => p.byCategory[c]).map((c) => ({ id: 'e-' + c, label: `Expense: ${c}`, v: -p.byCategory[c] })),
      { id: 'exp', label: 'Total expenses', v: -p.expensesC },
      ...(p.inCostC ? [{ id: 'incost', label: `Restock expenses ${formatMoney(p.inCostC)} are already in the cost of goods sold (not subtracted again)`, v: 0, info: true }] : []),
      { id: 'net', label: 'Net profit', v: p.netProfitC, strong: true },
    ];
    return {
      stats: [['Revenue', formatMoney(p.revenueC)], ['Gross profit', formatMoney(p.grossProfitC)], ['Expenses', formatMoney(p.expensesC)], ['Net profit', formatMoney(p.netProfitC)]],
      note: 'Profit is counted on the sale date, also for installment sales (D-010). Restock expenses are part of each batch\'s cost, so they are in the cost of goods sold. Cash collected is a separate report.',
      sections: [{
        title: 'Profit & loss', rows: lines, rowClassName: (r) => (r.strong ? 'is-strong' : undefined),
        columns: [
          { key: 'l', header: 'Line', render: (r) => (r.strong ? <strong>{r.label}</strong> : r.label), csv: (r) => r.label },
          { key: 'v', header: 'Amount', align: 'right', render: (r) => (r.info ? '' : r.strong ? <strong>{formatMoney(r.v)}</strong> : formatMoney(r.v)), csv: (r) => (r.info ? '' : csvMoney(r.v)) },
        ],
      }],
    };
  }
  if (tab === 'cash') {
    const c = cashCollected(d.payments, from, to);
    const rows = c.rows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
    return {
      stats: [['Cash collected', formatMoney(c.totalC)], ...METHOD_ORDER.map((m) => [METHOD_LABELS[m], formatMoney(c.byMethod[m] || 0)])],
      note: 'Payments by the day they were received. Voided payments are not counted.',
      sections: [{
        title: 'Payments', rows,
        columns: [
          { key: 'date', header: 'Date', render: (r) => formatDate(r.date), csv: (r) => r.date },
          { key: 'id', header: 'Payment', render: (r) => r.id, csv: (r) => r.id },
          { key: 'sale', header: 'Sale', render: (r) => <Link to={`/sales/${r.saleId}`}>{r.saleId}</Link>, csv: (r) => r.saleId },
          { key: 'cust', header: 'Customer', className: 'wrap', render: (r) => r.customerName, csv: (r) => r.customerName },
          { key: 'method', header: 'Method', render: (r) => METHOD_LABELS[r.method] + (r.reference ? ` · ${r.reference}` : ''), csv: (r) => METHOD_LABELS[r.method] },
          { key: 'kind', header: 'Type', render: (r) => (r.isDownPayment ? 'Down payment' : r.atSale ? 'At sale' : 'Payment'), csv: (r) => (r.isDownPayment ? 'Down payment' : r.atSale ? 'At sale' : 'Payment') },
          { key: 'amt', header: 'Amount', ...money('amountC') },
        ],
        footer: ['Total', '', '', '', '', '', formatMoney(c.totalC)],
      }],
    };
  }
  if (tab === 'aging') {
    const a = receivablesAging(d.rows, now);
    const rows = a.customers.map((c) => ({ ...c, id: c.customerId }));
    return {
      stats: [['Receivables', formatMoney(a.totalC)], ['Overdue', formatMoney(a.overdueC)], ['61+ days', formatMoney(a.totals.D61_PLUS)], ['Customers', rows.length]],
      note: `As of ${formatDate(now)}. Due date is each customer's earliest unpaid due date (the oldest overdue, or else the next one). Balances without a due date count as Current.`,
      sections: [{
        title: 'Receivables aging', rows,
        columns: [
          { key: 'c', header: 'Customer', className: 'wrap', render: (r) => <Link to={`/customers/${r.customerId}/statement`}>{r.customerName}</Link>, csv: (r) => r.customerName },
          { key: 'due', header: 'Due date', render: (r) => (r.dueDate ? formatDate(r.dueDate) : '—'), csv: (r) => r.dueDate || '' },
          ...AGING.map((b) => ({ key: b, header: AGING_LABELS[b], ...money(b) })),
          { key: 'total', header: 'Total', ...money('totalC') },
          { key: 'days', header: 'Oldest overdue', align: 'right', render: (r) => (r.daysOverdue ? `${r.daysOverdue} days` : '—'), csv: (r) => r.daysOverdue || 0 },
        ],
        footer: ['Total', '', ...AGING.map((b) => formatMoney(a.totals[b])), formatMoney(a.totalC), ''],
      }],
    };
  }
  if (tab === 'inventory') {
    const v = inventoryValuation(d.items);
    return {
      stats: [['Active items', v.rows.length], ['Value at cost', formatMoney(v.valueC)], ['Value at selling price', formatMoney(v.retailC)], ['Potential margin', formatMoney(v.retailC - v.valueC)]],
      note: `Current stock as of now, valued at each item's current cost (BR-015).`,
      sections: [{
        title: 'Inventory valuation', rows: v.rows,
        columns: [
          { key: 'n', header: 'Item', className: 'wrap', render: (r) => <Link to={`/items/${r.id}`}>{r.name}</Link>, csv: (r) => r.name },
          { key: 'sku', header: 'SKU', render: (r) => <span className="sku">{skuOf(d, r.id)}</span>, csv: (r) => skuOf(d, r.id) },
          { key: 'q', header: 'In stock', align: 'right', render: (r) => formatQty(r.qtyH, r.unit), csv: (r) => csvQty(r.qtyH) },
          { key: 'u', header: 'Unit', render: (r) => (r.unit === 'SACK' ? 'sack' : 'kg'), csv: (r) => (r.unit === 'SACK' ? 'sack' : 'kg') },
          { key: 'cost', header: 'Unit cost', ...money('costC') },
          { key: 'val', header: 'Value at cost', ...money('valueC') },
          { key: 'price', header: 'Price', ...money('priceC') },
          { key: 'ret', header: 'Value at price', ...money('retailC') },
        ],
        footer: ['Total', '', '', '', '', formatMoney(v.valueC), '', formatMoney(v.retailC)],
      }],
    };
  }
  if (tab === 'movements') {
    const m = movementReport(d.movements, from, to);
    return {
      stats: [['Movements', m.rows.length], ['Stock losses', formatMoney(m.lossC)], ['Loss entries', m.losses.reduce((s, l) => s + l.count, 0)], ['Types', m.byType.length]],
      note: 'Losses are stock removed by adjustments and stock-count differences, valued at the cost on the movement.',
      sections: [
        {
          title: 'Losses by item and reason', rows: m.losses.map((l) => ({ ...l, id: l.key })),
          columns: [
            { key: 'n', header: 'Item', className: 'wrap', render: (r) => <Link to={`/items/${r.itemId}`}>{r.itemName}</Link>, csv: (r) => r.itemName },
            { key: 'sku', header: 'SKU', render: (r) => <span className="sku">{skuOf(d, r.itemId)}</span>, csv: (r) => skuOf(d, r.itemId) },
            { key: 'r', header: 'Reason', render: (r) => r.reason, csv: (r) => r.reason },
            { key: 'q', header: 'Quantity lost', align: 'right', render: (r) => formatQty(r.qtyH, r.unit), csv: (r) => csvQty(r.qtyH) },
            { key: 'c', header: 'Entries', align: 'right', render: (r) => r.count, csv: (r) => r.count },
            { key: 'v', header: 'Value', ...money('valueC') },
          ],
          footer: ['Total', '', '', '', '', formatMoney(m.lossC)],
          empty: 'No losses in this period.',
        },
        {
          title: 'Movements by type', rows: m.byType.map((t) => ({ ...t, id: t.type })),
          columns: [
            { key: 't', header: 'Type', render: (r) => r.label, csv: (r) => r.label },
            { key: 'c', header: 'Count', align: 'right', render: (r) => r.count, csv: (r) => r.count },
            { key: 'in', header: 'Value in', ...money('valueInC') },
            { key: 'out', header: 'Value out', ...money('valueOutC') },
          ],
        },
      ],
    };
  }
  if (tab === 'restocks') {
    const r = restocksBySupplier(d.restocks, from, to);
    return {
      stats: [['Suppliers', r.rows.length], ['Deliveries', r.rows.reduce((s, x) => s + x.receipts, 0)], ['Value received', formatMoney(r.valueC)], ['Orders', r.rows.reduce((s, x) => s + x.orders, 0)]],
      note: 'Goods received in the period, by delivery date, at the received cost.',
      sections: [{
        title: 'Restocks by supplier', rows: r.rows.map((x) => ({ ...x, id: x.supplierId })),
        columns: [
          { key: 's', header: 'Supplier', className: 'wrap', render: (x) => <Link to={`/suppliers/${x.supplierId}`}>{x.supplierName}</Link>, csv: (x) => x.supplierName },
          { key: 'o', header: 'Orders', align: 'right', render: (x) => x.orders, csv: (x) => x.orders },
          { key: 'd', header: 'Deliveries', align: 'right', render: (x) => x.receipts, csv: (x) => x.receipts },
          { key: 'sk', header: 'Sacks', align: 'right', render: (x) => (x.sacksH ? formatQty(x.sacksH, 'SACK') : '—'), csv: (x) => csvQty(x.sacksH) },
          { key: 'kg', header: 'Kilos', align: 'right', render: (x) => (x.kgH ? formatQty(x.kgH, 'KG') : '—'), csv: (x) => csvQty(x.kgH) },
          { key: 'v', header: 'Value', ...money('valueC') },
        ],
        footer: ['Total', '', '', '', '', formatMoney(r.valueC)],
      }],
    };
  }
  return null;
}

/** Which collections a report needs; range-filtered with single-field queries (no composite index needed). */
function useReportData(adapter, tab, from, to) {
  const need = (t) => (t === tab || (Array.isArray(t) && t.includes(tab)));
  const range = (f) => ({ where: [[f, '>=', from], [f, '<=', to]] });
  // Hooks run in a fixed order; a report that does not need a collection passes a null query (no listener).
  const q = (cond, col, query, key) => useQuery(adapter, col, cond ? query : null, cond ? key : `${col}-off`);
  const sales = q(need(['sales', 'profit', 'pnl']), 'sales', range('saleDate'), `rep-sales-${from}-${to}`);
  const expenses = q(need('pnl'), 'expenses', range('date'), `rep-exp-${from}-${to}`);
  const payments = q(need('cash'), 'payments', range('date'), `rep-pay-${from}-${to}`);
  const rows = q(need('aging'), 'installments', { where: [['status', 'in', ['PENDING', 'PARTIAL']]] }, 'collections-open');
  const items = q(need(['inventory', 'profit', 'movements', 'sales']), 'items', { orderBy: [['nameLower', 'asc']] }, 'rep-items');
  const movements = q(need('movements'), 'inventoryMovements', range('businessDate'), `rep-mov-${from}-${to}`);
  const restocks = q(need('restocks'), 'restocks', { orderBy: [['orderDate', 'desc']], limit: 1000 }, 'rep-restocks');
  const customers = q(need(['sales', 'cash', 'aging']), 'customers', { orderBy: [['nameLower', 'asc']] }, 'rep-customers');
  const all = { sales, expenses, payments, rows, items, movements, restocks, customers };
  return {
    data: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.rows || []])),
    loading: Object.values(all).some((v) => !v.rows),
    error: Object.values(all).map((v) => v.error).find(Boolean),
  };
}

function ReportDoc({ business, title, period, report, search }) {
  const g = business.general;
  return (
    <article className="doc doc-wide">
      <header className="doc-header">
        <div><div className="doc-business">{g.businessName}</div>{g.address && <div>{g.address}</div>}</div>
        <div className="doc-title-block"><div className="doc-title">{title}</div><div>{period}</div>{search && <div className="doc-search">Search: {search}</div>}<div>Printed {formatDate(today())}</div></div>
      </header>
      <div className="doc-meta">{report.stats.map(([l, v]) => <div key={l}><span>{l}</span>{v}</div>)}</div>
      {report.sections.map(onScreen).map((s) => (
        <section key={s.title}>
          {report.sections.length > 1 && <h3 className="doc-subtitle">{s.title}</h3>}
          <table className="doc-table">
            <thead><tr>{s.columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'num' : undefined}>{c.header}</th>)}</tr></thead>
            <tbody>{s.rows.map((r, i) => <tr key={r.id || i}>{s.columns.map((c) => <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>{c.render(r)}</td>)}</tr>)}</tbody>
            {s.footer && <tfoot><tr className="doc-total">{s.footer.map((f, i) => <td key={i} className={s.columns[i].align === 'right' ? 'num' : undefined}>{f}</td>)}</tr></tfoot>}
          </table>
        </section>
      ))}
      {report.note && <p className="doc-note">{report.note}</p>}
    </article>
  );
}

export function ReportsPage({ adapter, tab: tabParam, query }) {
  useEnsureLandedCosts(adapter);
  const now = today();
  const perm = usePerm();
  const shownReports = REPORTS.filter((r) => perm.seeCosts || !r.costs);
  const tab = shownReports.some((r) => r.value === tabParam) ? tabParam : 'sales';
  const meta = REPORTS.find((r) => r.value === tab);
  const month = monthBounds(now);
  const from = isValidDate(query.from) ? query.from : month.from;
  const to = isValidDate(query.to) ? query.to : month.to;
  const ps = presets(now);
  const preset = (ps.find((p) => p.from === from && p.to === to) || { value: 'custom' }).value;
  const go = (t, f = from, tt = to) => navigate(`/reports/${t}?from=${f}&to=${tt}`, { replace: true });
  const { data, loading, error } = useReportData(adapter, tab, from, to);
  const business = useBusiness(adapter);
  const [printNode, print] = usePrint();
  const toast = useToast();
  const [searchText, setSearch] = React.useState('');
  React.useEffect(() => { setSearch(''); }, [tab]); // each report searches different things
  const search = meta.noSearch ? '' : searchText.trim();
  const customersById = React.useMemo(() => new Map((data.customers || []).map((c) => [c.id, c])), [data.customers]);
  const skuById = React.useMemo(() => new Map((data.items || []).map((i) => [i.id, i.sku || ''])), [data.items]);
  const built = loading ? null : addCareOfColumn(tab, buildReport(tab, data, from, to, now, search, { customersById, skuById, matchCustomer: matchesCustomer }), customersById);
  const report = perm.seeCosts ? built : hideCosts(tab, built);
  const period = meta.noRange ? `As of ${formatDate(now)}` : periodLabel(from, to);
  const badRange = !meta.noRange && from > to;

  function exportCsv() {
    const parts = report.sections.map((s) => (report.sections.length > 1 ? `${s.title}\r\n` : '') + toCsv(s.columns.map((c) => ({ header: c.header, value: c.csv })), s.rows));
    const name = `${meta.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}_${meta.noRange ? now : `${from}_to_${to}`}.csv`;
    downloadText(name, (search ? csvLine(`Search: ${search}`) + '\r\n' : '') + parts.join('\r\n'));
    toast({ message: `Exported ${name}` });
  }

  return (
    <div className="page stack">
      <PageHeader title="Reports" description={<>{perm.seeCosts ? 'Revenue and profit' : 'Revenue'} by sale date, cash by payment date; cancelled sales and voided payments are left out. Customer statements are on each <Link to="/customers">customer</Link>’s page.</>}
        actions={<div className="button-row">
          <Button icon="print" onClick={() => print(<ReportDoc business={business} title={meta.label} period={period} report={report} search={search} />)} disabled={!report || badRange}>Print / PDF</Button>
          <Button icon="download" onClick={exportCsv} disabled={!report || badRange}>Export CSV</Button>
        </div>} />
      {error && <Banner tone="danger">{errorMessage(error)}</Banner>}
      <Panel flush>
        <Tabs label="Reports" tabs={shownReports.map((r) => ({ value: r.value, label: r.label }))} value={tab} onChange={(t) => go(t)} />
        <div className="toolbar">
          {meta.noRange ? (
            // Phase 20 (user, 2026-11-30): label, search box and "As of" on one line for reports without a period.
            <div className="inline-search">
              {!meta.noSearch && <><label htmlFor="report-search" className="inline-search-label">Search</label>
                <input id="report-search" className="input inline-search-input" type="search" value={searchText} onChange={(e) => setSearch(e.target.value)} placeholder={SEARCH_HINTS[tab]} /></>}
              <span className="muted inline-search-asof">{period}</span>
            </div>
          ) : <>
            <SelectField label="Period" value={preset} onChange={(e) => { const p = ps.find((x) => x.value === e.target.value); if (p) go(tab, p.from, p.to); }}
              options={[...ps.map((p) => ({ value: p.value, label: p.label })), { value: 'custom', label: 'Custom' }]} />
            <TextField label="From" type="date" value={from} onChange={(e) => isValidDate(e.target.value) && go(tab, e.target.value, to)} />
            <TextField label="To" type="date" value={to} onChange={(e) => isValidDate(e.target.value) && go(tab, from, e.target.value)} />
          </>}
          {!meta.noSearch && !meta.noRange && <TextField label="Search" className="toolbar-search" type="search" value={searchText} onChange={(e) => setSearch(e.target.value)} placeholder={SEARCH_HINTS[tab]} />}
          <span className="toolbar-end">{!meta.noRange && period}</span>
        </div>
        {badRange && <div className="panel-body"><Banner tone="warning">“From” is after “To”.</Banner></div>}
      </Panel>
      {!report ? <LoadingRows label="Loading report" /> : <>
        <div className="stat-strip">{report.stats.map(([l, v]) => <div className="stat" key={l}><div className="stat-label">{l}</div><div className="stat-value">{v}</div></div>)}</div>
        {search && <p className="small report-note">Showing only matches for “{search}”; the figures above count these rows only.</p>}
        {report.note && <p className="muted small report-note">{report.note}</p>}
        {report.sections.map(onScreen).map((s) => (
          <Panel key={s.title} title={s.title} flush>
            <DataTable caption={s.title} columns={s.columns} rows={s.rows} rowClassName={s.rowClassName} footer={s.rows.length ? s.footer : null}
              empty={search
                ? <EmptyState icon="search" title="No matches">Nothing matches “{search}”. Change the search{meta.noRange ? '' : ' or period'}.</EmptyState>
                : <EmptyState icon="reports" title={s.empty || 'Nothing in this period'}>{meta.noRange ? null : 'Choose another period.'}</EmptyState>} />
          </Panel>
        ))}
      </>}
      {printNode}
    </div>
  );
}
