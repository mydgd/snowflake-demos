/**
 * Live factory feed.
 *   POST /api/live  — generates a fresh batch of IoT telemetry + quality checks (SP_STREAM_MFG_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };
const S = 'DEMO.MANUFACTURING';

async function feed() {
  const [totals, perMinute, recent, quality, alerts] = await Promise.all([
    rows(`WITH last AS (SELECT MAX(EVENT_TS) ts FROM ${S}.LIVE_MACHINE_TELEMETRY)
          SELECT COALESCE(SUM(t.PARTS_COUNT),0) parts,
            COUNT_IF(t.EVENT_TS = last.ts AND t.STATUS = 'RUNNING') running, COUNT_IF(t.EVENT_TS = last.ts) machines,
            COUNT_IF(t.EVENT_TS = last.ts AND t.ALERT IS NOT NULL) open_alerts,
            ROUND(AVG(IFF(t.EVENT_TS = last.ts, t.VIBRATION_MM_S, NULL)),2) avg_vib,
            (SELECT COUNT(*) FROM ${S}.LIVE_QUALITY_CHECKS) checks,
            (SELECT DIV0(COUNT_IF(RESULT='PASS'), COUNT(*)) FROM ${S}.LIVE_QUALITY_CHECKS) fpy,
            TO_CHAR(last.ts,'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM ${S}.LIVE_MACHINE_TELEMETRY t CROSS JOIN last GROUP BY last.ts`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',EVENT_TS),'HH24:MI') minute, SUM(PARTS_COUNT) parts, ROUND(MAX(VIBRATION_MM_S),2) max_vib
          FROM ${S}.LIVE_MACHINE_TELEMETRY WHERE EVENT_TS >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT t.DEVICE_ID device_id, e.EQKTX equipment, p.ORT01 city, t.TEMPERATURE_C temp, t.VIBRATION_MM_S vib, t.POWER_KW kw,
            t.STATUS status, t.ALERT alert, TO_CHAR(t.EVENT_TS,'HH24:MI:SS') ts
          FROM ${S}.LIVE_MACHINE_TELEMETRY t JOIN ${S}.SAP_EQUI e ON e.EQUNR = t.EQUNR JOIN ${S}.SAP_T001W p ON p.WERKS = t.WERKS
          WHERE t.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_MACHINE_TELEMETRY)
          ORDER BY IFF(t.ALERT IS NOT NULL,0,1), t.VIBRATION_MM_S DESC LIMIT 12`),
    rows(`SELECT q.CHECK_ID check_id, TO_CHAR(q.EVENT_TS,'HH24:MI:SS') ts, c.KTEXT line_name, q.MATNR matnr, q.MEASURED_VALUE measured, q.RESULT result
          FROM ${S}.LIVE_QUALITY_CHECKS q JOIN ${S}.SAP_CRHD c ON c.LINE_ID = q.LINE_ID ORDER BY q.EVENT_TS DESC LIMIT 8`),
    rows(`SELECT z.WERKS werks, p.ORT01 city, z.ZONE_ID zone_id, pz.ZONE_NAME zone_name, z.ALERT alert, TO_CHAR(z.EVENT_TS,'HH24:MI:SS') ts
          FROM ${S}.LIVE_ZONE_STATUS z JOIN ${S}.SAP_T001W p ON p.WERKS = z.WERKS
          JOIN ${S}.PLANT_ZONES pz ON pz.WERKS = z.WERKS AND pz.ZONE_ID = z.ZONE_ID
          WHERE z.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_ZONE_STATUS) AND z.ALERT IS NOT NULL
          ORDER BY IFF(z.ALERT ILIKE 'Line stop%',0,IFF(z.ALERT ILIKE 'Overheat%',1,IFF(z.ALERT ILIKE 'Vibration%',2,3))), p.ORT01 LIMIT 12`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, quality, alerts, serverTime: new Date().toISOString() };
}

export async function GET() {
  try {
    return Response.json(await feed());
  } catch (e) {
    return errorResponse(e, 'live');
  }
}

export async function POST() {
  try {
    const now = Date.now();
    let generated = false;
    if (!g.tickInFlight && (!g.lastTick || now - g.lastTick >= MIN_TICK_MS)) {
      g.lastTick = now;
      g.tickInFlight = true;
      generated = true;
      // 10–25 in-line quality checks per tick plus one IoT reading per machine. The batch runs in
      // the background so the response isn't held up; its rows show on the next poll.
      const n = 10 + Math.floor(Math.random() * 16);
      snowflake
        .query('CALL DEMO.MANUFACTURING.SP_STREAM_MFG_EVENTS(?)', { binds: [n] } as never)
        .catch((e) => console.error('stream batch error:', e))
        .finally(() => {
          g.tickInFlight = false;
        });
    }
    return Response.json({ ...(await feed()), generated });
  } catch (e) {
    return errorResponse(e, 'live tick');
  }
}
