/**
 * Vendor statement — services/vendorStatement.ts
 * ============================================================================
 * A downloadable CSV of a vendor's earnings for a period (client review, Dec
 * 2026): each sale with Nooi's commission and the vendor's net, in SAR and in
 * the vendor's own currency at the rate locked on the order line
 * (order_items.fx_factor). A factory pricing in RMB sees exactly its RMB.
 */

import { currencyLabel, currencyOf, fromSar, round2 } from './fx';

export interface StatementEarning {
  created_at: string;
  kind: string;
  status: string;
  gross_minor: number | string;
  commission_rate: number | string;
  commission_minor: number | string;
  net_minor: number | string;
  paid_at?: string | null;
  orders?: { order_number?: string | null } | null;
  order_items?: {
    quantity?: number | null;
    config_label?: string | null;
    vendor_currency?: string | null;
    fx_factor?: number | string | null;
    product_variants?: { products?: { title?: string | null } | null } | null;
  } | null;
}

export interface StatementRow {
  date: string; order: string; item: string; quantity: number | ''; kind: string; status: string;
  gross_sar: number; commission_percent: number; commission_sar: number; net_sar: number;
  currency: string; rate: number; gross: number; commission: number; net: number; paid_on: string;
}

const STATUS: Record<string, string> = { pending: 'Pending', payable: 'Payable', in_payout: 'In payout', paid: 'Paid', reversed: 'Reversed', cancelled: 'Cancelled' };

export function statementRows(rows: StatementEarning[]): StatementRow[] {
  return rows.map(r => {
    const it = r.order_items ?? null;
    const cur = currencyOf(it?.vendor_currency);
    const factor = Number(it?.fx_factor) > 0 ? Number(it?.fx_factor) : 1;
    const gross = Number(r.gross_minor) / 100, comm = Number(r.commission_minor) / 100, net = Number(r.net_minor) / 100;
    const title = it?.product_variants?.products?.title ?? '';
    return {
      date: String(r.created_at).slice(0, 10),
      order: r.orders?.order_number ?? '',
      item: r.kind === 'shipping' ? 'Shipping' : [title, it?.config_label].filter(Boolean).join(' — '),
      quantity: r.kind === 'shipping' ? '' : Number(it?.quantity ?? 1),
      kind: r.kind === 'shipping' ? 'Shipping' : 'Sale',
      status: STATUS[r.status] ?? r.status,
      gross_sar: round2(gross), commission_percent: Number(r.commission_rate), commission_sar: round2(comm), net_sar: round2(net),
      currency: currencyLabel(cur), rate: cur === 'SAR' ? 1 : factor,
      gross: fromSar(gross, factor), commission: fromSar(comm, factor), net: fromSar(net, factor),
      paid_on: r.paid_at ? String(r.paid_at).slice(0, 10) : '',
    };
  });
}

export function statementTotals(rows: StatementRow[]) {
  const by = new Map<string, { gross: number; commission: number; net: number }>();
  for (const r of rows) {
    const t = by.get(r.currency) ?? { gross: 0, commission: 0, net: 0 };
    t.gross += r.gross; t.commission += r.commission; t.net += r.net;
    by.set(r.currency, t);
  }
  return [...by.entries()].map(([currency, t]) => ({ currency, gross: round2(t.gross), commission: round2(t.commission), net: round2(t.net) }));
}

const cell = (v: unknown) => {
  const s = String(v ?? '');
  // quote, and stop spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function statementCsv(rows: StatementRow[], meta: { vendor: string; from: string; to: string }): string {
  const head = ['Date', 'Order', 'Item', 'Qty', 'Type', 'Status', 'Gross (SAR)', 'Commission %', 'Commission (SAR)', 'Net (SAR)',
    'Your currency', 'Rate (SAR per unit)', 'Gross (your currency)', 'Commission (your currency)', 'Net (your currency)', 'Paid on'];
  const lines = [
    [`Nooi statement — ${meta.vendor}`], [`Period: ${meta.from} to ${meta.to}`],
    ['Amounts in your currency use the rate locked when each order was placed.'], [],
    head,
    ...rows.map(r => [r.date, r.order, r.item, r.quantity, r.kind, r.status, r.gross_sar, r.commission_percent, r.commission_sar, r.net_sar,
      r.currency, r.rate, r.gross, r.commission, r.net, r.paid_on]),
    [],
    ...statementTotals(rows).map(t => ['Total', '', '', '', '', '', '', '', '', '', t.currency, '', t.gross, t.commission, t.net, '']),
  ];
  return '﻿' + lines.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** "2026-11-01" or null */
export function isoDay(v: unknown): string | null {
  const s = String(v ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
}
