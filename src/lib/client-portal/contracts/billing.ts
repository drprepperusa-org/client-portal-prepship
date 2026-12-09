import type { PortalItemIdentity } from './common';

export interface BillingSummaryRow {
  clientId?: number;
  clientName?: string;
  orderCount?: number;
  pickPackTotal?: number | string;
  pickpackTotal?: number | string;
  additionalTotal?: number | string;
  packageTotal?: number | string;
  shippingTotal?: number | string;
  storageTotal?: number | string;
  grandTotal?: number | string;
}

export interface PortalReportsBreakdownRow {
  key: string;
  label: string;
  amount: number;
}

export interface PortalReports {
  data: BillingSummaryRow[];
  clients?: BillingSummaryRow[];
  grandTotal?: number | string;
  billingVisible?: boolean;
  breakdown?: PortalReportsBreakdownRow[];
  billableOrders?: number;
  totalCharges?: number | string;
  avgChargePerOrder?: number | string;
}

export interface BillingInvoiceSummaryRow {
  clientId: number;
  clientName: string | null;
  orders: number;
  pickpackTotal: number | string;
  additionalTotal: number | string;
  packageTotal: number | string;
  shippingTotal: number | string;
  customsDutiesTotal?: number | null;
  storageTotal: number | string;
  returnPostageTotal: number | string;
  returnProcessingTotal: number | string;
  rowTotal: number | string;
}

export interface BillingInvoicePeriodSummaryRow extends BillingInvoiceSummaryRow {
  periodStart: string;
  periodEnd: string;
}

export interface BillingInvoiceTotals {
  orders: number;
  pickpackTotal: number | string;
  additionalTotal: number | string;
  packageTotal: number | string;
  storageTotal: number | string;
  shippingTotal: number | string;
  customsDutiesTotal?: number | null;
  returnPostageTotal: number | string;
  returnProcessingTotal: number | string;
  rowTotal: number | string;
}

export interface BillingInvoiceDetailRow {
  /**
   * CP-059 — producer-issued identity for this billing event, opaque and stable.
   *
   * The ONLY identity that works for every row shape. An outbound row can be keyed on orderId
   * and a Return on returnId, but a storage line has neither, so consumer-side keys collapsed
   * and two storage lines became the same row. Never derive this locally.
   */
  canonicalEventId: string;
  clientId?: number;
  clientName?: string | null;
  orderId?: number | null;
  orderNumber?: string | null;
  recipientName?: string | null;
  itemNames?: string | null;
  items?: PortalItemIdentity[];
  skus?: string | null;
  boxSize?: string | null;
  /** Actual completion/activity day retained for audit lineage. */
  shipDate?: string | null;
  actualActivityDate?: string | null;
  /** PrepShip-persisted invoice/range bucket; the portal never derives it. */
  billingEffectiveDate?: string | null;
  billingPolicyVersion?: string | null;
  rolledFromWeekend?: boolean;
  /** PrepShip displayQty, not its raw billing-line qty; includes canonical item totals. */
  qty?: number | string | null;
  pickpackTotal?: number | string | null;
  additionalTotal?: number | string | null;
  packageTotal?: number | string | null;
  shippingTotal?: number | string | null;
  /** PrepShip billing event amount and presence, at billingEffectiveDate. No portal formula. */
  customsDutiesTotal?: number | null;
  hasCustomsDutiesLine?: boolean | null;
  storageTotal?: number | string | null;
  returnPostageTotal?: number | string | null;
  returnProcessingTotal?: number | string | null;
  rowTotal?: number | string | null;

  // ── CP-059: canonical event-row facts, all issued by PrepShip ──────────────
  /**
   * Relational return identity. Null on an outbound row.
   *
   * This is the React key for a Return row and the navigation target. NEVER parse it out of
   * displayReference: the display string is a label, and treating a label as a key is how a
   * Return ends up opening the outbound shipment because the order id happened to match.
   */
  returnId?: number | string | null;
  /** Decided by PrepShip, including independent reviewed reshipments. */
  rowType?: 'Outbound' | 'Return' | 'Replacement' | null;
  /** e.g. 1234, 1234-RETURN, 1234-RETURN-2. Rendered verbatim, never minted locally. */
  displayReference?: string | null;
  /** PrepShip-issued applicability/classification. No portal country/territory comparison. */
  destination?: 'Domestic' | 'International' | 'Needs Review' | 'N/A' | null;
  /**
   * Fee PRESENCE, which is not the same fact as fee AMOUNT.
   *
   * A missing return-postage line renders blank/Pending; an explicit zero line renders 0.00.
   * The old read model coalesced absent money to 0 and erased that distinction entirely.
   */
  hasReturnPostageLine?: boolean | null;
  hasReturnProcessingLine?: boolean | null;
  /** The Return row's own total, owned upstream — not re-summed from its parts. */
  returnTotal?: number | string | null;
  /**
   * PS-512 — replacement money, aggregated onto the related outbound row by the producer.
   *
   * Carried so the itemized view can reconcile to the invoice total. Before PS-512 these
   * rendered as $0.00 and the visible lines did not add up to what the customer was billed.
   */
  replacePostageTotal?: number | string | null;
  replacePickPackTotal?: number | string | null;
  /** Manual billing adjustment. Carried, not re-derived. */
  adjustmentTotal?: number | string | null;
}

export interface BillingLastGenerated {
  at: string;
  dateFrom?: string;
  dateTo?: string;
  generated?: number;
  total?: number;
  by?: string | null;
}

/**
 * CP-070 — PrepShip's customer-safe billing finalization verdict, passed through unchanged.
 *
 * Source: GET /billing/finalization-coverage in prepship-v4 (billingFinalizationCoverageForScope in
 * billing-finalization-policy.ts), evaluated over EVERY client in the caller's authorized scope for
 * the applied days. Days are inclusive YYYY-MM-DD; `today` is the Los Angeles billing day.
 * `unavailable` means PrepShip could not confirm coverage — it never means finalized. The portal
 * computes none of this; last-generated freshness (BillingLastGenerated) is a separate fact.
 */
export type BillingFinalizationCoverageStatus = 'open' | 'mixed' | 'closed' | 'unavailable';

export interface BillingFinalizationCoverage {
  status: BillingFinalizationCoverageStatus;
  dateFrom: string;
  dateTo: string;
  today: string;
}
