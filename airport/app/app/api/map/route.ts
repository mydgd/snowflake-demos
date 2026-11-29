/**
 * GET /api/map?t=YYYY-MM-DDTHH:MI — airport state at time t (defaults to the replay clock,
 * clamped so the slider can never reveal the future).
 *  - flights: today's flights whose gate window or runway movement is near t, with status at t
 *  - zones:   bags whose latest scan (<= t) sits in each baggage zone (backlog heat)
 *  - flows:   zone-to-zone bag transitions in the 15 minutes before t (animated overlay)
 *  - queues:  latest check-in / security queue bucket at or before t
 */
import { clampToClock, errorResponse, getClock, n, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const P = `p AS (SELECT TO_TIMESTAMP_NTZ(?) AS T, DATE(TO_TIMESTAMP_NTZ(?)) AS D)`;
const TS = (c: string) => `TO_CHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS')`;

export async function GET(req: Request) {
  try {
    const clock = await getClock();
    const t = clampToClock(new URL(req.url).searchParams.get('t'), clock.simTs);
    const b = [t, t];

    const [flights, zones, flows, queues, age] = await Promise.all([
      q(
        `WITH ${P}, f AS (
           SELECT f.*, IFF(f.DIRECTION = 'DEP', DATEADD(minute, -45, f.EST_TS), f.EST_TS) AS OCC_FROM,
                  IFF(f.DIRECTION = 'DEP', f.EST_TS, DATEADD(minute, 30, f.EST_TS)) AS OCC_TO
           FROM DEMO.AIRPORT.FLIGHTS f, p WHERE f.FLIGHT_DATE = p.D AND NOT f.IS_CANCELLED)
         SELECT f.FLIGHT_ID, f.FLIGHT_NO, f.AIRLINE_CODE, a.AIRLINE_NAME, f.DIRECTION, f.OTHER_AIRPORT, f.AIRCRAFT_TYPE, f.BODY,
           f.GATE_ID, f.RUNWAY_ID, f.PAX_COUNT, f.DELAY_CODE,
           ${TS('f.SCHED_TS')} AS SCHED, ${TS('f.EST_TS')} AS EST,
           ${TS('f.PLAN_BLOCK_TS')} AS BLK, ${TS('f.PLAN_RUNWAY_TS')} AS RWY,
           ${TS('f.OCC_FROM')} AS OCC_FROM, ${TS('f.OCC_TO')} AS OCC_TO,
           DATEDIFF(minute, f.SCHED_TS, f.EST_TS) AS EST_DELAY,
           DEMO.AIRPORT.STATUS_AT(f.DIRECTION, f.IS_CANCELLED, f.SCHED_TS, f.EST_TS, f.PLAN_BLOCK_TS, f.PLAN_RUNWAY_TS, p.T) AS STATUS
         FROM f JOIN DEMO.AIRPORT.AIRLINES a ON a.AIRLINE_CODE = f.AIRLINE_CODE, p
         WHERE (f.OCC_FROM <= DATEADD(minute, 240, p.T) AND f.OCC_TO > DATEADD(minute, -10, p.T))
            OR (f.DIRECTION = 'DEP' AND p.T >= f.PLAN_BLOCK_TS AND p.T < DATEADD(minute, 3, f.PLAN_RUNWAY_TS))
            OR (f.DIRECTION = 'ARR' AND p.T >= DATEADD(minute, -16, f.PLAN_RUNWAY_TS) AND p.T < f.PLAN_BLOCK_TS)
         ORDER BY f.OCC_FROM`,
        b,
      ),
      q(
        `WITH ${P}, last AS (
           SELECT s.BAG_TAG, s.EVENT_TYPE, s.ZONE_ID, s.EVENT_TS
           FROM DEMO.AIRPORT.BAG_SCAN_EVENTS s, p
           WHERE s.EVENT_TS >= DATEADD(hour, -4, p.T) AND s.EVENT_TS <= p.T
           QUALIFY ROW_NUMBER() OVER (PARTITION BY s.BAG_TAG ORDER BY s.EVENT_TS DESC) = 1)
         SELECT IFF(z.ZONE_ID IS NULL, 'APRON', l.ZONE_ID) AS ZONE_ID, COUNT(*) AS BAGS
         FROM last l LEFT JOIN DEMO.AIRPORT.BAGGAGE_ZONES z ON z.ZONE_ID = l.ZONE_ID, p
         WHERE (l.EVENT_TYPE NOT IN ('LOADED', 'RECLAIM') AND l.EVENT_TS >= DATEADD(minute, -90, p.T))
            OR (l.EVENT_TYPE = 'RECLAIM' AND l.EVENT_TS >= DATEADD(minute, -12, p.T))
         GROUP BY 1`,
        b,
      ),
      q(
        `WITH ${P}, s AS (
           SELECT s.BAG_TAG, s.ZONE_ID, s.EVENT_TS,
             LAG(s.ZONE_ID) OVER (PARTITION BY s.BAG_TAG ORDER BY s.EVENT_TS) AS PREV_ZONE
           FROM DEMO.AIRPORT.BAG_SCAN_EVENTS s, p
           WHERE s.EVENT_TS >= DATEADD(hour, -4, p.T) AND s.EVENT_TS <= p.T)
         SELECT COALESCE('PIER_' || gp.PIER, s.PREV_ZONE) AS SRC, COALESCE('PIER_' || gz.PIER, s.ZONE_ID) AS DST, COUNT(*) AS BAGS
         FROM s LEFT JOIN DEMO.AIRPORT.GATES gp ON gp.GATE_ID = s.PREV_ZONE
                LEFT JOIN DEMO.AIRPORT.GATES gz ON gz.GATE_ID = s.ZONE_ID, p
         WHERE s.PREV_ZONE IS NOT NULL AND s.EVENT_TS > DATEADD(minute, -15, p.T)
         GROUP BY 1, 2 HAVING COUNT(*) >= 3 ORDER BY 3 DESC`,
        b,
      ),
      q(
        `WITH ${P}
         SELECT x.CHECKPOINT_ID, x.CHECKPOINT_TYPE, x.TERMINAL, x.QUEUE_LENGTH, x.WAIT_MIN, x.OPEN_LANES
         FROM DEMO.AIRPORT.PAX_FLOW x, p
         WHERE x.BUCKET_TS = (SELECT MAX(BUCKET_TS) FROM DEMO.AIRPORT.PAX_FLOW, p WHERE BUCKET_TS <= p.T)`,
        b,
      ),
      q(`SELECT DATEDIFF(second, LAST_TICK, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AS AGE FROM DEMO.AIRPORT.REPLAY_CLOCK`),
    ]);

    return Response.json({
      t,
      clock,
      live: t === clock.simTs,
      tickAgeSec: n(age[0]?.AGE),
      flights: flights.map((r) => ({
        id: r.FLIGHT_ID,
        no: r.FLIGHT_NO,
        airline: r.AIRLINE_CODE,
        airlineName: r.AIRLINE_NAME,
        dir: r.DIRECTION,
        other: r.OTHER_AIRPORT,
        type: r.AIRCRAFT_TYPE,
        body: r.BODY,
        gate: r.GATE_ID,
        runway: r.RUNWAY_ID,
        pax: n(r.PAX_COUNT),
        delayCode: r.DELAY_CODE,
        sched: r.SCHED,
        est: r.EST,
        blk: r.BLK,
        rwy: r.RWY,
        occFrom: r.OCC_FROM,
        occTo: r.OCC_TO,
        estDelay: n(r.EST_DELAY),
        status: r.STATUS,
      })),
      zones: Object.fromEntries(zones.map((r) => [r.ZONE_ID as string, n(r.BAGS)])),
      flows: flows.map((r) => ({ src: r.SRC, dst: r.DST, bags: n(r.BAGS) })),
      queues: queues.map((r) => ({
        id: r.CHECKPOINT_ID,
        type: r.CHECKPOINT_TYPE,
        terminal: r.TERMINAL,
        length: n(r.QUEUE_LENGTH),
        wait: n(r.WAIT_MIN),
        lanes: n(r.OPEN_LANES),
      })),
    });
  } catch (e) {
    return errorResponse(e, 'map');
  }
}
