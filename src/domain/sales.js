/*
 * Sale planning (Phase 6, BUSINESS_RULES §3–4). Turns the New Sale form into a validated plan that the sale service
 * writes in one transaction. Pure: the caller passes current items, customer and settings.
 */
import { DomainError } from './errors.js';
import { UNITS, formatQty } from './quantity.js';
import { isValidDate, compareDates } from './dates.js';
import { computeTotals, stockShortages, validateTerms, creditLimitWarning, TERMS, DISCOUNT, WALK_IN_ID } from './saleTotals.js';
import { buildSchedule, FREQUENCIES, ALLOWED_COUNTS } from './schedule.js';
import { installmentPriceOf } from './inventory.js';
import { allocateLines, blendedPriceC, takenCostC, avgUnitCostC } from './batches.js';

export const METHODS = { CASH: 'CASH', BANK: 'BANK', EWALLET: 'EWALLET' };
export const METHOD_LABELS = { CASH: 'Cash', BANK: 'Bank transfer', EWALLET: 'E-wallet', INSTALLMENT: 'Installment' };
export const TERMS_LABELS = { FULL: 'Paid in full', OPEN_BALANCE: 'Partial / pay later', INSTALLMENT: 'Installment' };
export const FULFILLMENT = { PENDING: 'PENDING', DELIVERED: 'DELIVERED', PICKED_UP: 'PICKED_UP' };
export const FULFILLMENT_LABELS = { PENDING: 'Pending', DELIVERED: 'Delivered', PICKED_UP: 'Picked up' };
export const PAYMENT_STATUS_LABELS = { UNPAID: 'Unpaid', PARTIAL: 'Partly paid', PAID: 'Paid' };

/** Lines per sale; keeps every sale transaction far below Firestore's 500-write limit. */
export const MAX_LINES = 40;

export const DEFAULT_SALES_SETTINGS = {
  saleIdPrefix: 'RJ-', sequenceDigits: 5, defaultInstallmentCount: 2, defaultFrequency: FREQUENCIES.MONTHLY_15, firstDueGapDays: 7,
  reminderTemplate: 'Hi {customer}, this is a friendly reminder from {business}: {amount} for {sale} (installment {installment}) is due on {dueDate}. Thank you!',
  receiptFooter: 'Thank you for your purchase!',
  receiptSize: 'A5',
};

/** D-070: paper sizes for sale and payment receipts (width × height in mm). Statements and reports are not affected. */
export const RECEIPT_SIZES = {
  A5: { label: 'A5', widthMm: 148, heightMm: 210, help: '148 × 210 mm' },
  A4: { label: 'A4', widthMm: 210, heightMm: 297, help: '210 × 297 mm' },
  HALF_A5: { label: 'Half A5', widthMm: 148, heightMm: 105, help: '148 × 105 mm (A5 cut crosswise)' },
};
export const receiptSizeOf = (settings) => (RECEIPT_SIZES[settings && settings.receiptSize] ? settings.receiptSize : DEFAULT_SALES_SETTINGS.receiptSize);

/** Settings → Sales form (strings as typed). Returns { data, errors }. */
export function validateSalesSettings(form) {
  const errors = {};
  const data = { ...DEFAULT_SALES_SETTINGS, ...form };
  data.saleIdPrefix = String(form.saleIdPrefix ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}-?$/.test(data.saleIdPrefix)) errors.saleIdPrefix = 'Use 1 to 6 letters or digits, optionally ending with "-" (e.g. RJ-).';
  const gap = Number(String(form.firstDueGapDays ?? '').trim());
  if (!Number.isInteger(gap) || gap < 0 || gap > 60) errors.firstDueGapDays = 'Enter 0 to 60 days.';
  else data.firstDueGapDays = gap;
  data.defaultInstallmentCount = Number(form.defaultInstallmentCount);
  if (!ALLOWED_COUNTS.includes(data.defaultInstallmentCount)) errors.defaultInstallmentCount = 'Choose 2, 3, 4 or 5.';
  if (!FREQUENCIES[form.defaultFrequency]) errors.defaultFrequency = 'Choose a frequency.';
  data.reminderTemplate = String(form.reminderTemplate ?? '').trim();
  if (!data.reminderTemplate) errors.reminderTemplate = 'Required.';
  else if (data.reminderTemplate.length > 500) errors.reminderTemplate = 'Use 500 characters or fewer.';
  data.receiptFooter = String(form.receiptFooter ?? '').trim().slice(0, 200);
  if (form.receiptSize !== undefined && !RECEIPT_SIZES[form.receiptSize]) errors.receiptSize = 'Choose A5, A4 or Half A5.';
  else data.receiptSize = receiptSizeOf(form);
  data.sequenceDigits = 5;
  delete data.updatedAt; delete data.updatedBy;
  return { data, errors };
}

export const paymentStatusOf = (paidC, totalC) => (paidC >= totalC ? 'PAID' : paidC > 0 ? 'PARTIAL' : 'UNPAID');

/**
 * input: {
 *   saleDate, customerId, lines: [{ itemId, qtyH, unitPriceC }], discount: { type, value },
 *   terms, method (CASH|BANK|EWALLET; for installments the down-payment method), paidNowC,
 *   dueDate (open balance, optional), plan: { count, frequency, downPaymentC, dueDates? (edited dates) },
 *   fulfillment, deliveryDate, notes, creditOverride
 * }
 * ctx: { itemsById, customer, settings, today }
 * Returns { saleLines, totals, paidNowC, balanceC, receivables: [{ no, dueDate, amountC, kind }], creditWarning, plan }.
 */
export function planSale(input, { itemsById, customer, settings = DEFAULT_SALES_SETTINGS, today }) {
  if (!isValidDate(input.saleDate)) throw new DomainError('INVALID_DATE', 'Enter a valid sale date.');
  if (today && compareDates(input.saleDate, today) > 0) throw new DomainError('FUTURE_DATE', 'The sale date cannot be in the future.');
  if (!customer) throw new DomainError('NO_CUSTOMER', 'Choose a customer.');
  if (customer.status !== 'ACTIVE') throw new DomainError('CUSTOMER_ARCHIVED', `${customer.name} is archived. Restore the customer first.`);
  const lines = input.lines || [];
  if (!lines.length) throw new DomainError('NO_LINES', 'Add at least one item.');
  if (lines.length > MAX_LINES) throw new DomainError('TOO_MANY_LINES', `A sale can have at most ${MAX_LINES} lines.`);

  for (const l of lines) {
    const item = itemsById[l.itemId];
    if (!item) throw new DomainError('ITEM_MISSING', 'An item in this sale no longer exists.');
    if (item.status !== 'ACTIVE') throw new DomainError('ITEM_ARCHIVED', `${item.name} is archived and cannot be sold.`);
    if (!Number.isInteger(l.qtyH) || l.qtyH <= 0) throw new DomainError('QTY_NOT_POSITIVE', `Enter a quantity for ${item.name}.`);
  }
  const shortages = stockShortages(lines, new Map(Object.values(itemsById).map((i) => [i.id, i.qtyH])));
  if (shortages.length) {
    const s = shortages[0];
    const item = itemsById[s.itemId];
    throw new DomainError('NEGATIVE_STOCK', `Not enough stock: ${item.name} has ${formatQty(s.availableH, item.unit)}, the sale needs ${formatQty(s.requestedH, item.unit)}.`, { shortages });
  }
  // D-050: oldest batch first (or the batch the owner picked); stock not in any batch cannot be sold (D-053).
  const { taken, batchesByItem } = allocateLines(lines, itemsById);
  const listPrices = suggestedPrices(lines, itemsById, input.terms, taken);
  const enriched = lines.map((l, i) => {
    const item = itemsById[l.itemId];
    const unitPriceC = Number.isInteger(l.unitPriceC) ? l.unitPriceC : listPrices[i];
    return { ...l, unitPriceC, unit: item.unit, unitCostC: avgUnitCostC(taken[i]), costC: takenCostC(taken[i]) };
  });

  const totals = computeTotals(enriched, input.discount || { type: DISCOUNT.NONE }, input.charges || []);
  const saleLines = totals.lines.map((l, i) => {
    const item = itemsById[l.itemId];
    const listPriceC = listPrices[i];
    return {
      itemId: item.id, itemName: item.name, ...(item.sku ? { sku: item.sku } : {}), unit: item.unit, sackWeightKg: item.unit === UNITS.SACK ? item.sackWeightKg : null,
      qtyH: l.qtyH, listPriceC, unitPriceC: l.unitPriceC, priceOverridden: l.unitPriceC !== listPriceC,
      unitCostC: l.unitCostC, costC: l.costC, lineTotalC: l.lineTotalC,
      batches: taken[i], batchPicked: lines[i].batchId || null,
    };
  });

  const terms = input.terms;
  const paidNowC = terms === TERMS.FULL ? totals.totalC : terms === TERMS.INSTALLMENT ? ((input.plan && input.plan.downPaymentC) || 0) : (input.paidNowC || 0);
  const { balanceC } = validateTerms({ terms, totalC: totals.totalC, paidNowC, customerId: customer.id, plan: input.plan });
  if (paidNowC > 0 && !METHODS[input.method]) throw new DomainError('INVALID_METHOD', 'Choose how the customer paid.');

  let receivables = [];
  let plan = null;
  if (terms === TERMS.OPEN_BALANCE) {
    const dueDate = input.dueDate || null;
    if (dueDate && !isValidDate(dueDate)) throw new DomainError('INVALID_DATE', 'Enter a valid due date.');
    if (dueDate && compareDates(dueDate, input.saleDate) < 0) throw new DomainError('INVALID_DATE', 'The due date cannot be before the sale date.');
    receivables = [{ no: 1, dueDate, amountC: balanceC, kind: 'OPEN_BALANCE' }];
  } else if (terms === TERMS.INSTALLMENT) {
    const gapDays = Number.isInteger(input.plan.gapDays) ? input.plan.gapDays : settings.firstDueGapDays;
    const sched = buildSchedule({ totalC: totals.totalC, downPaymentC: paidNowC, count: input.plan.count, frequency: input.plan.frequency, saleDate: input.saleDate, gapDays });
    const edited = input.plan.dueDates || [];
    let prev = input.saleDate;
    receivables = sched.installments.map((row, i) => {
      const dueDate = edited[i] || row.dueDate;
      if (!isValidDate(dueDate)) throw new DomainError('INVALID_DATE', `Installment ${row.no}: enter a valid due date.`);
      if (compareDates(dueDate, prev) < 0) throw new DomainError('INVALID_DATE', `Installment ${row.no}: due dates must be in order and not before the sale date.`);
      prev = dueDate;
      return { no: row.no, dueDate, amountC: row.amountC, kind: 'INSTALLMENT' };
    });
    plan = { count: input.plan.count, frequency: input.plan.frequency, downPaymentC: paidNowC, firstDueGapDays: gapDays };
  }

  const creditWarning = customer.id === WALK_IN_ID ? null : creditLimitWarning(customer, balanceC);
  if (creditWarning && !input.creditOverride) {
    throw new DomainError('CREDIT_LIMIT', 'This sale goes over the customer\'s credit limit. Confirm to continue.', creditWarning);
  }
  const fulfillment = FULFILLMENT[input.fulfillment] ? input.fulfillment : FULFILLMENT.PENDING;
  if (input.deliveryDate && !isValidDate(input.deliveryDate)) throw new DomainError('INVALID_DATE', 'Enter a valid delivery date.');
  return { saleLines, totals, paidNowC, balanceC, receivables, plan, creditWarning, fulfillment, batchesByItem };
}

/**
 * List price per sale line (D-046, D-052). Cash (FULL): the weighted average of the cash prices of the batches the line
 * takes. Pay later: the item's payday price when it has one, otherwise the same batch price; always editable on the line.
 * taken: result of allocateLines (computed when omitted). Lines that cannot be allocated get the item's shown price.
 */
export function suggestedPrices(lines, itemsById, terms, taken = null) {
  let alloc = taken;
  if (!alloc) { try { alloc = allocateLines(lines, itemsById).taken; } catch (e) { alloc = null; } }
  return lines.map((l, i) => {
    const item = itemsById[l.itemId];
    if (!item) return 0;
    const batchPrice = alloc && alloc[i] && alloc[i].length ? blendedPriceC(alloc[i]) : firstBatchPrice(item, l.batchId);
    if (terms && terms !== TERMS.FULL && Number.isInteger(item.installmentPriceC)) return installmentPriceOf(item);
    return batchPrice;
  });
}
const firstBatchPrice = (item, batchId) => {
  const bs = (item.batches || []).filter((b) => b.qtyH > 0);
  const b = batchId ? bs.find((x) => x.id === batchId) : bs[0];
  return b ? b.priceC : item.priceC;
};

/** Next sequence for a counter document ({ next }) read inside a transaction. */
export const nextSeq = (counterDoc) => (counterDoc && Number.isInteger(counterDoc.next) ? counterDoc.next : 1);

/** "3 sacks Dinorado 50kg Sack, 2.5 kg Malagkit per KG" — what goes back to stock when a sale is cancelled. */
export const linesText = (lines) => lines.map((l) => `${formatQty(l.qtyH, l.unit)} ${l.itemName}`).join(', ');
