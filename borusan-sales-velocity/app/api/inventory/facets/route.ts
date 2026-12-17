import { errorResponse } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

/** GET /api/inventory/facets -> brands, cities, fuels and [min, max] slider bounds over all active listings. */
export async function GET() {
  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(`call ${DS}.ACTIVE_LISTING_FACETS()`);
    const raw = rows[0] ? Object.values(rows[0])[0] : null;
    const d = (typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}) as Record<string, unknown>;
    const pair = (v: unknown): [number, number] => {
      const a = Array.isArray(v) ? v.map(Number) : [];
      return [Number.isFinite(a[0]) ? a[0] : 0, Number.isFinite(a[1]) ? a[1] : 0];
    };
    return Response.json({
      brands: ((d.brands as string[] | undefined) ?? []).slice().sort((a, b) => a.localeCompare(b, 'tr')),
      cities: ((d.cities as string[] | undefined) ?? []).slice().sort((a, b) => a.localeCompare(b, 'tr')),
      fuels: (d.fuels as string[] | undefined) ?? [],
      total: Number(d.total) || 0,
      days: pair(d.days), overdue: pair(d.overdue), price: pair(d.price),
      ratio: pair(d.ratio), year: pair(d.year), km: pair(d.km),
    });
  } catch (e) {
    return errorResponse('inventory-facets', e);
  }
}
