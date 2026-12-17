import { errorResponse } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const ID = /^V\d{6,12}$/;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** POST /api/vehicle/V022101338/price { price, p7?, days? } -> sets the list price (50-150% of market) and logs it. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID.test(id)) return Response.json({ error: 'Invalid vehicle id' }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const price = num(body.price);
  if (price === null || price < 50_000 || price > 100_000_000) return Response.json({ error: 'Invalid price' }, { status: 400 });
  const p7 = num(body.p7), days = num(body.days);
  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(`call ${DS}.SET_LISTING_PRICE(?, ?, ?, ?)`, {
      binds: [id, Math.round(price), p7 === null ? null : Math.min(Math.max(p7, 0), 1), days === null ? null : Math.max(days, 0)],
    });
    const raw = rows[0] ? Object.values(rows[0])[0] : null;
    const res = (typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}) as Record<string, unknown>;
    if (res.error === 'not_found') return Response.json({ error: 'Vehicle not found' }, { status: 404 });
    if (res.error === 'out_of_range') return Response.json({ error: 'Price must be 50–150% of market' }, { status: 400 });
    return Response.json({ id, oldPrice: res.old_price, newPrice: res.new_price });
  } catch (e) {
    return errorResponse('vehicle-price', e);
  }
}
