import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const x = Math.round(Number(v));
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt;
};
const str = (v: unknown, max = 60) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** POST { brand, model, fuel, year, km, price?, painted?, lokal?, degisen?, damage?, city? } */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const brand = str(body.brand), model = str(body.model), fuel = str(body.fuel);
  if (!brand || !model || !fuel) return Response.json({ error: 'brand, model and fuel are required' }, { status: 400 });
  const price = body.price === null || body.price === undefined || body.price === '' ? null : int(body.price, 50_000, 100_000_000, 0);

  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(
      `call ${DS}.SCORE_LISTING(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      {
        binds: [
          brand, model, fuel,
          int(body.year, 2000, 2026, 2021), int(body.km, 0, 1_000_000, 50_000), price,
          int(body.painted, 0, 13, 0), int(body.lokal, 0, 13, 0), int(body.degisen, 0, 13, 0),
          int(body.damage, 0, 5_000_000, 0), str(body.city) || 'İstanbul',
        ],
      },
    );
    if (!rows.length) return Response.json({ notFound: true });
    const map = (r: Record<string, unknown>) => ({
      price: n(r.PRICE_TRY),
      ratio: n(r.PRICE_TO_MARKET_RATIO),
      p7: n(r.P_SOLD_WITHIN_7D),
      days: n(r.PRED_MEDIAN_DAYS_TO_SALE),
      recommended: r.IS_RECOMMENDED === true || r.IS_RECOMMENDED === 'true',
    });
    const asking = rows.find((r) => r.SCENARIO === 'ASKING')!;
    const sweep = rows.filter((r) => r.SCENARIO === 'SWEEP').map(map);
    return Response.json({
      vehicle: { brand: asking.BRAND, model: asking.MODEL_NAME, fuel: asking.FUEL, segment: asking.SEGMENT },
      marketPrice: n(asking.MARKET_PRICE_TRY),
      activeListings: n(asking.MODEL_ACTIVE_LISTINGS),
      asking: map(asking),
      recommended: sweep.find((s) => s.recommended) ?? null,
      sweep,
    });
  } catch (e) {
    return errorResponse('score', e);
  }
}
