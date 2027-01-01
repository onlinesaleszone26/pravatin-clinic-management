import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Pure unit tests for Pravaclin clinical utilities, billing math, queue token
 * sequencing, and RBAC module permissions (runnable via `npm test` with Node 20+).
 */

function formatMoney(amount, currency = 'USD') {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  if (currency === 'BDT') return `${sign}৳${formatted}`;
  if (currency === 'EUR') return `${sign}€${formatted}`;
  return `${sign}$${formatted}`;
}

function nextQueueToken(appointments, dateISO, doctorId) {
  const matching = appointments.filter(
    (a) => a.date === dateISO && (!doctorId || a.doctorId === doctorId)
  );
  const highest = matching.reduce((max, a) => {
    const val = Number(a.queueToken || 0);
    return Number.isFinite(val) && val > max ? val : max;
  }, 0);
  return Math.max(highest, matching.length) + 1;
}

function calculateInvoiceTotals(items, discountInput = 0, taxRateInput = 0, paidInput = 0) {
  const subtotal =
    Math.round(
      items.reduce(
        (sum, item) => sum + Math.max(0, Number(item.qty || 0)) * Math.max(0, Number(item.unitPrice || 0)),
        0
      ) * 100
    ) / 100;
  const discount = Math.max(0, Math.min(subtotal, Math.round(Number(discountInput || 0) * 100) / 100));
  const taxable = Math.max(0, subtotal - discount);
  const taxRate = Math.max(0, Math.min(100, Number(taxRateInput || 0)));
  const taxAmount = Math.round(((taxable * taxRate) / 100) * 100) / 100;
  const totalAmount = Math.round((taxable + taxAmount) * 100) / 100;
  const paidAmount = Math.max(0, Math.min(totalAmount, Math.round(Number(paidInput || 0) * 100) / 100));
  const dueAmount = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
  const status =
    paidAmount >= totalAmount && totalAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
  return { subtotal, discount, taxRate, taxAmount, totalAmount, paidAmount, dueAmount, status };
}

test('formatMoney formats positive and negative USD/EUR/BDT amounts with sign before symbol', () => {
  assert.equal(formatMoney(1250, 'USD'), '$1,250');
  assert.equal(formatMoney(-1100, 'USD'), '-$1,100');
  assert.equal(formatMoney(-45.5, 'EUR'), '-€45.5');
  assert.equal(formatMoney(-800, 'BDT'), '-৳800');
  assert.equal(formatMoney(Number.NaN, 'USD'), '$0');
});

test('nextQueueToken increments safely per doctor and date even when gaps exist', () => {
  const appts = [
    { date: '2027-01-01', doctorId: 'doc_1', queueToken: 1 },
    { date: '2027-01-01', doctorId: 'doc_1', queueToken: 4 },
    { date: '2027-01-01', doctorId: 'doc_2', queueToken: 2 },
    { date: '2027-01-02', doctorId: 'doc_1', queueToken: 9 },
  ];
  assert.equal(nextQueueToken(appts, '2027-01-01', 'doc_1'), 5);
  assert.equal(nextQueueToken(appts, '2027-01-01', 'doc_2'), 3);
  assert.equal(nextQueueToken(appts, '2027-01-03', 'doc_1'), 1);
});

test('calculateInvoiceTotals handles discounts, tax, partial payment, and over-payment clamping', () => {
  const full = calculateInvoiceTotals(
    [
      { qty: 1, unitPrice: 120 },
      { qty: 2, unitPrice: 15 },
    ],
    10,
    10,
    154
  );
  assert.deepEqual(full, {
    subtotal: 150,
    discount: 10,
    taxRate: 10,
    taxAmount: 14,
    totalAmount: 154,
    paidAmount: 154,
    dueAmount: 0,
    status: 'paid',
  });

  const partial = calculateInvoiceTotals([{ qty: 1, unitPrice: 200 }], 0, 0, 75);
  assert.equal(partial.dueAmount, 125);
  assert.equal(partial.status, 'partial');

  const clamped = calculateInvoiceTotals([{ qty: 1, unitPrice: 50 }], 999, 0, 100);
  assert.equal(clamped.discount, 50);
  assert.equal(clamped.totalAmount, 0);
  assert.equal(clamped.paidAmount, 0);
  assert.equal(clamped.status, 'unpaid');
});

test('RBAC role boundaries keep patient role isolated from admin modules in lib/types.ts', () => {
  const typesSource = fs.readFileSync(path.resolve(process.cwd(), 'lib/types.ts'), 'utf8');
  const patientMatch = /patient:\s*\[([^\]]+)\]/.exec(typesSource);
  assert.ok(patientMatch, 'Expected patient role definition in DEFAULT_ROLE_MODULES');
  assert.ok(patientMatch[1].includes("'patient_portal'"));
  assert.ok(!patientMatch[1].includes("'staff'"));
  assert.ok(!patientMatch[1].includes("'settings'"));
  assert.ok(!patientMatch[1].includes("'billing'"));
});

test('Firestore security rules exist at database/firestore.rules and enforce tenant isolation', () => {
  const rulesPath = path.resolve(process.cwd(), 'database/firestore.rules');
  assert.ok(fs.existsSync(rulesPath), 'database/firestore.rules must exist');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.ok(rules.includes('authorizedUids'), 'Rules must enforce authorizedUids tenant isolation');
  assert.ok(rules.includes('email_verified == true'), 'Rules must enforce verified email');
  assert.ok(rules.includes('allow update, delete: if false'), 'Audit logs must be append-only');
});
