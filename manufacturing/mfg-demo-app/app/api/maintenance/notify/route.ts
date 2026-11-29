/**
 * Raise SAP PM maintenance notifications (QMEL type M2) for selected machines.
 * POST /api/maintenance/notify  { equnrs: string[] }
 * Priority and text come from V_MACHINE_HEALTH on the server, never from the client.
 * A machine already notified in the last 7 days is skipped, so double clicks are safe.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { equnrs?: string[] };
    const ids = (body.equnrs ?? []).map(String).filter((s) => /^\d{8}$/.test(s)).slice(0, 48);
    if (!ids.length) return Response.json({ error: 'No machines selected' }, { status: 400 });
    const values = ids.map(() => '(?)').join(',');
    await snowflake.query(
      `INSERT INTO ${S}.PM_NOTIFICATIONS (EQUNR, WERKS, PRIORITY, QMTXT)
       SELECT h.EQUNR, h.PLANT_CODE,
         CASE h.RISK_LEVEL WHEN 'Critical' THEN '1-Very high' WHEN 'Warning' THEN '2-High' ELSE '3-Medium' END,
         LEFT(h.RECOMMENDED_ACTION || ' | IoT ' || h.DEVICE_ID || ': vibration ' || h.VIB_RECENT_MM_S || ' mm/s, temperature ' || h.TEMP_RECENT_C || ' C, health ' || h.HEALTH_SCORE, 240)
       FROM ${S}.V_MACHINE_HEALTH h JOIN (SELECT column1 id FROM VALUES ${values}) v ON v.id = h.EQUNR
       WHERE NOT EXISTS (SELECT 1 FROM ${S}.PM_NOTIFICATIONS n WHERE n.EQUNR = h.EQUNR AND n.CREATED_AT > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
      { binds: ids } as never,
    );
    const summary = await rows(`SELECT COUNT(*) n FROM ${S}.PM_NOTIFICATIONS WHERE CREATED_AT > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`);
    return Response.json({ ok: true, requested: ids.length, open: summary[0]?.n ?? 0 });
  } catch (e) {
    return errorResponse(e, 'pm notification');
  }
}
