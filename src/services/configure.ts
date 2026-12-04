/**
 * Made-to-measure and options pricing — src/services/configure.ts
 * ============================================================================
 * Two things a vendor can turn on for a listing (client feedback, round 2):
 *
 *   per-metre pricing   the price is per metre of WIDTH (a sofa or kitchen
 *                       counter made to length). The shopper picks a width
 *                       between the vendor's min and max; stretching the piece
 *                       in the 3D room does the same.
 *   per-m² pricing      the price is per square metre. Either the shopper
 *                       enters width × height within the vendor's ranges
 *                       (windows, doors, glass: sqm_mode "dimensions"), or
 *                       an area (tiles, flooring: "area"). A minimum area can
 *                       be charged (small pieces cost the same to make).
 *   per-set pricing     priced like a piece, sold as a set; the listing says
 *                       what one set contains.
 *   options             vendor-defined groups — fabric, legs, handles, colour
 *                       code, texture … — each choice with a swatch and an
 *                       extra price (per piece, or per metre when the listing
 *                       is priced per metre). The first choice is the default.
 *
 * A cart line carries a `config` ({ width_cm, options }) and a `config_key`
 * built from it, so the same sofa at two widths is two lines. The SERVER
 * prices every line from the listing; the client's figure is only a preview.
 *
 * SAME FILE as the frontend's lib/listings/configure.ts — change both.
 * Pure, no imports.
 */

export type PriceUnit = "unit" | "metre" | "sqm" | "set";
export type SqmMode = "dimensions" | "area";
/** A stored price_unit, defensively. */
export const priceUnitOf = (v: unknown): PriceUnit => (v === "metre" || v === "sqm" || v === "set" ? v : "unit");

/** A product row's pricing fields, as priceLine wants them. */
export function pricingOf(p: Record<string, unknown> | null | undefined): ListingPricing {
  const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    price_unit: priceUnitOf(p?.price_unit),
    min_width_cm: n(p?.min_width_cm), max_width_cm: n(p?.max_width_cm),
    min_height_cm: n(p?.min_height_cm), max_height_cm: n(p?.max_height_cm),
    sqm_mode: p?.sqm_mode === "area" ? "area" : p?.sqm_mode === "dimensions" ? "dimensions" : null,
    min_area_m2: n(p?.min_area_m2),
    set_contents: typeof p?.set_contents === "string" ? p.set_contents : null,
  };
}
export const PRICE_UNITS: { id: PriceUnit; name: string; short: string }[] = [
  { id: "unit", name: "Per piece", short: "piece" },
  { id: "set", name: "Per set", short: "set" },
  { id: "metre", name: "Per metre of width", short: "m" },
  { id: "sqm", name: "Per square metre", short: "m²" },
];

export type OptionKind = "fabric" | "colour" | "finish" | "legs" | "handles" | "texture" | "other";
export const OPTION_KINDS: { id: OptionKind; name: string }[] = [
  { id: "fabric", name: "Fabric" },
  { id: "colour", name: "Colour" },
  { id: "finish", name: "Finish" },
  { id: "legs", name: "Legs" },
  { id: "handles", name: "Handles" },
  { id: "texture", name: "Texture" },
  { id: "other", name: "Other" },
];

export interface OptionChoice {
  id: string;
  name: string;
  /** vendor's code, e.g. a RAL or fabric reference */
  code?: string;
  /** swatch colour */
  hex?: string;
  /** swatch / texture photo (https) */
  image?: string;
  /** added to the price — per piece, or per metre for per-metre listings */
  price_delta: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  kind: OptionKind;
  choices: OptionChoice[];
}

export interface ListingPricing {
  price_unit: PriceUnit;
  min_width_cm: number | null;
  max_width_cm: number | null;
  /** per m², sqm_mode "dimensions" */
  min_height_cm?: number | null;
  max_height_cm?: number | null;
  sqm_mode?: SqmMode | null;
  /** per m²: charged at least this area per piece */
  min_area_m2?: number | null;
  /** per set: what one set contains */
  set_contents?: string | null;
}

export interface LineConfig {
  width_cm?: number;
  /** per m² by dimensions */
  height_cm?: number;
  /** per m² by area */
  area_m2?: number;
  options?: Record<string, string>;
}

export const MAX_GROUPS = 6;
export const MAX_CHOICES = 30;
export const WIDTH_LIMITS = { min: 20, max: 1500 } as const;
export const HEIGHT_LIMITS = { min: 20, max: 600 } as const;
export const AREA_LIMITS = { min: 0.1, max: 5000 } as const;

const ID_RE = /^[a-z0-9-]{1,40}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
const money = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-1_000_000, Math.min(1_000_000, Math.round(n * 100) / 100)) : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

function uniqueId(base: string, used: Set<string>, fallback: string): string {
  let id = ID_RE.test(base) ? base : slug(base) || fallback;
  if (!id) id = fallback;
  let k = 2;
  const root = id;
  while (used.has(id)) id = `${root}-${k++}`.slice(0, 40);
  used.add(id);
  return id;
}

/** Vendor input → stored option groups. Drops empty groups and nameless choices. */
export function cleanOptionGroups(raw: unknown): OptionGroup[] {
  if (!Array.isArray(raw)) return [];
  const groups: OptionGroup[] = [];
  const gIds = new Set<string>();
  for (const g of raw) {
    if (groups.length >= MAX_GROUPS) break;
    const gr = (g ?? {}) as Record<string, unknown>;
    const name = str(gr.name, 40);
    if (!name) continue;
    const kind = OPTION_KINDS.some(k => k.id === gr.kind) ? (gr.kind as OptionKind) : "other";
    const cIds = new Set<string>();
    const choices: OptionChoice[] = [];
    for (const c of Array.isArray(gr.choices) ? gr.choices : []) {
      if (choices.length >= MAX_CHOICES) break;
      const ch = (c ?? {}) as Record<string, unknown>;
      const cname = str(ch.name, 60);
      if (!cname) continue;
      const hex = str(ch.hex, 7);
      const image = str(ch.image, 600);
      const code = str(ch.code, 40);
      const out: OptionChoice = {
        id: uniqueId(str(ch.id, 40) || slug(cname), cIds, `c${choices.length + 1}`),
        name: cname,
        price_delta: money(ch.price_delta),
      };
      if (code) out.code = code;
      if (/^#[0-9a-f]{6}$/i.test(hex)) out.hex = hex.toLowerCase();
      if (/^https:\/\/\S+$/i.test(image)) out.image = image;
      choices.push(out);
    }
    if (!choices.length) continue;
    groups.push({ id: uniqueId(str(gr.id, 40) || slug(name), gIds, `g${groups.length + 1}`), name, kind, choices });
  }
  return groups;
}

/** Vendor input → stored pricing. `listedWidthCm` is the listing's own width. */
export function cleanPricing(raw: unknown, listedWidthCm: number | null | undefined): ListingPricing {
  const r = (raw ?? {}) as Record<string, unknown>;
  const none = { min_height_cm: null, max_height_cm: null, sqm_mode: null, min_area_m2: null, set_contents: null };
  if (r.price_unit === "set") {
    const contents = str(r.set_contents, 300);
    return { price_unit: "set", min_width_cm: null, max_width_cm: null, ...none, set_contents: contents || null };
  }
  if (r.price_unit === "sqm") {
    const mode: SqmMode = r.sqm_mode === "area" ? "area" : "dimensions";
    const minArea = Number(r.min_area_m2);
    const area = Number.isFinite(minArea) && minArea > 0 ? Math.min(100, Math.round(minArea * 100) / 100) : null;
    if (mode === "area") return { price_unit: "sqm", min_width_cm: null, max_width_cm: null, ...none, sqm_mode: "area", min_area_m2: area };
    const range = (lo: unknown, hi: unknown, lim: { min: number; max: number }, dLo: number, dHi: number): [number, number] => {
      const c = (n: number) => Math.round(Math.max(lim.min, Math.min(lim.max, n)));
      let a = Number(lo), b = Number(hi);
      a = Number.isFinite(a) && a > 0 ? c(a) : dLo;
      b = Number.isFinite(b) && b > 0 ? c(b) : dHi;
      return a > b ? [b, a] : [a, b];
    };
    const [wMin, wMax] = range(r.min_width_cm, r.max_width_cm, WIDTH_LIMITS, 40, 300);
    const [hMin, hMax] = range(r.min_height_cm, r.max_height_cm, HEIGHT_LIMITS, 40, 300);
    return { price_unit: "sqm", min_width_cm: wMin, max_width_cm: wMax, min_height_cm: hMin, max_height_cm: hMax, sqm_mode: "dimensions", min_area_m2: area, set_contents: null };
  }
  if (r.price_unit !== "metre") return { price_unit: "unit", min_width_cm: null, max_width_cm: null, ...none };
  const clamp = (n: number) => Math.round(Math.max(WIDTH_LIMITS.min, Math.min(WIDTH_LIMITS.max, n)));
  const w = Number(listedWidthCm) > 0 ? Number(listedWidthCm) : 200;
  let min = Number(r.min_width_cm);
  let max = Number(r.max_width_cm);
  min = Number.isFinite(min) && min > 0 ? clamp(min) : clamp(w * 0.5);
  max = Number.isFinite(max) && max > 0 ? clamp(max) : clamp(w * 2.5);
  if (min > max) [min, max] = [max, min];
  return { price_unit: "metre", min_width_cm: min, max_width_cm: max, ...none };
}

/** A cart line's config, normalised (whole cm, short string ids). */
export function normalizeConfig(raw: unknown): LineConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out: LineConfig = {};
  const w = Number(r.width_cm);
  if (r.width_cm != null && Number.isFinite(w) && w > 0) out.width_cm = Math.round(w);
  const h = Number(r.height_cm);
  if (r.height_cm != null && Number.isFinite(h) && h > 0) out.height_cm = Math.round(h);
  const a = Number(r.area_m2);
  if (r.area_m2 != null && Number.isFinite(a) && a > 0) out.area_m2 = Math.round(a * 100) / 100;
  if (r.options && typeof r.options === "object" && !Array.isArray(r.options)) {
    const entries = Object.entries(r.options as Record<string, unknown>)
      .filter(([g, c]) => ID_RE.test(g) && typeof c === "string" && ID_RE.test(c))
      .slice(0, MAX_GROUPS * 2) as [string, string][];
    if (entries.length) out.options = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
  }
  return out;
}

/** Stable line key: "" for a plain line, else e.g. "w240|fabric=velvet|legs=brass". */
export function configKey(cfg: LineConfig | null | undefined): string {
  if (!cfg) return "";
  const parts: string[] = [];
  if (cfg.width_cm != null) parts.push(`w${Math.round(cfg.width_cm)}`);
  if (cfg.height_cm != null) parts.push(`h${Math.round(cfg.height_cm)}`);
  if (cfg.area_m2 != null) parts.push(`a${Math.round(cfg.area_m2 * 100) / 100}`);
  for (const [g, c] of Object.entries(cfg.options ?? {}).sort(([a], [b]) => a.localeCompare(b))) parts.push(`${g}=${c}`);
  return parts.join("|");
}

export interface ConfigurableListing extends Partial<ListingPricing> {
  options?: OptionGroup[] | null;
  /** the listing's own width, cm — the default for per-metre lines */
  width_cm?: number | null;
}

export type PriceResult =
  | {
      ok: true;
      unit_price: number;
      /** what was actually priced: width used and every group's choice */
      width_cm: number | null;
      height_cm?: number | null;
      /** per m²: the area charged per piece */
      area_m2?: number | null;
      choices: { group: string; group_name: string; choice: string; choice_name: string; code?: string; price_delta: number }[];
      label: string;
    }
  | { ok: false; error: "WIDTH_OUT_OF_RANGE" | "HEIGHT_OUT_OF_RANGE" | "AREA_OUT_OF_RANGE" | "OPTION_UNKNOWN"; message: string };

/**
 * The price of one piece with this config. `basePrice` is the variant's price:
 * per piece, or per metre of width for per-metre listings.
 */
export function priceLine(listing: ConfigurableListing, basePrice: number, cfg: LineConfig | null | undefined): PriceResult {
  const perMetre = listing.price_unit === "metre";
  let width: number | null = null;
  if (perMetre) {
    const listed = Number(listing.width_cm) > 0 ? Math.round(Number(listing.width_cm)) : null;
    width = cfg?.width_cm != null ? Math.round(cfg.width_cm) : listed ?? 100;
    const min = listing.min_width_cm ?? WIDTH_LIMITS.min;
    const max = listing.max_width_cm ?? WIDTH_LIMITS.max;
    if (width < min || width > max) {
      return { ok: false, error: "WIDTH_OUT_OF_RANGE", message: `Choose a width between ${min} and ${max} cm.` };
    }
  }
  let factor = perMetre && width != null ? width / 100 : 1;
  let height: number | null = null;
  let area: number | null = null;
  if (listing.price_unit === "sqm") {
    if (listing.sqm_mode === "area") {
      area = cfg?.area_m2 != null ? Math.round(cfg.area_m2 * 100) / 100 : 1;
      if (area < AREA_LIMITS.min || area > AREA_LIMITS.max) {
        return { ok: false, error: "AREA_OUT_OF_RANGE", message: `Enter an area between ${AREA_LIMITS.min} and ${AREA_LIMITS.max} m².` };
      }
    } else {
      width = cfg?.width_cm != null ? Math.round(cfg.width_cm) : listing.min_width_cm ?? 100;
      height = cfg?.height_cm != null ? Math.round(cfg.height_cm) : listing.min_height_cm ?? 100;
      const wMin = listing.min_width_cm ?? WIDTH_LIMITS.min, wMax = listing.max_width_cm ?? WIDTH_LIMITS.max;
      const hMin = listing.min_height_cm ?? HEIGHT_LIMITS.min, hMax = listing.max_height_cm ?? HEIGHT_LIMITS.max;
      if (width < wMin || width > wMax) return { ok: false, error: "WIDTH_OUT_OF_RANGE", message: `Choose a width between ${wMin} and ${wMax} cm.` };
      if (height < hMin || height > hMax) return { ok: false, error: "HEIGHT_OUT_OF_RANGE", message: `Choose a height between ${hMin} and ${hMax} cm.` };
      area = Math.round(((width * height) / 10000) * 100) / 100;
    }
    area = Math.max(area, listing.min_area_m2 ?? 0);
    factor = area;
  }

  const choices: Extract<PriceResult, { ok: true }>["choices"] = [];
  for (const g of listing.options ?? []) {
    if (!g.choices?.length) continue;
    const picked = cfg?.options?.[g.id];
    const ch = picked ? g.choices.find(c => c.id === picked) : g.choices[0];
    if (!ch) {
      return { ok: false, error: "OPTION_UNKNOWN", message: `That ${g.name.toLowerCase()} is no longer offered. Choose another.` };
    }
    choices.push({ group: g.id, group_name: g.name, choice: ch.id, choice_name: ch.name, code: ch.code, price_delta: ch.price_delta });
  }

  const delta = choices.reduce((a, c) => a + c.price_delta, 0);
  const unit = r2(Math.max(0, (Number(basePrice) + delta) * factor));
  const label = [
    listing.price_unit === "sqm" && listing.sqm_mode !== "area" && width != null && height != null ? `${width} × ${height} cm (${area} m²)` : null,
    listing.price_unit === "sqm" && listing.sqm_mode === "area" ? `${area} m²` : null,
    listing.price_unit !== "sqm" && width != null ? `${width} cm wide` : null,
    ...choices.map(c => `${c.group_name}: ${c.choice_name}${c.code ? ` (${c.code})` : ""}`),
  ].filter(Boolean).join(" · ");
  return { ok: true, unit_price: unit, width_cm: width, height_cm: height, area_m2: area, choices, label };
}
