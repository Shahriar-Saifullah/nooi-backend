import { Request, Response } from 'express';
import { supabase } from '../services/supabase';
import { pricingOf, priceUnitOf } from '../services/configure';
import { notify, vendorIdForRetailer, links } from '../services/notifications.service';

const DEFAULT_LEAD_TIME_DAYS = 14;
 
/** product → retailer policy → global default. Mirrors products_shop. */
function resolveLeadTime(product: any): number {
  if (product.lead_time_days != null) return Number(product.lead_time_days);
 
  const policy = product.retailers?.shipping_policy_json;
  const fromPolicy =
    typeof policy === 'string'
      ? (() => { try { return JSON.parse(policy)?.lead_time_days; } catch { return null; } })()
      : policy?.lead_time_days;
 
  if (fromPolicy != null && !Number.isNaN(Number(fromPolicy))) return Number(fromPolicy);
  return DEFAULT_LEAD_TIME_DAYS;
}
 
/**
 * Shape a raw row for the grid. Keeps the response narrow and does the two
 * things the UI can't: resolve lead time, and drop the retailer's policy blob.
 */
function shapeForGrid(row: any) {
  const variants = (row.product_variants ?? []).filter((v: any) => v.is_active);
  const inStock = variants.some((v: any) => v.stock_quantity > 0);
  const prices = variants.map((v: any) => Number(v.price)).filter((n: number) => !Number.isNaN(n));
 
  const { shipping_policy_json, ...retailer } = row.retailers ?? {};
 
  return {
    id: row.id,
    canvas_model_id: row.canvas_model_id,
    type_id: row.type_id,
    title: row.title,
    description: row.description,
    category: row.category,
    /** Shop groups it is listed under — always includes its type's group. */
    categories: row.categories?.length ? row.categories : (row.furniture_types?.shop_group ? [row.furniture_types.shop_group] : []),
    certificates: Array.isArray(row.certificates) ? row.certificates : [],
    patents: Array.isArray(row.patents) ? row.patents : [],
    origin: row.origin ?? null,
    origin_country: row.origin_country ?? null,
    ships_to: row.ships_to?.length ? row.ships_to : ['SA'],
    /** 'metre': base_price and variant prices are per metre of width */
    ...pricingOf(row),
    /** a factory's minimum order quantity, packaging and customs code */
    min_order_qty: Math.max(1, Number(row.min_order_qty) || 1),
    packaging: row.packaging && typeof row.packaging === 'object' ? row.packaging : {},
    hs_code: row.hs_code ?? null,
    /** the vendor's own currency; every price here is SAR */
    vendor_currency: row.currency ?? 'SAR',
    /** made-to-measure guidance the factory confirms (never enforced) */
    size_ranges: row.size_ranges && typeof row.size_ranges === 'object' ? row.size_ranges : {},
    size_note: row.size_note ?? null,
    options: Array.isArray(row.options) ? row.options : [],
    tags: row.tags ?? [],
    base_price: Number(row.base_price),
    /** Lowest active variant price — what the card should show. */
    from_price: prices.length ? Math.min(...prices) : Number(row.base_price),
    affiliate_url: row.affiliate_url,
    specs_json: row.specs_json ?? {},
    lead_time_days: resolveLeadTime(row),
    shop_group: row.furniture_types?.shop_group ?? 'Other',
    type_name: row.furniture_types?.name ?? null,
    /** True only when the listing has its own live 3D model (not a generic
     *  library stand-in via canvas_model_id). Drives the "3D ready" badge. */
    is_3d: Boolean(row.specs_json?.model_url),
    in_stock: inStock,
    retailer: retailer.id ? retailer : null,
    variants,
  };
}

// Mock catalog fallback for local dev / demonstration when DB is empty
const MOCK_PRODUCTS = [
  {
    id: 'prod-001',
    retailer_id: 'ret-westelm',
    canvas_model_id: 'sofa_modern_01',
    title: 'Haven Leather Sofa',
    description: 'Deep, plush seating wrapped in top-grain Italian leather with hand-carved solid oak legs.',
    category: 'Living Room',
    tags: ['leather', 'sofa', 'modern', 'living-room'],
    base_price: 1899.00,
    affiliate_url: 'https://www.westelm.com/products/haven-leather-sofa',
    specs_json: {
      dimensions_cm: { width: 220, height: 85, depth: 95 },
      material: 'Top-Grain Leather & Solid Oak',
      weight_kg: 68,
      assembly_required: false,
      warranty: '5-Year Frame Warranty',
      shipping_days: '3-5 business days'
    },
    retailers: { name: 'West Elm', logo_url: '/assets/westelm.png', commission_rate: 8.5 },
    product_variants: [
      { id: 'var-001-a', sku: 'HVS-COG-220', color: 'Cognac', material: 'Leather', price: 1899.00, stock_quantity: 12, images: ['/assets/sofa.png'], is_active: true },
      { id: 'var-001-b', sku: 'HVS-BLK-220', color: 'Midnight Black', material: 'Leather', price: 1999.00, stock_quantity: 5, images: ['/assets/sofa.png'], is_active: true }
    ],
    reviews_count: 24,
    rating: 4.8
  },
  {
    id: 'prod-002',
    retailer_id: 'ret-noguchi',
    canvas_model_id: 'lamp_akari_1a',
    title: 'Akari 1A Table Lamp',
    description: 'Designed by Isamu Noguchi. Handcrafted in Gifu, Japan using traditional Mino wash paper.',
    category: 'Lighting',
    tags: ['lighting', 'lamp', 'japanese', 'paper'],
    base_price: 350.00,
    affiliate_url: 'https://shop.noguchi.org/products/akari-1a',
    specs_json: {
      dimensions_cm: { width: 26, height: 43, depth: 26 },
      material: 'Shoji Paper & Bamboo Wire',
      weight_kg: 1.2,
      assembly_required: true,
      warranty: '1-Year Limited Warranty',
      shipping_days: '2-4 business days'
    },
    retailers: { name: 'Noguchi Shop', logo_url: '/assets/logo.png', commission_rate: 10.0 },
    product_variants: [
      { id: 'var-002-a', sku: 'AKR-1A-WHT', color: 'Warm White', material: 'Shoji Paper', price: 350.00, stock_quantity: 28, images: ['/assets/lighting.png'], is_active: true }
    ],
    reviews_count: 42,
    rating: 4.9
  },
  {
    id: 'prod-003',
    retailer_id: 'ret-hay',
    canvas_model_id: 'chair_slits_01',
    title: 'Palissade Lounge Chair',
    description: 'Powder-coated steel outdoor lounge chair designed by Ronan & Erwan Bouroullec.',
    category: 'Seating',
    tags: ['outdoor', 'chair', 'modern', 'steel'],
    base_price: 495.00,
    affiliate_url: 'https://hay.dk/products/palissade-lounge-chair',
    specs_json: {
      dimensions_cm: { width: 73, height: 70, depth: 81 },
      material: 'Powder-Coated Electro-Galvanized Steel',
      weight_kg: 14.5,
      assembly_required: false,
      warranty: '3-Year Weather Guarantee',
      shipping_days: '4-7 business days'
    },
    retailers: { name: 'HAY Design', logo_url: '/assets/logo.png', commission_rate: 7.0 },
    product_variants: [
      { id: 'var-003-a', sku: 'PLS-OLV-01', color: 'Olive Green', material: 'Steel', price: 495.00, stock_quantity: 19, images: ['/assets/furniture.png'], is_active: true },
      { id: 'var-003-b', sku: 'PLS-ANT-01', color: 'Anthracite', material: 'Steel', price: 495.00, stock_quantity: 8, images: ['/assets/furniture.png'], is_active: true }
    ],
    reviews_count: 18,
    rating: 4.7
  },
  {
    id: 'prod-004',
    retailer_id: 'ret-cb2',
    canvas_model_id: 'table_marble_01',
    title: 'Stretto White Marble Dining Table',
    description: 'Solid Carrara marble top with brass-finished steel pedestal base.',
    category: 'Dining',
    tags: ['dining', 'table', 'marble', 'brass'],
    base_price: 1499.00,
    affiliate_url: 'https://www.cb2.com/stretto-marble-dining-table',
    specs_json: {
      dimensions_cm: { width: 180, height: 76, depth: 90 },
      material: 'Carrara Marble & Plated Steel',
      weight_kg: 92,
      assembly_required: true,
      warranty: '2-Year Craftsmanship Warranty',
      shipping_days: '5-10 business days'
    },
    retailers: { name: 'CB2', logo_url: '/assets/logo.png', commission_rate: 6.0 },
    product_variants: [
      { id: 'var-004-a', sku: 'STR-MRB-180', color: 'White Marble / Brass', material: 'Marble', price: 1499.00, stock_quantity: 6, images: ['/assets/decor.png'], is_active: true }
    ],
    reviews_count: 15,
    rating: 4.6
  }
];

export const getProducts = async (req: Request, res: Response) => {
  try {
    const {
      group,            // shop group chip: Seating, Tables, ...
      category,         // room category: living, bedroom, ...
      type_id,          // exact furniture type — powers "similar items"
      exclude_model,    // omit one canvas_model_id, so the exact match isn't listed twice
      retailer_id,      // vendor filter
      search,
      min_price,
      max_price,
      in_stock,         // 'true' to hide sold-out
      ids,              // comma-separated product ids (favourites)
      made_in,          // 'saudi' | 'international'
      ships_to,         // ISO country code, e.g. 'AE'
      sort,             // price_asc | price_desc | lead_time | newest
      page = 1,
      limit = 12,
    } = req.query;
 
    // !inner on furniture_types so the group filter can apply to the embed.
    // shipping_policy_json is pulled only to resolve lead time; shapeForGrid
    // strips it before the response.
    let query = supabase
      .from('products')
      .select(
        `id, retailer_id, canvas_model_id, type_id, title, description,
         category, tags, base_price, affiliate_url, specs_json, lead_time_days,
         categories, certificates, patents, origin, origin_country, ships_to,
         price_unit, min_width_cm, max_width_cm, min_height_cm, max_height_cm, sqm_mode, min_area_m2, set_contents, min_order_qty, packaging, hs_code, currency, options, size_ranges, size_note,
         created_at,
         furniture_types!inner(id, name, shop_group, group_sort),
         retailers(id, name, logo_url, shipping_policy_json),
         product_variants(*)`,
        { count: 'exact' },
      )
      // Only listings an admin has approved are on sale.
      .eq('listing_status', 'approved');
 
    // A listing can sit under several groups; products.categories always
    // holds its type's group as well (see 20261106), so one test covers both.
    if (group && group !== 'All') {
      query = query.contains('categories', [String(group)]);
    }
    if (typeof ids === 'string' && ids) {
      const list = ids.split(',').map(s => s.trim()).filter(s => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 100);
      query = query.in('id', list.length ? list : ['00000000-0000-0000-0000-000000000000']);
    }
    if (made_in === 'saudi' || made_in === 'international') {
      query = query.eq('origin', made_in);
    }
    if (typeof ships_to === 'string' && /^[A-Za-z]{2}$/.test(ships_to)) {
      query = query.contains('ships_to', [ships_to.toUpperCase()]);
    }
    if (category && category !== 'All') {
      query = query.ilike('category', `%${category}%`);
    }
    if (type_id) {
      query = query.eq('type_id', String(type_id));
    }
    if (exclude_model) {
      query = query.neq('canvas_model_id', String(exclude_model));
    }
    if (retailer_id && retailer_id !== 'All') {
      query = query.eq('retailer_id', String(retailer_id));
    }
    if (search) {
      query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
    }
    if (min_price) {
      query = query.gte('base_price', Number(min_price));
    }
    if (max_price) {
      query = query.lte('base_price', Number(max_price));
    }
 
    if (sort === 'price_asc') {
      query = query.order('base_price', { ascending: true });
    } else if (sort === 'price_desc') {
      query = query.order('base_price', { ascending: false });
    } else if (sort === 'lead_time') {
      // NULLs sort last so products without a stated lead time don't claim to
      // be the fastest.
      query = query.order('lead_time_days', { ascending: true, nullsFirst: false });
    } else {
      query = query.order('created_at', { ascending: false });
    }
 
    const from = (Number(page) - 1) * Number(limit);
    query = query.range(from, from + Number(limit) - 1);
 
    const { data, count, error } = await query;
 
    if (error) {
      console.error('[marketplace] getProducts failed:', error);
      return res.status(500).json({ success: false, error: error.message });
    }
 
    let products = (data ?? []).map(shapeForGrid);
 
    // Stock filter runs after shaping — whether a product is buyable depends on
    // its variants, which a column filter can't see.
    if (String(in_stock) === 'true') {
      products = products.filter(p => p.in_stock);
    }
 
    return res.json({
      success: true,
      products,
      total: count ?? products.length,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (err: any) {
    console.error('[marketplace] getProducts threw:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const getProductById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
 
    const { data, error } = await supabase
      .from('products')
      .select(
        `id, retailer_id, canvas_model_id, type_id, title, description,
         category, tags, base_price, affiliate_url, specs_json, lead_time_days,
         categories, certificates, patents, origin, origin_country, ships_to,
         price_unit, min_width_cm, max_width_cm, min_height_cm, max_height_cm, sqm_mode, min_area_m2, set_contents, min_order_qty, packaging, hs_code, currency, options,
         created_at,
         furniture_types(id, name, shop_group, group_sort),
         retailers(id, name, logo_url, shipping_policy_json),
         product_variants(*),
         product_reviews(*)`,
      )
      .eq('id', id)
      .eq('listing_status', 'approved')
      .maybeSingle();
 
    if (error) {
      console.error('[marketplace] getProductById failed:', error);
      return res.status(500).json({ success: false, error: error.message });
    }
 
    if (!data) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
 
    return res.json({
      success: true,
      product: {
        ...shapeForGrid(data),
        // shapeForGrid is built for the grid and drops reviews. The detail page
        // is the only surface that wants them.
        product_reviews: (data as any).product_reviews ?? [],
      },
    });
  } catch (err: any) {
    console.error('[marketplace] getProductById threw:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const addProductReview = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { rating, comment } = req.body;
    const userId = (req as any).user?.id;
    const userName = (req as any).user?.email?.split('@')[0] || 'Verified Buyer';

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5' });
    }

    const { data, error } = await supabase
      .from('product_reviews')
      .insert({
        product_id: id,
        user_id: userId,
        user_name: userName,
        rating,
        comment
      })
      .select()
      .single();

    // A failed save used to answer "success" with a made-up review, so the
    // shopper thought it was posted when it wasn't.
    if (error) {
      return res.status(400).json({ success: false, message: 'Could not save your review. Please try again.' });
    }

    const { data: product } = await supabase.from('products').select('title, retailer_id').eq('id', id as string).maybeSingle();
    await notify(await vendorIdForRetailer(product?.retailer_id), {
      title: `New ${Number(rating)}★ review on ${product?.title ?? 'your product'}`,
      message: comment ? String(comment).slice(0, 300) : 'A shopper left a rating without a comment.',
      type: 'review', link: links.vendorProducts,
      zh: { title: `${product?.title ?? '您的商品'} 收到 ${Number(rating)}★ 新评价`, message: comment ? String(comment).slice(0, 300) : '买家只打了分，没有留言。' },
    });

    return res.json({ success: true, review: data });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const getCanvasProductLink = async (req: Request, res: Response) => {
  try {
    const { canvasModelId } = req.params;
    // A vendor listing placed from the canvas "Shop" tab is "shop:<productId>"
    // — the exact product, not a lookalike.
    const shopProductId = String(canvasModelId).startsWith('shop:') ? String(canvasModelId).slice(5) : null;
    if (shopProductId !== null && !UUID_RE.test(shopProductId)) return res.json({ success: true, products: [] });

    const { data, error } = await supabase
      .from('products')
      .select(
        `id, retailer_id, canvas_model_id, type_id, title, description,
         category, tags, base_price, affiliate_url, specs_json, lead_time_days,
         categories, certificates, patents, origin, origin_country, ships_to,
         price_unit, min_width_cm, max_width_cm, min_height_cm, max_height_cm, sqm_mode, min_area_m2, set_contents, min_order_qty, packaging, hs_code, currency, options,
         created_at,
         furniture_types(id, name, shop_group, group_sort),
         retailers(id, name, logo_url, shipping_policy_json),
         product_variants(*)`,
      )
      .eq(shopProductId ? 'id' : 'canvas_model_id', shopProductId ?? canvasModelId)
      .eq('listing_status', 'approved');
 
    if (error) {
      console.error('[canvas-link] query failed:', error);
      return res.status(500).json({ success: false, error: error.message });
    }
 
    // No match is an ordinary outcome — the catalogue has 43 models and no
    // vendor carries all of them. The client falls back to a type-level match,
    // which it can only do if we tell the truth here.
    return res.json({
      success: true,
      products: (data ?? []).map(shapeForGrid),
    });
  } catch (err: any) {
    console.error('[canvas-link] threw:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_SIZE = { w: 100, d: 80, h: 80 };

/** A variant's real size in cm, if the vendor gave a sensible one. */
function sizeOf(variants: any[]): { w: number; d: number; h: number } | null {
  for (const v of variants) {
    const d = v?.dimensions_cm;
    const w = Number(d?.width), dep = Number(d?.depth), h = Number(d?.height);
    if ([w, dep, h].every(n => Number.isFinite(n) && n > 0 && n <= 2000)) return { w, d: dep, h };
  }
  return null;
}

/**
 * GET /marketplace/canvas-items?search=   approved listings with a 3D model
 * GET /marketplace/canvas-items?ids=a,b   specific listings (rooms that contain them)
 *
 * What the canvas "Shop" tab drags into a room. By id it also returns listings
 * that have since gone off sale, so a saved room still shows what it contains.
 */
export const getCanvasItems = async (req: Request, res: Response) => {
  try {
    const ids = String(req.query.ids || '').split(',').map(s => s.trim()).filter(s => UUID_RE.test(s)).slice(0, 100);
    const search = String(req.query.search || '').trim().slice(0, 80).replace(/[%,()]/g, ' ');

    let q = supabase.from('products')
      .select(`id, title, category, type_id, tags, base_price, listing_status, specs_json, created_at,
               price_unit, min_width_cm, max_width_cm, min_height_cm, max_height_cm, sqm_mode, min_area_m2, set_contents, min_order_qty, packaging, hs_code, currency, options,
               retailers ( name ), product_variants ( id, price, images, dimensions_cm, is_active, stock_quantity )`)
      .not('specs_json->>model_url', 'is', null);
    if (ids.length) {
      q = q.in('id', ids);
    } else {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      q = q.eq('listing_status', 'approved').order('created_at', { ascending: false }).limit(limit);
      if (search) q = q.ilike('title', `%${search}%`);
    }
    const { data, error } = await q;
    if (error) return res.status(500).json({ success: false, error: error.message });

    const items = (data ?? []).map((p: any) => {
      const variants = (p.product_variants ?? []).filter((v: any) => v.is_active !== false);
      const prices = variants.map((v: any) => Number(v.price)).filter((n: number) => Number.isFinite(n));
      const photo = variants.flatMap((v: any) => v.images ?? [])
        .find((u: unknown) => typeof u === 'string' && /^https?:\/\//.test(u) && !u.includes('picsum.photos')) ?? null;
      const size = sizeOf(variants);
      // What "add to cart" buys: the cheapest variant in stock, else the cheapest.
      const inStock = variants.filter((v: any) => Number(v.stock_quantity) > 0);
      const pool = inStock.length ? inStock : variants;
      const buy = pool.reduce((best: any, v: any) => (!best || Number(v.price) < Number(best.price) ? v : best), null);
      return {
        product_id: p.id,
        title: p.title,
        vendor: p.retailers?.name ?? null,
        price: prices.length ? Math.min(...prices) : Number(p.base_price),
        photo,
        model_url: p.specs_json.model_url,
        size: size ?? DEFAULT_SIZE,
        size_known: Boolean(size),
        type_id: p.type_id,
        category: p.category,
        tags: p.tags ?? [],
        on_sale: p.listing_status === 'approved' && variants.length > 0,
        in_stock: inStock.length > 0,
        variant_id: buy?.id ?? null,
        variant_price: buy ? Number(buy.price) : null,
        // per-metre listings: price is per metre of width; the canvas prices
        // a stretched piece from these
        price_unit: priceUnitOf(p.price_unit),
        min_width_cm: p.min_width_cm ?? null,
        max_width_cm: p.max_width_cm ?? null,
        options: Array.isArray(p.options) ? p.options : [],
      };
    });
    return res.json({ success: true, items });
  } catch (err: any) {
    console.error('[canvas-items] threw:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
};

export const trackAffiliateClick = async (req: Request, res: Response) => {
  try {
    const { product_id, retailer_id, referrer } = req.query;
    const userId = (req as any).user?.id || null;

    const productId = String(product_id || '');
    if (!productId) {
      return res.status(400).json({ success: false, message: 'product_id is required' });
    }

    // Resolve the destination before logging. If the product is gone there is
    // nowhere to send the shopper, and recording a click for it is noise.
    const { data: product, error } = await supabase
      .from('products')
      .select('affiliate_url, retailer_id')
      .eq('id', productId)
      .maybeSingle();

    if (error) console.error('[affiliate] lookup failed:', error);

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    // Trust the product's own retailer over whatever the caller passed, so a
    // tampered query string can't attribute a click to someone else's payout.
    const { error: insertError } = await supabase.from('affiliate_clicks').insert({
      user_id: userId,
      product_id: productId,
      retailer_id: product.retailer_id ?? String(retailer_id || ''),
      referrer_page: String(referrer || 'marketplace'),
    });

    // Tracking must never block the shopper from reaching the retailer.
    if (insertError) console.error('[affiliate] click not recorded:', insertError);

    return res.json({
      success: true,
      target_url: product.affiliate_url || 'https://nooi.design',
    });
  } catch (err: any) {
    console.error('[affiliate] trackAffiliateClick threw:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const getFacets = async (_req: Request, res: Response) => {
  try {
    const [groupsRes, vendorsRes, priceRes, typesRes] = await Promise.all([
      // Approved listings only, counted under every group they're listed in.
      supabase.from('products').select('categories, origin, furniture_types(shop_group)').eq('listing_status', 'approved'),
      supabase.from('retailers').select('id, name, logo_url').order('name'),
      supabase.from('products').select('base_price').eq('listing_status', 'approved').order('base_price', { ascending: true }),
      supabase.from('furniture_types').select('shop_group, group_sort'),
    ]);
 
    if (groupsRes.error)  throw groupsRes.error;
    if (vendorsRes.error) throw vendorsRes.error;
    if (priceRes.error)   throw priceRes.error;
 
    const sortOf = new Map<string, number>();
    for (const t of typesRes.data ?? []) {
      if (t.shop_group && !sortOf.has(t.shop_group)) sortOf.set(t.shop_group, t.group_sort ?? 99);
    }
    const counts = new Map<string, { group: string; sort: number; count: number }>();
    const origins = { saudi: 0, international: 0 };
    const rows = groupsRes.data ?? [];
    for (const row of rows as any[]) {
      const own = row.furniture_types?.shop_group;
      const keys = new Set<string>(row.categories?.length ? row.categories : [own ?? 'Other']);
      for (const key of keys) {
        const existing = counts.get(key);
        if (existing) existing.count += 1;
        else counts.set(key, { group: key, sort: sortOf.get(key) ?? 99, count: 1 });
      }
      if (row.origin === 'saudi') origins.saudi += 1;
      else if (row.origin === 'international') origins.international += 1;
    }

    const groups = [...counts.values()].sort((a, b) => a.sort - b.sort);
    // "All" counts listings, not group memberships.
    const total = rows.length;
 
    const prices = (priceRes.data ?? []).map(r => Number(r.base_price));
 
    return res.json({
      success: true,
      // "All" first, matching the design's leading chip.
      groups: [{ group: 'All', sort: 0, count: total }, ...groups],
      vendors: vendorsRes.data ?? [],
      origins,
      price: {
        min: prices.length ? Math.floor(prices[0]) : 0,
        max: prices.length ? Math.ceil(prices[prices.length - 1]) : 0,
      },
    });
  } catch (err: any) {
    console.error('[marketplace] getFacets failed:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
};
