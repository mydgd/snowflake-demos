/**
 * GET /api/kpis — Ops Overview numbers as of the replay clock.
 * OTP = operated flights within 15 min of schedule / operated flights (cancellations excluded).
 * Mishandling rate = (MISHANDLED + SHORT_CONNECT) / departing pax operated * 1,000.
 */
import { errorResponse, getClock, n, nn, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const CLK = `clk AS (SELECT SIM_TS AS T, DATE(SIM_TS) AS D FROM DEMO.AIRPORT.REPLAY_CLOCK)`;

export async function GET() {
  try {
    const clock = await getClock();
    const [flights, prior, bags, mbr, queue, hourly, causes, conflicts, atRisk] = await Promise.all([
      q(`WITH ${CLK}
         SELECT COUNT(*) AS SCHEDULED,
           COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL) AS OPERATED,
           COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL AND f.DELAY_MIN < 15) AS ON_TIME,
           COUNT_IF(f.IS_CANCELLED) AS CANCELLED,
           COUNT_IF(f.STATUS IN ('TAXI_OUT','TAKEOFF','APPROACH','TAXI_IN')) AS MOVING,
           COUNT_IF(f.STATUS = 'DELAYED') AS DELAYED_PENDING,
           ROUND(AVG(IFF(f.ACTUAL_BLOCK_TS IS NOT NULL, GREATEST(f.DELAY_MIN, 0), NULL)), 1) AS AVG_DELAY
         FROM DEMO.AIRPORT.FLIGHTS f, clk WHERE f.FLIGHT_DATE = clk.D`),
      q(`WITH ${CLK}
         SELECT ROUND(100 * COUNT_IF(DELAY_MIN < 15) / NULLIF(COUNT(*), 0), 1) AS OTP_7D,
           ROUND(1000 * (SELECT COUNT(*) FROM DEMO.AIRPORT.BAG_EXCEPTIONS e, clk
                         WHERE e.EXCEPTION_TYPE IN ('MISHANDLED','SHORT_CONNECT')
                           AND DATE(e.EXCEPTION_TS) BETWEEN DATEADD(day, -7, clk.D) AND DATEADD(day, -1, clk.D))
             / NULLIF(SUM(IFF(DIRECTION = 'DEP', PAX_COUNT, 0)), 0), 2) AS MBR_7D
         FROM DEMO.AIRPORT.FLIGHTS f, clk
         WHERE f.FLIGHT_DATE BETWEEN DATEADD(day, -7, clk.D) AND DATEADD(day, -1, clk.D) AND f.ACTUAL_BLOCK_TS IS NOT NULL`),
      q(`WITH ${CLK}, last AS (
           SELECT s.BAG_TAG, s.EVENT_TYPE, s.EVENT_TS FROM DEMO.AIRPORT.BAG_SCAN_EVENTS s, clk
           WHERE s.EVENT_TS >= clk.D AND s.EVENT_TS <= clk.T
           QUALIFY ROW_NUMBER() OVER (PARTITION BY s.BAG_TAG ORDER BY s.EVENT_TS DESC) = 1)
         SELECT COUNT_IF(EVENT_TYPE NOT IN ('LOADED','RECLAIM')) AS IN_SYSTEM,
                COUNT(*) AS SEEN_TODAY,
                COUNT_IF(EVENT_TYPE = 'LOADED') AS LOADED,
                COUNT_IF(EVENT_TYPE = 'RECLAIM') AS DELIVERED
         FROM last`),
      q(`WITH ${CLK}
         SELECT (SELECT COUNT(*) FROM DEMO.AIRPORT.BAG_EXCEPTIONS e, clk
                 WHERE e.EXCEPTION_TYPE IN ('MISHANDLED','SHORT_CONNECT') AND e.EXCEPTION_TS >= clk.D AND e.EXCEPTION_TS <= clk.T) AS MISHANDLED,
                (SELECT SUM(PAX_COUNT) FROM DEMO.AIRPORT.FLIGHTS f, clk
                 WHERE f.FLIGHT_DATE = clk.D AND f.DIRECTION = 'DEP' AND f.ACTUAL_BLOCK_TS IS NOT NULL) AS DEP_PAX`),
      q(`WITH ${CLK}
         SELECT p.CHECKPOINT_ID, p.CHECKPOINT_TYPE, p.QUEUE_LENGTH, p.WAIT_MIN, p.OPEN_LANES
         FROM DEMO.AIRPORT.PAX_FLOW p, clk
         WHERE p.BUCKET_TS = (SELECT MAX(BUCKET_TS) FROM DEMO.AIRPORT.PAX_FLOW, clk WHERE BUCKET_TS <= clk.T)
         ORDER BY p.CHECKPOINT_ID`),
      q(`WITH ${CLK}, h AS (SELECT HR FROM DEMO.AIRPORT.HOURS WHERE HR BETWEEN 5 AND 23),
         fl AS (
           SELECT HOUR(f.SCHED_TS) AS HR, COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL) AS OPERATED,
             COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL AND f.DELAY_MIN < 15) AS ON_TIME, COUNT(*) AS SCHEDULED
           FROM DEMO.AIRPORT.FLIGHTS f, clk WHERE f.FLIGHT_DATE = clk.D GROUP BY 1),
         base AS (
           SELECT HOUR(f.SCHED_TS) AS HR, ROUND(100 * COUNT_IF(f.DELAY_MIN < 15) / NULLIF(COUNT(*), 0), 1) AS OTP_7D
           FROM DEMO.AIRPORT.FLIGHTS f, clk
           WHERE f.FLIGHT_DATE BETWEEN DATEADD(day, -7, clk.D) AND DATEADD(day, -1, clk.D) AND f.ACTUAL_BLOCK_TS IS NOT NULL GROUP BY 1),
         ex AS (
           SELECT HOUR(e.EXCEPTION_TS) AS HR, COUNT(*) AS MISHANDLED FROM DEMO.AIRPORT.BAG_EXCEPTIONS e, clk
           WHERE e.EXCEPTION_TYPE IN ('MISHANDLED','SHORT_CONNECT') AND e.EXCEPTION_TS >= clk.D AND e.EXCEPTION_TS <= clk.T GROUP BY 1),
         qu AS (
           SELECT HOUR(p.BUCKET_TS) AS HR, ROUND(AVG(p.WAIT_MIN), 1) AS SEC_WAIT FROM DEMO.AIRPORT.PAX_FLOW p, clk
           WHERE p.CHECKPOINT_TYPE = 'SECURITY' AND p.BUCKET_TS >= clk.D AND p.BUCKET_TS <= clk.T GROUP BY 1)
         SELECT h.HR, COALESCE(fl.SCHEDULED, 0) AS SCHEDULED, COALESCE(fl.OPERATED, 0) AS OPERATED,
           IFF(COALESCE(fl.OPERATED, 0) = 0, NULL, ROUND(100 * fl.ON_TIME / fl.OPERATED, 1)) AS OTP,
           base.OTP_7D, COALESCE(ex.MISHANDLED, 0) AS MISHANDLED, qu.SEC_WAIT
         FROM h LEFT JOIN fl ON fl.HR = h.HR LEFT JOIN base ON base.HR = h.HR
         LEFT JOIN ex ON ex.HR = h.HR LEFT JOIN qu ON qu.HR = h.HR ORDER BY h.HR`),
      q(`WITH ${CLK}
         SELECT d.CATEGORY, COUNT(*) AS FLIGHTS, ROUND(AVG(f.DELAY_MIN), 0) AS AVG_DELAY
         FROM DEMO.AIRPORT.FLIGHTS f JOIN DEMO.AIRPORT.DELAY_CODES d ON d.DELAY_CODE = f.DELAY_CODE, clk
         WHERE f.FLIGHT_DATE = clk.D AND f.ACTUAL_BLOCK_TS IS NOT NULL AND f.DELAY_MIN >= 15
         GROUP BY 1 ORDER BY 2 DESC`),
      q(`WITH ${CLK}, o AS (
           SELECT f.GATE_ID,
             IFF(f.DIRECTION = 'DEP', DATEADD(minute, -45, f.EST_TS), f.EST_TS) AS OCC_FROM,
             IFF(f.DIRECTION = 'DEP', f.EST_TS, DATEADD(minute, 30, f.EST_TS)) AS OCC_TO
           FROM DEMO.AIRPORT.FLIGHTS f, clk WHERE f.FLIGHT_DATE = clk.D AND NOT f.IS_CANCELLED)
         SELECT COUNT(*) AS GATES_IN_CONFLICT FROM (
           SELECT o.GATE_ID FROM o, clk WHERE o.OCC_FROM <= clk.T AND o.OCC_TO > clk.T GROUP BY 1 HAVING COUNT(*) > 1)`),
      q(`SELECT COUNT_IF(RISK_LEVEL = 'HIGH') AS HIGH, COUNT_IF(RISK_LEVEL = 'MEDIUM') AS MEDIUM FROM DEMO.AIRPORT.V_AT_RISK_BAGS`),
    ]);

    const f = flights[0];
    const operated = n(f.OPERATED);
    const depPax = n(mbr[0].DEP_PAX);
    const security = queue.filter((r) => r.CHECKPOINT_TYPE === 'SECURITY');
    return Response.json({
      clock,
      flights: {
        scheduled: n(f.SCHEDULED),
        operated,
        onTime: n(f.ON_TIME),
        cancelled: n(f.CANCELLED),
        moving: n(f.MOVING),
        delayedPending: n(f.DELAYED_PENDING),
        avgDelay: nn(f.AVG_DELAY),
        otp: operated ? Math.round((1000 * n(f.ON_TIME)) / operated) / 10 : null,
        otp7d: nn(prior[0].OTP_7D),
      },
      bags: {
        inSystem: n(bags[0].IN_SYSTEM),
        seenToday: n(bags[0].SEEN_TODAY),
        loaded: n(bags[0].LOADED),
        delivered: n(bags[0].DELIVERED),
        mishandled: n(mbr[0].MISHANDLED),
        depPax,
        mbr: depPax ? Math.round((100000 * n(mbr[0].MISHANDLED)) / depPax) / 100 : null,
        mbr7d: nn(prior[0].MBR_7D),
        atRiskHigh: n(atRisk[0].HIGH),
        atRiskMedium: n(atRisk[0].MEDIUM),
      },
      queues: queue.map((r) => ({
        id: r.CHECKPOINT_ID,
        type: r.CHECKPOINT_TYPE,
        length: n(r.QUEUE_LENGTH),
        wait: n(r.WAIT_MIN),
        lanes: n(r.OPEN_LANES),
      })),
      avgSecurityWait: security.length ? Math.round((10 * security.reduce((s, r) => s + n(r.WAIT_MIN), 0)) / security.length) / 10 : null,
      gateConflicts: n(conflicts[0].GATES_IN_CONFLICT),
      hourly: hourly.map((r) => ({
        hour: n(r.HR),
        scheduled: n(r.SCHEDULED),
        operated: n(r.OPERATED),
        otp: nn(r.OTP),
        otp7d: nn(r.OTP_7D),
        mishandled: n(r.MISHANDLED),
        secWait: nn(r.SEC_WAIT),
      })),
      delayCauses: causes.map((r) => ({ category: r.CATEGORY, flights: n(r.FLIGHTS), avgDelay: n(r.AVG_DELAY) })),
    });
  } catch (e) {
    return errorResponse(e, 'kpis');
  }
}
