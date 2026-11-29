/** Latest live IoT reading for one machine (drives the 3D explorer hotspots). Falls back to the recent IoT baseline when LIVE is off. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET(req: Request) {
  try {
    const raw = new URL(req.url).searchParams.get('eq') ?? '';
    const eq = /^\d{1,2}$/.test(raw) ? Number(raw) : 5;
    const r = await rows(
      `SELECT h.EQUIPMENT_ID equipment_id, COALESCE(t.TEMPERATURE_C, h.TEMP_RECENT_C) temp, COALESCE(t.VIBRATION_MM_S, h.VIB_RECENT_MM_S) vib,
         COALESCE(t.POWER_KW, h.POWER_RECENT_KW) kw, COALESCE(t.STATUS, 'RUNNING') status, t.ALERT alert, TO_CHAR(t.EVENT_TS,'HH24:MI:SS') ts,
         t.EVENT_TS IS NOT NULL is_live
       FROM ${S}.V_MACHINE_HEALTH h
       LEFT JOIN (SELECT * FROM ${S}.LIVE_MACHINE_TELEMETRY WHERE EQUIPMENT_ID = ? QUALIFY ROW_NUMBER() OVER (ORDER BY EVENT_TS DESC) = 1) t ON t.EQUIPMENT_ID = h.EQUIPMENT_ID
       WHERE h.EQUIPMENT_ID = ?`,
      [eq, eq],
    );
    return Response.json(r[0] ?? null);
  } catch (e) {
    return errorResponse(e, 'predictive live');
  }
}
