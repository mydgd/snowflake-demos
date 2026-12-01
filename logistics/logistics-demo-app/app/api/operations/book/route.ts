/**
 * Book extra linehaul trucks for the selected lanes.
 * POST /api/operations/book  { lanes: number[] }
 * Truck counts and costs come from LINEHAUL_PLAN on the server, never from the client.
 * Repeat bookings for a lane within 7 days are skipped, so double clicks are safe.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { lanes?: number[] };
    const lanes = (body.lanes ?? []).map((l) => Math.trunc(Number(l))).filter((l) => Number.isFinite(l)).slice(0, 40);
    if (!lanes.length) return Response.json({ error: 'No lanes selected' }, { status: 400 });
    const values = lanes.map(() => '(?)').join(',');
    await snowflake.query(
      `INSERT INTO DEMO.LOGISTICS.LINEHAUL_BOOKINGS (lane_id, action_type, trucks, est_cost_eur)
       SELECT p.lane_id, 'Extra linehaul', p.extra_trucks_needed, p.est_cost_eur
       FROM DEMO.LOGISTICS.LINEHAUL_PLAN p JOIN (SELECT column1 lid FROM VALUES ${values}) v ON v.lid = p.lane_id
       WHERE p.extra_trucks_needed > 0 AND NOT EXISTS (
         SELECT 1 FROM DEMO.LOGISTICS.LINEHAUL_BOOKINGS b WHERE b.lane_id = p.lane_id
           AND b.created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
      { binds: lanes } as never,
    );
    const summary = await rows(
      `SELECT COUNT(*) n, COALESCE(SUM(trucks),0) trucks, COALESCE(SUM(est_cost_eur),0) cost
       FROM DEMO.LOGISTICS.LINEHAUL_BOOKINGS WHERE created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
    );
    return Response.json({ ok: true, requested: lanes.length, bookings: summary[0] });
  } catch (e) {
    return errorResponse(e, 'booking');
  }
}
