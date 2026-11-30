/* Phase 16 (D-070): receipt paper size in Settings → Sales. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSalesSettings, DEFAULT_SALES_SETTINGS, RECEIPT_SIZES, receiptSizeOf } from '../../src/domain/sales.js';

const form = (extra) => ({ ...DEFAULT_SALES_SETTINGS, firstDueGapDays: '7', ...extra });

test('default receipt size is A5', () => {
  assert.equal(DEFAULT_SALES_SETTINGS.receiptSize, 'A5');
  assert.equal(receiptSizeOf({}), 'A5');
  assert.equal(receiptSizeOf(null), 'A5');
  const { data, errors } = validateSalesSettings({ ...form(), receiptSize: undefined });
  assert.deepEqual(errors, {});
  assert.equal(data.receiptSize, 'A5');
});

test('A4 and Half A5 are accepted and kept', () => {
  for (const size of ['A4', 'HALF_A5', 'A5']) {
    const { data, errors } = validateSalesSettings(form({ receiptSize: size }));
    assert.deepEqual(errors, {});
    assert.equal(data.receiptSize, size);
  }
});

test('unknown size is rejected; old settings without a size fall back to A5', () => {
  assert.ok(validateSalesSettings(form({ receiptSize: 'LETTER' })).errors.receiptSize);
  assert.equal(receiptSizeOf({ receiptSize: 'LETTER' }), 'A5');
});

test('paper dimensions: Half A5 is A5 cut crosswise', () => {
  assert.deepEqual([RECEIPT_SIZES.A5.widthMm, RECEIPT_SIZES.A5.heightMm], [148, 210]);
  assert.deepEqual([RECEIPT_SIZES.A4.widthMm, RECEIPT_SIZES.A4.heightMm], [210, 297]);
  assert.deepEqual([RECEIPT_SIZES.HALF_A5.widthMm, RECEIPT_SIZES.HALF_A5.heightMm], [148, 105]);
  assert.equal(RECEIPT_SIZES.HALF_A5.heightMm * 2, RECEIPT_SIZES.A5.heightMm);
});
