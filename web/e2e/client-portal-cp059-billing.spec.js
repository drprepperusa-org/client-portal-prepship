/**
 * CP-059 — canonical billing event rows in the real portal UI.
 *
 * Deterministic: the `/api/client-portal/invoice-details` response is stubbed with exactly the
 * rows PrepShip would issue, so every assertion is about what the BROWSER does with canonical
 * truth. Nothing here depends on production data, and no return or postage is ever purchased.
 *
 * Deliberately self-contained rather than importing helpers from client-portal-ui.spec.js —
 * PR #30 edits that file, and a shared helper would make these two changes collide over a
 * surface that has nothing to do with either.
 */
import { expect, test } from '@playwright/test';
import { renderPortalInvoiceHtml } from '../../src/lib/client-portal/invoice-html';
import { BILLING_COLUMN_SECTIONS } from '../../src/lib/client-portal/contracts/billing-columns';
import { readFileSync } from 'node:fs';
import { toCanonicalBillingEventRow } from '../../src/lib/client-portal/prepship-billing-details-proxy';
import { toPortalDetailRow } from '../../src/lib/client-portal/read-models/canonical-invoice-events';

const baseUrl = 'http://127.0.0.1:5177';
const storageKey = 'sb-portal-e2e-auth-token';

const encodeJwtPart = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const adminToken = () => [
  encodeJwtPart({ alg: 'HS256', typ: 'JWT' }),
  encodeJwtPart({
    aud: 'authenticated',
    exp: 4_102_444_800,
    sub: 'e2e-admin',
    email: 'admin@portal-e2e.test',
    role: 'authenticated',
    app_metadata: { role: 'admin', permissions: ['scope:global'] },
  }),
  'e2e-signature',
].join('.');

const adminSession = () => ({
  access_token: adminToken(),
  refresh_token: 'e2e-refresh-token',
  expires_in: 2_147_483_647,
  expires_at: 4_102_444_800,
  token_type: 'bearer',
  user: {
    id: 'e2e-admin',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'admin@portal-e2e.test',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    last_sign_in_at: '2026-07-10T00:00:00.000Z',
    app_metadata: { provider: 'email', providers: ['email'], role: 'admin', permissions: ['scope:global'] },
    user_metadata: {},
  },
});

/** One canonical event row, shaped exactly as PrepShip issues it. */
const hex32 = (seed) => String(seed)
  .split('')
  .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
  .join('')
  .padEnd(32, '0')
  .slice(0, 32);

const canonical = (over = {}) => ({
  clientId: 1,
  clientName: 'Acme',
  // CP-059: the producer-issued identity. Without it every row's React key was undefined and
  // the grid rendered several distinct billing events under one key — which this spec then
  // correctly failed on, since it treats a React key warning as a page error.
  canonicalEventId: hex32(over.displayReference ?? over.orderId ?? 4242),
  orderId: 4242,
  orderNumber: '4242',
  returnId: null,
  rowType: 'Outbound',
  displayReference: '4242',
  destination: 'Domestic',
  hasReturnPostageLine: false,
  hasReturnProcessingLine: false,
  pickpackTotal: 2.5,
  additionalTotal: 0,
  packageTotal: 0,
  shippingTotal: 6.1,
  storageTotal: 0,
  returnPostageTotal: null,
  returnProcessingTotal: null,
  returnTotal: null,
  // CP-059 AC-6. Present on the producer contract and inside rowTotal all along; the grid
  // simply had no column for them, so a row could show components that did not add up to the
  // charge printed beside them.
  adjustmentTotal: null,
  replacePostageTotal: null,
  replacePickPackTotal: null,
  rowTotal: 8.6,
  shipDate: '2026-08-01',
  actualActivityDate: '2026-08-01',
  billingEffectiveDate: '2026-08-01',
  skus: 'SKU-A',
  itemNames: 'Widget A',
  boxSize: 'Small',
  qty: 1,
  ...over,
});

/**
 * The fixture set the acceptance matrix asks for, in one response:
 * an outbound, its first return carrying 7.73 + 3.00, a second return with NO postage line,
 * and an international order whose return stays International.
 */
const EVENT_ROWS = [
  canonical({ rowType: 'Outbound', displayReference: '4242', destination: 'Domestic' }),
  canonical({
    rowType: 'Return', returnId: 9001, displayReference: '4242-RETURN', destination: 'Domestic',
    hasReturnPostageLine: true, returnPostageTotal: 7.73,
    hasReturnProcessingLine: true, returnProcessingTotal: 3.0,
    returnTotal: 10.73, rowTotal: 10.73,
  }),
  canonical({
    rowType: 'Return', returnId: 9002, displayReference: '4242-RETURN-2', destination: 'Domestic',
    // Absent, NOT zero. Must render blank rather than $0.00.
    hasReturnPostageLine: false, returnPostageTotal: null,
    hasReturnProcessingLine: true, returnProcessingTotal: 3.0,
    returnTotal: 3.0, rowTotal: 3.0,
  }),
  canonical({
    orderId: 5150, orderNumber: '5150', rowType: 'Outbound',
    displayReference: '5150', destination: 'International', rowTotal: 12.4,
  }),
  canonical({
    orderId: 5150, orderNumber: '5150', rowType: 'Return', returnId: 9003,
    displayReference: '5150-RETURN',
    // AC-3: the parcel is travelling to a US warehouse; the row stays International.
    destination: 'International',
    hasReturnPostageLine: true, returnPostageTotal: 4.25, returnTotal: 4.25, rowTotal: 4.25,
  }),
  canonical({
    orderId: 6001, orderNumber: '6001', rowType: 'Outbound',
    displayReference: '6001', destination: 'Needs Review', rowTotal: 5.0,
  }),
  // AC-6 reconciliation row: ordinary money, a NEGATIVE adjustment, and both replacement
  // components on one outbound. 2.50 + 1.10 + 0.90 + 6.10 - 1.25 + 4.00 + 2.50 = 15.85.
  // Before the four columns existed this row displayed 10.60 of components beside a 15.85
  // charge, with 5.25 of real money — the credit and both replacement fees — nowhere on the
  // page. Carries no return money, so its cells sum without Return Total double-counting its
  // own parts.
  canonical({
    orderId: 7788, orderNumber: '7788', rowType: 'Outbound',
    displayReference: '7788', destination: 'Domestic',
    pickpackTotal: 2.5, additionalTotal: 1.1, packageTotal: 0.9, shippingTotal: 6.1,
    adjustmentTotal: -1.25,
    replacePostageTotal: 4.0, replacePickPackTotal: 2.5,
    rowTotal: 15.85,
  }),
  // The producer's LEGACY BARE RETURN shape (committed fixture, shape 5): returnTotal is
  // funded while NEITHER named part is present and neither presence flag is set. Any surface
  // deriving return money as postage + processing prints $0.00 here for a real $5.50 charge.
  canonical({
    orderId: 8899, orderNumber: '8899', rowType: 'Return', returnId: 9004,
    displayReference: '8899-RETURN', destination: 'Domestic',
    pickpackTotal: 0, shippingTotal: 0,
    hasReturnPostageLine: false, returnPostageTotal: null,
    hasReturnProcessingLine: false, returnProcessingTotal: null,
    returnTotal: 5.5, rowTotal: 5.5,
  }),
];

async function setupBilling(page, eventRows = EVENT_ROWS) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.addInitScript(
    ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
    { key: storageKey, value: adminSession() },
  );

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/client-portal/')) {
      let body = { data: [], billingVisible: true };
      if (url.pathname.endsWith('/billing/columns')) {
        body = { summary: BILLING_COLUMN_SECTIONS.summary.map(([key]) => key), lineItems: BILLING_COLUMN_SECTIONS.lineItems.map(([key]) => key), revision: null, canManage: true };
      } else if (url.pathname.includes('invoice-details')) {
        body = { data: eventRows, billingVisible: true };
      } else if (url.pathname.includes('invoice-summary')) {
        // The Billing page renders PERIODS first and the event rows are a drill-in, so a
        // period has to exist before any detail row can be reached. Its money is the
        // canonical sum of the fixture rows, which is what a real backend would return.
        body = {
          data: [{
            clientId: 1, clientName: 'Acme', orders: 6,
            pickpackTotal: 15, additionalTotal: 0, packageTotal: 0,
            shippingTotal: 6.1, storageTotal: 0,
            returnPostageTotal: 11.98, returnProcessingTotal: 6, rowTotal: 43.73,
            ...(url.searchParams.get('groupBy') === 'period'
              ? { periodStart: '2026-08-01', periodEnd: '2026-08-31' }
              : {}),
          }],
          totals: {
            orders: 6, pickpackTotal: 15, additionalTotal: 0, packageTotal: 0,
            storageTotal: 0, shippingTotal: 6.1,
            returnPostageTotal: 11.98, returnProcessingTotal: 6, rowTotal: 43.73,
          },
          billingVisible: true,
        };
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    if (url.origin === baseUrl) { await route.continue(); return; }
    await route.abort('blockedbyclient');
  });
  return errors;
}

/**
 * Open the period drill-in so the canonical event rows are on screen.
 *
 * Asserting on the Billing landing page would pass or fail on the SUMMARY, which is a
 * different contract. CP-059 is about the detail rows, so the test has to get to them.
 */
async function openDetailRows(page) {
  await page.goto(`${baseUrl}/billing`);
  await page.waitForLoadState('networkidle');
  const drillIn = page.locator('button, a, tr').filter({ hasText: /Acme/ }).first();
  if (await drillIn.count()) {
    await drillIn.click().catch(() => {});
    await page.waitForLoadState('networkidle');
  }
}

test('Invoice button opens a printable invoice containing a reviewed replacement', async ({ page }) => {
  const raw = JSON.parse(readFileSync('fixtures/cp-059-reviewed-reshipment.json', 'utf8')).row;
  const validated = toCanonicalBillingEventRow(raw);
  expect(validated).not.toBeNull();
  const detail = toPortalDetailRow(validated);
  await setupBilling(page, [detail]);
  await page.route('**/api/client-portal/invoice?**', async route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('clientId')).toBe('1');
    expect(query.get('dateFrom')).toBe('2026-08-01');
    expect(query.get('dateTo')).toBe('2026-08-31');
    await route.fulfill({ contentType: 'text/html', body: renderPortalInvoiceHtml({
      clientName: 'Regression client', dateFrom: '2026-08-01', dateTo: '2026-08-31',
      details: [detail], invoiceTotals: {
        orderCount: 1300, qty: 1, pickPackTotal: 3660.25, additionalTotal: 789.5,
        packageTotal: 735.94, shippingTotal: 10407.96, customsDutiesTotal: 414.36,
        storageTotal: 184.11, adjustmentTotal: 0, returnPostageTotal: 149.65,
        returnProcessingTotal: 35, returnTotal: 184.65,
        replacePostageTotal: 0, replacePickPackTotal: 0, grandTotal: 16376.77,
      },
    }) });
  });
  await page.goto(`${baseUrl}/billing`);
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Invoice', exact: true }).click();
  const invoice = await popupPromise;
  const row = invoice.locator('tbody tr').filter({ hasText: raw.displayReference });
  await expect(row).toContainText('Replacement');
  await expect(row).toContainText('$8.31');
  await expect(invoice.locator('.total')).toContainText('$16376.77');
  await expect(page.getByText('Invoice failed', { exact: true })).toHaveCount(0);
});

test('billing sorting keeps existing rows and count visible until the server responds', async ({ page }) => {
  const rows = [canonical({ displayReference: 'SORT-A' }), canonical({ displayReference: 'SORT-B' })];
  await setupBilling(page, rows);
  await openDetailRows(page);
  const pending = [];
  await page.route('**/api/client-portal/invoice-details?**', route => { pending.push(route); });
  const firstRow = page.getByRole('row').filter({ has: page.getByText('SORT-A', { exact: true }) });
  await firstRow.evaluate(node => { node.dataset.sortRetentionProbe = 'same-node'; });
  await page.getByRole('columnheader', { name: 'Reference' }).click();
  await expect.poll(() => pending.length).toBe(1);
  expect(new URL(pending[0].request().url()).searchParams.get('sortBy')).toBe('displayReference');
  await expect(page.getByRole('status')).toHaveText('Updating…');
  await expect(firstRow).toBeVisible();
  await expect(firstRow).toHaveAttribute('data-sort-retention-probe', 'same-node');
  await expect(page.getByText('2 lines', { exact: true })).toBeVisible();
  await expect(page.getByText('0 lines', { exact: true })).toHaveCount(0);
  await pending[0].fulfill({ json: { data: [...rows].reverse(), billingVisible: true } });
  await expect(page.getByRole('status')).toHaveCount(0);
  const references = page.getByRole('cell').filter({ hasText: /^SORT-[AB]$/ });
  await expect(references).toHaveText(['SORT-B', 'SORT-A']);
  await expect(firstRow).toContainText('$8.60');
});

test('Qty displays canonical item totals and sorts through PrepShip displayQty', async ({ page }) => {
  const rows = [
    canonical({ displayReference: '3837', skus: 'Booster-gel-001 x2\nHU-10', qty: '3' }),
    canonical({ displayReference: '3839', skus: 'Booster-gel-001 x4', qty: '4' }),
  ];
  await setupBilling(page, rows);
  await openDetailRows(page);
  const headings = await page.getByRole('columnheader').allTextContents();
  const qtyIndex = headings.findIndex(text => text.trim() === 'Qty');
  expect(qtyIndex).toBeGreaterThan(-1);
  for (const [reference, qty] of [['3837', '3'], ['3839', '4']]) {
    const row = page.getByRole('row').filter({ has: page.getByText(reference, { exact: true }) });
    await expect(row.getByRole('cell').nth(qtyIndex)).toHaveText(qty);
  }
  const request = page.waitForRequest(req => {
    const url = new URL(req.url());
    return url.pathname.endsWith('/invoice-details') && url.searchParams.get('sortBy') === 'displayQty';
  });
  await page.getByRole('columnheader').nth(qtyIndex).click();
  await request;
});

test('Customs/Duties matches backend amounts in periods and line items and delegates sorting', async ({ page }) => {
  const errors = await setupBilling(page, [
    canonical({ orderId: 3410, orderNumber: '3410', displayReference: '3410', destination: 'International',
      customsDutiesTotal: 3.49, hasCustomsDutiesLine: true, rowTotal: 28.81 }),
    canonical({ orderId: 3411, orderNumber: '3411', displayReference: '3411', destination: 'International',
      customsDutiesTotal: 0, hasCustomsDutiesLine: true, rowTotal: 25.32 }),
    canonical({ orderId: 3412, orderNumber: '3412', displayReference: '3412', destination: 'International',
      customsDutiesTotal: 0, hasCustomsDutiesLine: false, rowTotal: 25.32 }),
    canonical({ orderId: 3413, orderNumber: '3413', displayReference: '3413', destination: 'International',
      customsDutiesTotal: 0, hasCustomsDutiesLine: true, rowTotal: 0 }),
  ]);
  // Full-period totals deliberately differ from this page's rows. The UI must render the
  // API's own totals and must never add duties again to rowTotal.
  await page.route('**/api/client-portal/invoice-summary?**', route => route.fulfill({ json: {
    data: [{ clientId: 1, clientName: 'Acme', periodStart: '2026-08-01', periodEnd: '2026-08-31',
      orders: 25, customsDutiesTotal: 99, rowTotal: 124.32 }],
    totals: { orders: 25, customsDutiesTotal: 99, rowTotal: 124.32 }, billingVisible: true,
  } }));
  await page.goto(`${baseUrl}/billing`);
  const dutyHeader = page.getByRole('columnheader', { name: 'Customs/Duties' });
  await expect(dutyHeader).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Acme' })).toContainText('$99.00');
  await expect(page.locator('tfoot')).toContainText('$99.00');
  await expect(page.locator('tfoot')).toContainText('$124.32');
  await page.getByRole('row').filter({ hasText: 'Acme' }).click();
  await expect(dutyHeader).toBeVisible();
  const headers = await page.getByRole('columnheader').allTextContents();
  const dutyIndex = headers.findIndex(text => text.includes('Customs/Duties'));
  const shippingIndex = headers.findIndex(text => text.trim() === 'Shipping');
  expect(dutyIndex).toBe(shippingIndex + 1);
  for (const [reference, amount, total] of [
    ['3410', '$3.49', '$28.81'], ['3411', '$0.00', '$25.32'],
    ['3412', '—', '$25.32'], ['3413', '$0.00', '$0.00'],
  ]) {
    const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: `View shipment information for order ${reference}`, exact: true }) });
    await expect(row.getByRole('cell').nth(dutyIndex)).toHaveText(amount);
    await expect(row.getByRole('cell').last()).toHaveText(total);
  }
  const request = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname.endsWith('/invoice-details') && url.searchParams.get('sortBy') === 'customsDutiesTotal';
  });
  await dutyHeader.getByRole('button', { name: 'Customs/Duties', exact: true }).click();
  const url = new URL((await request).url());
  expect(url.searchParams.get('page')).toBe('1');
  expect(url.searchParams.get('clientId')).toBe('1');
  expect(errors).toEqual([]);
});

test('Customs/Duties printable invoice keeps headers, amounts and footer aligned', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const details = [
    canonical({ destination: 'International', pickpackTotal: 2.5, additionalTotal: 1,
      packageTotal: 0.99, shippingTotal: 20.83, customsDutiesTotal: 3.49, hasCustomsDutiesLine: true, rowTotal: 28.81 }),
    canonical({ displayReference: 'ZERO', destination: 'International', customsDutiesTotal: 0, hasCustomsDutiesLine: true }),
    canonical({ displayReference: 'UNENTERED', destination: 'International', customsDutiesTotal: 0, hasCustomsDutiesLine: false }),
  ];
  await page.setContent(renderPortalInvoiceHtml({ clientName: 'Acme', dateFrom: '2026-10-01', dateTo: '2026-10-15', details,
    invoiceTotals: { orderCount: 3, qty: 3, pickPackTotal: 7.5, additionalTotal: 1, packageTotal: 0.99,
      shippingTotal: 33.03, customsDutiesTotal: 3.49, storageTotal: 0, adjustmentTotal: 0, returnTotal: 0,
      returnProcessingTotal: 0, returnPostageTotal: 0, replacePostageTotal: 0, replacePickPackTotal: 0, grandTotal: 46.01 } }));
  await page.emulateMedia({ media: 'print' });
  const headers = await page.locator('thead th').allTextContents();
  expect(headers).toHaveLength(20);
  const index = headers.indexOf('Customs/Duties');
  for (const [row, amount] of [[0, '$3.49'], [1, '$0.00'], [2, '—']]) {
    await expect(page.locator('tbody tr').nth(row).locator('td').nth(index)).toHaveText(amount);
  }
  await expect(page.locator('tfoot td').nth(index - 4)).toHaveText('$3.49');
  await expect(page.locator('tfoot td').last()).toHaveText('$46.01');
  await expect(page.locator('.total')).toContainText('$46.01');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('customs-duties-print.png'), fullPage: true });
});

test('rapid billing sorts ignore an older response', async ({ page }) => {
  const rows = [canonical({ displayReference: 'RAPID-A' }), canonical({ displayReference: 'RAPID-B' })];
  await setupBilling(page, rows);
  await openDetailRows(page);
  const pending = [];
  await page.route('**/api/client-portal/invoice-details?**', route => { pending.push(route); });
  // Reference descending is already cached from the initial load; exercise two new requests.
  const header = page.getByRole('button', { name: 'Shipping', exact: true });
  await header.click();
  await expect.poll(() => pending.length).toBe(1);
  await header.click();
  await expect.poll(() => pending.length).toBe(2);
  await expect(page.getByRole('table').getByText('RAPID-A', { exact: true })).toBeVisible();
  await pending[1].fulfill({ json: { data: [...rows].reverse(), billingVisible: true } });
  await expect(page.getByRole('status')).toHaveCount(0);
  await pending[0].fulfill({ json: { data: [canonical({ displayReference: 'OBSOLETE' })], billingVisible: true } }).catch(() => {});
  await expect(page.getByRole('cell').filter({ hasText: /^RAPID-[AB]$/ })).toHaveText(['RAPID-B', 'RAPID-A']);
  await expect(page.getByText('OBSOLETE', { exact: true })).toHaveCount(0);
});

test('billing rows are not retained when switching to another client period', async ({ page }) => {
  await setupBilling(page, [canonical({ displayReference: 'PRIVATE-ACME' })]);
  await page.route('**/api/client-portal/invoice-summary?**', route => route.fulfill({ json: {
    data: [1, 2].map(clientId => ({ clientId, clientName: clientId === 1 ? 'Acme' : 'Beta',
      periodStart: '2026-08-01', periodEnd: '2026-08-31', orders: 1, rowTotal: 8.6 })),
    billingVisible: true,
  } }));
  await openDetailRows(page);
  await expect(page.getByRole('table').getByText('PRIVATE-ACME', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All periods' }).click();
  let pending;
  await page.route('**/api/client-portal/invoice-details?**', route => { pending = route; });
  await page.getByRole('row').filter({ hasText: 'Beta' }).click();
  await expect.poll(() => Boolean(pending)).toBe(true);
  await expect(page.getByText('PRIVATE-ACME', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await pending.fulfill({ json: { data: [canonical({ clientId: 2, clientName: 'Beta', displayReference: 'BETA-ONLY' })], billingVisible: true } });
  await expect(page.getByRole('table').getByText('BETA-ONLY', { exact: true })).toBeVisible();
});

test('PS-522: canonical non-shipping N/A renders while unknown outbound remains Needs Review', async ({ page }) => {
  const errors = await setupBilling(page, [
    ...EVENT_ROWS,
    canonical({ canonicalEventId: 'b'.repeat(32), orderId: null, orderNumber: null, displayReference: null, destination: 'N/A',
      pickpackTotal: 0, additionalTotal: 0, packageTotal: 0, shippingTotal: 0,
      storageTotal: 12.34, rowTotal: 12.34 }),
  ]);
  await openDetailRows(page);
  const storageRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'N/A', exact: true }) });
  await expect(storageRow).toHaveCount(1);
  await expect(storageRow).toContainText('$12.34');
  await expect(page.getByRole('cell', { name: 'Needs Review', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('AC-1/AC-2/AC-3: canonical references, Type and Destination render as issued', async ({ page }) => {
  const errors = await setupBilling(page);
  await openDetailRows(page);

  const body = page.locator('body');

  // AC-1 — the backend's own reference strings, verbatim, as SEPARATE rows.
  await expect(body).toContainText('4242-RETURN');
  await expect(body).toContainText('4242-RETURN-2');

  // AC-2/AC-3 — backend classification only. 'Needs Review' is rendered as a real value.
  await expect(body).toContainText('International');
  await expect(body).toContainText('Needs Review');

  // The columns exist at all.
  await expect(body).toContainText('Reference');
  await expect(body).toContainText('Destination');

  expect(errors, `console/page errors: ${errors.join(' | ')}`).toEqual([]);
});

test('AC-5: an absent return-postage line renders blank, never a fabricated $0.00', async ({ page }) => {
  await setupBilling(page);
  await openDetailRows(page);

  // 4242-RETURN-2 carries NO postage line and a real 3.00 processing line. The processing
  // money must be visible; the postage cell must not have invented a zero.
  const row = page.locator('tr', { hasText: '4242-RETURN-2' }).first();
  await expect(row).toBeVisible();
  const text = (await row.innerText()).replace(/\s+/g, ' ');
  expect(text, `RETURN-2 row rendered: ${text}`).toContain('3.00');
  expect(
    /\$?0\.00/.test(text),
    `an absent return-postage line must not render as 0.00 — row was: ${text}`,
  ).toBe(false);
});

test('AC-1: a Return reference does not open the outbound shipment drawer', async ({ page }) => {
  await setupBilling(page);
  await openDetailRows(page);

  // The Return shares orderId 4242 with the outbound. Routing by orderId would open the
  // OUTBOUND shipment from this row and show a customer a different shipment's money.
  const returnRow = page.locator('tr', { hasText: '4242-RETURN' }).first();
  await expect(returnRow).toBeVisible();
  const clickableReturn = returnRow.locator('button', { hasText: '4242-RETURN' });
  await expect(
    clickableReturn,
    'a Return reference must not be a button that opens the outbound shipment drawer',
  ).toHaveCount(0);

  // The outbound reference REMAINS interactive. Without this the test would also pass if
  // every reference had simply been made inert, which is not the fix — it is a different bug.
  // Targeted by role and exact name so it cannot accidentally match the '4242-RETURN' rows or
  // a column-header button.
  // Matched on the accessible name, which is the button's aria-label — not its text — so this
  // cannot accidentally match a '4242-RETURN' cell or a column-header sort button.
  await expect(
    page.getByRole('button', { name: 'View shipment information for order 4242' }),
    'the OUTBOUND reference must still open its shipment drawer',
  ).toBeVisible();

  // And the Return rows carry no such control at all.
  await expect(
    page.getByRole('button', { name: /View shipment information for order 4242-RETURN/ }),
    'no Return row may expose a shipment-drawer control',
  ).toHaveCount(0);
});

/**
 * Parse the currency cells of one rendered row, in visual order.
 *
 * Deliberately reads the DOM rather than the fixture: the whole point of AC-6 is that what the
 * customer SEES adds up, so an assertion sourced from the fixture would prove nothing about
 * the grid.
 */
async function moneyCells(row) {
  const cells = await row.locator('td').allInnerTexts();
  return cells
    .map((text) => text.replace(/\s+/g, ''))
    .filter((text) => /^-?\$[\d,]+\.\d{2}$/.test(text))
    .map((text) => Number(text.replace(/[$,]/g, '')));
}

test('AC-6: every money component is visible and the row reconciles to its own total', async ({ page }) => {
  const errors = await setupBilling(page);
  await openDetailRows(page);

  const row = page.locator('tr', { hasText: '7788' }).first();
  await expect(row).toBeVisible();
  const rendered = (await row.innerText()).replace(/\s+/g, ' ');

  // Each category is on the page as its own visible amount, not folded silently into the total.
  for (const [label, amount] of [
    ['pick & pack', '$2.50'], ['additional units', '$1.10'], ['box charge', '$0.90'],
    ['shipping', '$6.10'], ['adjustment credit', '-$1.25'],
    ['replacement postage', '$4.00'], ['replacement pick & pack', '$2.50'],
  ]) {
    expect(rendered, `${label} must be visible on the row — rendered: ${rendered}`).toContain(amount);
  }

  // And they add up to the charge printed beside them. The final currency cell is the
  // Fulfillment Fee (rowTotal); everything before it is a component of that fee.
  const amounts = await moneyCells(row);
  expect(amounts.length, `expected component cells plus a total — got ${JSON.stringify(amounts)}`)
    .toBeGreaterThan(1);
  const total = amounts[amounts.length - 1];
  const components = amounts.slice(0, -1);
  const summed = Number(components.reduce((n, v) => n + v, 0).toFixed(2));
  expect(total, 'the rendered total must be the producer-issued rowTotal').toBe(15.85);
  expect(
    summed,
    `visible components ${JSON.stringify(components)} must reconcile to the displayed total ${total}`,
  ).toBe(total);

  expect(errors, `console/page errors: ${errors.join(' | ')}`).toEqual([]);
});

test('AC-6: a legacy bare return renders its producer-owned Return Total, not a derived zero', async ({ page }) => {
  await setupBilling(page);
  await openDetailRows(page);

  // Both named parts are ABSENT and both presence flags are false, but returnTotal is 5.50.
  // A grid or footer that derives return money as postage + processing shows $0.00 here.
  const row = page.locator('tr', { hasText: '8899-RETURN' }).first();
  await expect(row).toBeVisible();
  const rendered = (await row.innerText()).replace(/\s+/g, ' ');

  const cells = (await row.locator('td').allInnerTexts()).map((t) => t.replace(/\s+/g, ''));
  const showing550 = cells.filter((text) => text === '$5.50').length;
  expect(
    showing550,
    `Return Total must have its OWN cell, not just the Fulfillment Fee — cells: ${JSON.stringify(cells)}`,
  ).toBe(2);
  expect(
    /\$0\.00/.test(rendered),
    `return money must not be derived from absent parts into a fabricated 0.00 — row was: ${rendered}`,
  ).toBe(false);
});

test('AC-6: a negative adjustment renders as a signed credit, never an em dash', async ({ page }) => {
  await setupBilling(page);
  await openDetailRows(page);

  // moneyOrDash() renders anything not strictly positive as '—', which turned a customer's
  // credit into blank space. The Adjustment column must be signed.
  const row = page.locator('tr', { hasText: '7788' }).first();
  const rendered = (await row.innerText()).replace(/\s+/g, ' ');
  expect(rendered, `a -1.25 credit must render signed — row was: ${rendered}`).toContain('-$1.25');
});
