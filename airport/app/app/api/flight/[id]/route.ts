/**
 * GET /api/flight/:id — one flight with its turnaround timeline (events after the replay
 * clock are returned as planned, not done), baggage progress and gate assignment history.
 */
import { bool, errorResponse, n, nn, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const TS = (c: string) => `TO_CHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS')`;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const [flight, events, bags, assignments] = await Promise.all([
      q(
        `SELECT f.FLIGHT_ID, f.FLIGHT_NO, f.AIRLINE_CODE, a.AIRLINE_NAME, f.DIRECTION, f.ORIGIN, f.DESTINATION, f.AIRCRAFT_TYPE,
           t.TYPE_NAME, f.BODY, f.TERMINAL, f.PIER, f.GATE_ID, f.RUNWAY_ID, r.DESIGNATOR, f.PAX_COUNT, f.STATUS, f.DELAY_CODE,
           dc.CATEGORY AS DELAY_CATEGORY, dc.DESCRIPTION AS DELAY_DESCRIPTION, f.IS_CANCELLED,
           ${TS('f.SCHED_TS')} AS SCHED, ${TS('f.EST_TS')} AS EST, ${TS('f.ACTUAL_BLOCK_TS')} AS ACTUAL,
           IFF(f.ACTUAL_BLOCK_TS IS NOT NULL, f.DELAY_MIN, DATEDIFF(minute, f.SCHED_TS, f.EST_TS)) AS DELAY
         FROM DEMO.AIRPORT.FLIGHTS f
         JOIN DEMO.AIRPORT.AIRLINES a ON a.AIRLINE_CODE = f.AIRLINE_CODE
         JOIN DEMO.AIRPORT.AIRCRAFT_TYPES t ON t.TYPE_CODE = f.AIRCRAFT_TYPE
         JOIN DEMO.AIRPORT.RUNWAYS r ON r.RUNWAY_ID = f.RUNWAY_ID
         LEFT JOIN DEMO.AIRPORT.DELAY_CODES dc ON dc.DELAY_CODE = f.DELAY_CODE
         WHERE f.FLIGHT_ID = ?`,
        [id],
      ),
      q(
        `SELECT e.EVENT_TYPE, ${TS('e.EVENT_TS')} AS TS, e.SEQ_NO, e.EVENT_TS <= c.SIM_TS AS DONE
         FROM DEMO.AIRPORT.TURNAROUND_EVENTS e, DEMO.AIRPORT.REPLAY_CLOCK c
         WHERE e.FLIGHT_ID = ? ORDER BY e.SEQ_NO`,
        [id],
      ),
      q(
        `WITH b AS (SELECT * FROM DEMO.AIRPORT.BAGS WHERE OUTBOUND_FLIGHT_ID = ? OR (INBOUND_FLIGHT_ID = ? AND BAG_TYPE = 'ARRIVAL')),
         s AS (SELECT s.BAG_TAG, s.EVENT_TYPE FROM DEMO.AIRPORT.BAG_SCAN_EVENTS s JOIN b ON b.BAG_TAG = s.BAG_TAG)
         SELECT (SELECT COUNT(*) FROM b) AS TOTAL,
           (SELECT COUNT_IF(IS_TRANSFER) FROM b) AS TRANSFER,
           (SELECT COUNT(DISTINCT BAG_TAG) FROM s) AS SCANNED,
           (SELECT COUNT(DISTINCT BAG_TAG) FROM s WHERE EVENT_TYPE IN ('LOADED', 'RECLAIM')) AS COMPLETE,
           (SELECT COUNT(*) FROM DEMO.AIRPORT.BAG_EXCEPTIONS e WHERE e.FLIGHT_ID = ?) AS EXCEPTIONS`,
        [id, id, id],
      ),
      q(
        `SELECT GATE_ID, ASSIGNED_BY, ${TS('ASSIGNED_AT')} AS ASSIGNED_AT, IS_CURRENT
         FROM DEMO.AIRPORT.GATE_ASSIGNMENTS WHERE FLIGHT_ID = ? ORDER BY ASSIGNED_AT`,
        [id],
      ),
    ]);
    const f = flight[0];
    if (!f) return Response.json({ error: 'Flight not found' }, { status: 404 });
    return Response.json({
      id: f.FLIGHT_ID,
      no: f.FLIGHT_NO,
      airline: f.AIRLINE_CODE,
      airlineName: f.AIRLINE_NAME,
      dir: f.DIRECTION,
      origin: f.ORIGIN,
      destination: f.DESTINATION,
      type: f.AIRCRAFT_TYPE,
      typeName: f.TYPE_NAME,
      body: f.BODY,
      terminal: f.TERMINAL,
      pier: f.PIER,
      gate: f.GATE_ID,
      runway: f.DESIGNATOR,
      pax: n(f.PAX_COUNT),
      status: f.STATUS,
      delayCode: f.DELAY_CODE,
      delayCategory: f.DELAY_CATEGORY,
      delayDescription: f.DELAY_DESCRIPTION,
      sched: f.SCHED,
      est: f.EST,
      actual: f.ACTUAL,
      delay: nn(f.DELAY),
      events: events.map((e) => ({ type: e.EVENT_TYPE, ts: e.TS, done: bool(e.DONE) })),
      bags: {
        total: n(bags[0].TOTAL),
        transfer: n(bags[0].TRANSFER),
        scanned: n(bags[0].SCANNED),
        complete: n(bags[0].COMPLETE),
        exceptions: n(bags[0].EXCEPTIONS),
      },
      assignments: assignments.map((a) => ({
        gate: a.GATE_ID,
        by: a.ASSIGNED_BY,
        at: a.ASSIGNED_AT,
        current: bool(a.IS_CURRENT),
      })),
    });
  } catch (e) {
    return errorResponse(e, 'flight');
  }
}
