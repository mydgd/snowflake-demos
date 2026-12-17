import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const ID = /^V\d{6,12}$/;
type Obj = Record<string, unknown>;

/** GET /api/vehicle/V022101338 -> facts + inspection, daily price history and similar recent sales. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID.test(id)) return Response.json({ error: 'Invalid vehicle id' }, { status: 400 });
  try {
    const { rows } = await snowflake.query<Obj>(`call ${DS}.VEHICLE_DETAIL(?)`, { binds: [id] });
    const raw = rows[0] ? Object.values(rows[0])[0] : null;
    if (!raw) return Response.json({ error: 'Vehicle not found' }, { status: 404 });
    const d = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { vehicle: Obj; price_history: Obj[] | null; similar: Obj };
    const v = d.vehicle;
    const s = d.similar ?? {};
    return Response.json({
      vehicle: {
        id: String(v.VEHICLE_ID),
        brand: String(v.BRAND),
        model: String(v.MODEL_NAME),
        fuel: String(v.FUEL),
        segment: String(v.SEGMENT),
        year: n(v.MODEL_YEAR),
        city: String(v.LOCATION),
        km: n(v.MILEAGE_KM),
        damage: n(v.TOTAL_DAMAGE),
        damageBand: v.DAMAGE_BAND == null ? null : String(v.DAMAGE_BAND),
        painted: n(v.PAINTED_PART_COUNT),
        lokal: n(v.LOKAL_BOYALI_PART_COUNT),
        degisen: n(v.DEGISEN_PART_COUNT),
        listingDate: String(v.LISTING_DATE),
        daysListed: n(v.DAYS_IN_LISTING),
        expectedDays: n(v.PRED_MEDIAN_DAYS_TO_SALE),
        p7AtListing: n(v.PRED_SOLD_7D_AT_LISTING),
        price: n(v.LIST_PRICE),
        market: n(v.MARKET_PRICE),
        ratio: n(v.PRICE_TO_MARKET_RATIO),
        priceChanges: n(v.PRICE_CHANGE_COUNT),
        cumPriceChangePct: n(v.CUM_PRICE_CHANGE_PCT),
        suggested: n(v.SUGGESTED_PRICE),
        inspection: (v.INSPECTION_JSON ?? {}) as Record<string, string>,
      },
      priceHistory: (d.price_history ?? []).map((h) => ({ d: String(h.d), price: n(h.price), market: n(h.market) })),
      similar: {
        windowDays: n(s.window_days),
        n: n(s.n) ?? 0,
        medianPrice: n(s.median_price),
        medianRatio: n(s.median_ratio),
        medianDays: n(s.median_days),
        sales: ((s.sales as Obj[] | undefined) ?? []).map((x) => ({
          id: String(x.id), year: n(x.year), km: n(x.km), damage: n(x.damage), city: String(x.city),
          date: String(x.date), price: n(x.price), ratio: n(x.ratio), days: n(x.days),
          channel: x.channel == null ? null : String(x.channel),
        })),
      },
    });
  } catch (e) {
    return errorResponse('vehicle', e);
  }
}
