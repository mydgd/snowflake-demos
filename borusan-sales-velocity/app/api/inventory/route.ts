import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const SORTS = ['RISK', 'VEHICLE', 'CITY', 'DAYS', 'OVERDUE', 'PRICE', 'RATIO', 'SUGGESTED'] as const;
const STATUSES = ['ALL', 'OVERDUE', 'AT_RISK', 'ON_TRACK'] as const;
const FUELS = ['Benzin', 'Dizel', 'Hibrit / Elektrik'];
const PAGE_SIZE = 25;
const MAX_PAGE = 20_000;   // 500k rows, above the active inventory
type Sort = (typeof SORTS)[number];
type Status = (typeof STATUSES)[number];

/** Optional numeric filter: a finite number inside [lo, hi], else null (no bound). */
const num = (sp: URLSearchParams, key: string, lo: number, hi: number) => {
  const raw = sp.get(key);
  if (raw === null || raw === '') return null;
  const x = Number(raw);
  return Number.isFinite(x) && x >= lo && x <= hi ? x : null;
};

/**
 * GET /api/inventory?status=ALL&brand=BMW,MINI&city=&fuel=&sort=&dir=&daysMin=&daysMax=&overdueMin=&overdueMax=
 *   &priceMin=&priceMax=&ratioMin=&ratioMax=&yearMin=&yearMax=&kmMin=&kmMax=&page=1
 * All values are validated here and sent as bind parameters.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  // All rows are Borusan Next stock (any brand). `brand` is optional: one name or a comma-separated list (max 40).
  // Names that do not look like a brand (including LIKE wildcards) are dropped; none left means "all brands".
  const brands = (sp.get('brand') ?? '').split(',').map((b) => b.trim().toUpperCase())
    .filter((b) => /^[A-Z0-9 .-]{1,30}$/.test(b)).slice(0, 40);
  const brand = brands.length ? [...new Set(brands)].join(',') : null;
  // Sort, direction, status and fuel come from fixed allowlists; anything else falls back to the default.
  const sort = SORTS.includes(sp.get('sort') as Sort) ? (sp.get('sort') as Sort) : 'RISK';
  const dir = sp.get('dir') === 'ASC' ? 'ASC' : 'DESC';
  const status = STATUSES.includes(sp.get('status') as Status) ? (sp.get('status') as Status) : 'ALL';
  const fuel = FUELS.includes(sp.get('fuel') ?? '') ? sp.get('fuel') : null;
  const cityRaw = sp.get('city');
  const city = cityRaw && /^[\p{L} .-]{2,30}$/u.test(cityRaw) ? cityRaw : null;   // exact match in SQL
  const binds = [
    brand, sort, dir, status, city, fuel,
    num(sp, 'daysMin', 0, 10_000), num(sp, 'daysMax', 0, 10_000),
    num(sp, 'overdueMin', 0, 1_000), num(sp, 'overdueMax', 0, 1_000),
    num(sp, 'priceMin', 0, 1e9), num(sp, 'priceMax', 0, 1e9),
    num(sp, 'ratioMin', 0, 10), num(sp, 'ratioMax', 0, 10),
    num(sp, 'yearMin', 1990, 2100), num(sp, 'yearMax', 1990, 2100),
    num(sp, 'kmMin', 0, 1e7), num(sp, 'kmMax', 0, 1e7),
  ];
  const page = Math.floor(num(sp, 'page', 1, MAX_PAGE) ?? 1);
  binds.push((page - 1) * PAGE_SIZE);   // P_OFFSET
  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(
      `call ${DS}.AT_RISK_INVENTORY(?, ${PAGE_SIZE}, ${Array(binds.length - 1).fill('?').join(', ')})`,
      { binds },
    );
    return Response.json({
      total: rows.length ? n(rows[0].TOTAL_COUNT) ?? 0 : 0,
      page,
      pageSize: PAGE_SIZE,
      items: rows.map((r) => ({
        id: String(r.VEHICLE_ID),
        brand: String(r.BRAND),
        model: String(r.MODEL_NAME),
        fuel: String(r.FUEL),
        year: n(r.MODEL_YEAR),
        city: String(r.LOCATION),
        km: n(r.MILEAGE_KM),
        daysListed: n(r.DAYS_IN_LISTING),
        expectedDays: n(r.PRED_MEDIAN_DAYS_TO_SALE),
        overdue: n(r.OVERDUE_RATIO),
        price: n(r.LIST_PRICE),
        market: n(r.MARKET_PRICE),
        ratio: n(r.PRICE_TO_MARKET_RATIO),
        priceChanges: n(r.PRICE_CHANGE_COUNT),
        suggested: n(r.SUGGESTED_PRICE),
        painted: n(r.PAINTED_PART_COUNT),
        lokal: n(r.LOKAL_BOYALI_PART_COUNT),
        degisen: n(r.DEGISEN_PART_COUNT),
        damage: n(r.TOTAL_DAMAGE),
      })),
    });
  } catch (e) {
    return errorResponse('inventory', e);
  }
}
