/**
 * Live patient-flow feed.
 *   POST /api/live  — generates a fresh batch of patient events + zone sensor snapshots (SP_STREAM_HC_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };
const S = 'DEMO.HEALTHCARE';

async function feed() {
  const [totals, perMinute, recent, alerts, byType, beds] = await Promise.all([
    rows(`SELECT COUNT(*) events, COUNT_IF(EVENT_TYPE='ED Arrival') arrivals, COUNT_IF(EVENT_TYPE='Admission') admissions,
            COUNT_IF(EVENT_TYPE='Discharge') discharges, COUNT_IF(EVENT_TYPE='Transfer') transfers,
            COUNT_IF(EVENT_TYPE='ED Arrival' AND ACUITY_LEVEL<=2) critical_arrivals,
            COUNT_IF(ARRIVAL_MODE='Ambulance') ambulances, COALESCE(SUM(EST_REVENUE_TRY),0) revenue,
            TO_CHAR(MAX(EVENT_TS),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM ${S}.LIVE_PATIENT_EVENTS`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',EVENT_TS),'HH24:MI') minute, COUNT_IF(EVENT_TYPE='ED Arrival') arrivals,
            COUNT_IF(EVENT_TYPE='Admission') admissions, COUNT_IF(EVENT_TYPE='Discharge') discharges
          FROM ${S}.LIVE_PATIENT_EVENTS WHERE EVENT_TS >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT e.EVENT_ID event_id, TO_CHAR(e.EVENT_TS,'HH24:MI:SS') ts, e.EVENT_TYPE event, h.CITY hospital, d.DEPT_NAME dept,
            e.ACUITY_LEVEL acuity, e.ARRIVAL_MODE mode, e.EST_REVENUE_TRY revenue
          FROM ${S}.LIVE_PATIENT_EVENTS e JOIN ${S}.HOSPITALS h ON h.HOSPITAL_ID=e.HOSPITAL_ID JOIN ${S}.DEPARTMENTS d ON d.DEPT_ID=e.DEPT_ID
          ORDER BY e.EVENT_TS DESC LIMIT 14`),
    rows(`SELECT s.HOSPITAL_ID hospital_id, h.CITY hospital, s.ZONE_ID zone_id, z.ZONE_NAME zone, s.OCCUPANCY_PCT occ, s.WAIT_MIN wait_min,
            s.SUPPLY_FILL_PCT fill, s.ALERT alert, TO_CHAR(s.EVENT_TS,'HH24:MI:SS') ts
          FROM ${S}.LIVE_ZONE_SENSORS s JOIN ${S}.HOSPITALS h ON h.HOSPITAL_ID=s.HOSPITAL_ID
          JOIN ${S}.HOSPITAL_ZONES z ON z.HOSPITAL_ID=s.HOSPITAL_ID AND z.ZONE_ID=s.ZONE_ID
          WHERE s.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_ZONE_SENSORS) AND s.ALERT IS NOT NULL
          ORDER BY CASE s.ALERT WHEN 'ICU near capacity' THEN 0 WHEN 'ED wait breach (>4h)' THEN 1 ELSE 2 END, s.OCCUPANCY_PCT DESC LIMIT 12`),
    rows(`SELECT EVENT_TYPE event, COUNT(*) n FROM ${S}.LIVE_PATIENT_EVENTS
          WHERE EVENT_TS >= DATEADD(minute,-15,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT SUM(OCCUPIED_BEDS) occupied, SUM(BED_CAPACITY+OVERFLOW_BEDS_OPEN) capacity,
            DIV0(SUM(IFF(DEPT_ID=2,OCCUPIED_BEDS,0)), SUM(IFF(DEPT_ID=2,BED_CAPACITY+OVERFLOW_BEDS_OPEN,0))) icu_occ,
            SUM(GREATEST(0,BED_CAPACITY+OVERFLOW_BEDS_OPEN-OCCUPIED_BEDS)) available
          FROM ${S}.BED_STATE`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, alerts, byType, beds: beds[0] ?? null, serverTime: new Date().toISOString() };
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
      // 15–40 patient events per tick plus one sensor snapshot per hospital zone. The batch runs in
      // the background so the response isn't held up; its rows show on the next poll.
      const n = 15 + Math.floor(Math.random() * 26);
      snowflake
        .query('CALL DEMO.HEALTHCARE.SP_STREAM_HC_EVENTS(?)', { binds: [n] } as never)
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
