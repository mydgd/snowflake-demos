/** GET /api/flights — today's departures and arrivals with live (replay) status. */
import { bool, errorResponse, n, nn, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const TS = (c: string) => `TO_CHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS')`;

export async function GET() {
  try {
    const rows = await q(
      `WITH clk AS (SELECT SIM_TS AS T, DATE(SIM_TS) AS D FROM DEMO.AIRPORT.REPLAY_CLOCK)
       SELECT f.FLIGHT_ID, f.FLIGHT_NO, f.AIRLINE_CODE, a.AIRLINE_NAME, f.DIRECTION, f.OTHER_AIRPORT, f.AIRCRAFT_TYPE,
         f.TERMINAL, f.GATE_ID, f.RUNWAY_ID, f.PAX_COUNT, f.STATUS, f.DELAY_CODE, dc.CATEGORY AS DELAY_CATEGORY, f.IS_CANCELLED,
         ${TS('f.SCHED_TS')} AS SCHED, ${TS('f.EST_TS')} AS EST, ${TS('f.ACTUAL_BLOCK_TS')} AS ACTUAL,
         IFF(f.ACTUAL_BLOCK_TS IS NOT NULL, f.DELAY_MIN, DATEDIFF(minute, f.SCHED_TS, f.EST_TS)) AS DELAY
       FROM DEMO.AIRPORT.FLIGHTS f
       JOIN DEMO.AIRPORT.AIRLINES a ON a.AIRLINE_CODE = f.AIRLINE_CODE
       LEFT JOIN DEMO.AIRPORT.DELAY_CODES dc ON dc.DELAY_CODE = f.DELAY_CODE AND (f.ACTUAL_BLOCK_TS IS NOT NULL OR DATEDIFF(minute, f.SCHED_TS, f.EST_TS) >= 15), clk
       WHERE f.FLIGHT_DATE = clk.D
       ORDER BY f.SCHED_TS, f.FLIGHT_NO`,
    );
    return Response.json(
      rows.map((r) => ({
        id: r.FLIGHT_ID,
        no: r.FLIGHT_NO,
        airline: r.AIRLINE_CODE,
        airlineName: r.AIRLINE_NAME,
        dir: r.DIRECTION,
        other: r.OTHER_AIRPORT,
        type: r.AIRCRAFT_TYPE,
        terminal: r.TERMINAL,
        gate: r.GATE_ID,
        runway: r.RUNWAY_ID,
        pax: n(r.PAX_COUNT),
        status: r.STATUS,
        delayCode: r.DELAY_CODE,
        delayCategory: r.DELAY_CATEGORY,
        cancelled: bool(r.IS_CANCELLED),
        sched: r.SCHED,
        est: r.EST,
        actual: r.ACTUAL,
        delay: nn(r.DELAY),
      })),
    );
  } catch (e) {
    return errorResponse(e, 'flights');
  }
}
