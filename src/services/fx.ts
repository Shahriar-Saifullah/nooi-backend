/**
 * Listing currencies — services/fx.ts
 * (kept identical to the frontend's lib/listings/fx.ts)
 * ============================================================================
 * Nooi fixes the rate (client review, Dec 2026). A factory prices in RMB, USD
 * or SAR. Nooi's admin sets RMB→SAR and USD→SAR plus a buffer; every listing
 * stores its SAR prices (what shoppers pay) and fx_factor = SAR per unit of
 * the vendor's currency, buffer included. When an order is placed the factor
 * is locked on the order line (order_items trigger), so the factory is owed
 * exactly its own-currency price; Nooi carries any exchange difference.
 */

export type Currency = "SAR" | "CNY" | "USD";
export type ForeignCurrency = Exclude<Currency, "SAR">;

export const CURRENCIES: { id: Currency; label: string; name: string }[] = [
  { id: "SAR", label: "SAR", name: "Saudi riyal" },
  { id: "CNY", label: "RMB", name: "Chinese yuan (RMB)" },
  { id: "USD", label: "USD", name: "US dollar" },
];

export interface FxSettings {
  /** SAR for one unit of the currency, before the buffer */
  rates: Record<ForeignCurrency, number>;
  /** added on top of the rate to cover movements, percent */
  buffer_percent: number;
}

export const DEFAULT_FX: FxSettings = { rates: { CNY: 0.52, USD: 3.75 }, buffer_percent: 3 };
export const RATE_LIMITS = { min: 0.01, max: 100 };
export const BUFFER_LIMITS = { min: 0, max: 20 };

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;
export const round2 = (n: number) => round(n, 2);

export function currencyOf(v: unknown): Currency {
  const s = String(v ?? "").trim().toUpperCase();
  return s === "CNY" || s === "RMB" ? "CNY" : s === "USD" ? "USD" : "SAR";
}

export const currencyLabel = (c: unknown) => CURRENCIES.find(x => x.id === currencyOf(c))!.label;

/** Rates from the admin form or the settings row; anything invalid keeps the default. */
export function cleanFx(raw: { rates?: unknown; buffer_percent?: unknown } | null | undefined): FxSettings {
  const r = (raw?.rates ?? {}) as Record<string, unknown>;
  const rate = (c: ForeignCurrency) => {
    const n = Number(r[c]);
    return Number.isFinite(n) && n >= RATE_LIMITS.min && n <= RATE_LIMITS.max ? round(n, 6) : DEFAULT_FX.rates[c];
  };
  const b = Number(raw?.buffer_percent);
  return {
    rates: { CNY: rate("CNY"), USD: rate("USD") },
    buffer_percent: Number.isFinite(b) && b >= BUFFER_LIMITS.min && b <= BUFFER_LIMITS.max ? round(b, 2) : DEFAULT_FX.buffer_percent,
  };
}

/** An admin edit: an error message, or the clean settings. */
export function fxProblem(raw: { rates?: unknown; buffer_percent?: unknown }): string | null {
  const r = (raw?.rates ?? {}) as Record<string, unknown>;
  for (const c of ["CNY", "USD"] as const) {
    const n = Number(r[c]);
    if (!Number.isFinite(n) || n < RATE_LIMITS.min || n > RATE_LIMITS.max) return `${currencyLabel(c)} rate must be between ${RATE_LIMITS.min} and ${RATE_LIMITS.max} SAR.`;
  }
  const b = Number(raw?.buffer_percent);
  if (!Number.isFinite(b) || b < BUFFER_LIMITS.min || b > BUFFER_LIMITS.max) return `Buffer must be between ${BUFFER_LIMITS.min}% and ${BUFFER_LIMITS.max}%.`;
  return null;
}

/** SAR per one unit of `currency`, buffer included. SAR → 1. */
export function fxFactor(currency: unknown, fx: FxSettings = DEFAULT_FX): number {
  const c = currencyOf(currency);
  if (c === "SAR") return 1;
  return round(fx.rates[c] * (1 + fx.buffer_percent / 100), 6);
}

const okFactor = (f: unknown) => (Number(f) > 0 ? Number(f) : 1);

/** A vendor-currency amount → the SAR shoppers pay. */
export const toSar = (amount: number, factor: number) => round2(amount * okFactor(factor));
/** A SAR amount → the vendor's currency. */
export const fromSar = (sar: number, factor: number) => round2(sar / okFactor(factor));

/**
 * A SAR price under a new factor. The vendor's own amount is what stays fixed
 * (snapped to 2 decimals first, so repeated rate changes never drift).
 */
export const reprice = (sar: number, oldFactor: number, newFactor: number) => toSar(fromSar(sar, oldFactor), newFactor);

interface Group { choices?: { price_delta?: number | null }[] }

/** Option surcharges through a conversion (vendor → SAR, or old → new factor). */
export function mapOptionPrices<G extends Group>(groups: G[] | null | undefined, f: (n: number) => number): G[] {
  return (Array.isArray(groups) ? groups : []).map(g => ({
    ...g,
    choices: (Array.isArray(g.choices) ? g.choices : []).map(c => (c.price_delta ? { ...c, price_delta: f(Number(c.price_delta)) } : c)),
  }));
}

/** What the vendor receives after Nooi's commission, in the same currency. */
export const netOfCommission = (amount: number, commissionPercent: number) =>
  round2(amount * (1 - Math.max(0, Math.min(100, Number(commissionPercent) || 0)) / 100));

/** "RMB 1,250.00" */
export function formatVendorMoney(amount: number, currency: unknown): string {
  return `${currencyLabel(currency)} ${(Number(amount) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
