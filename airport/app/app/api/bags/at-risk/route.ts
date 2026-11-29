/** GET /api/bags/at-risk — live transfer bags likely to miss their outbound (DEMO.AIRPORT.V_AT_RISK_BAGS). */
import { errorResponse, n, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const TS = (c: string) => `TO_CHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS')`;

export async function GET() {
  try {
    const rows = await q(
      `SELECT BAG_TAG, PRIORITY, INBOUND_FLIGHT, INBOUND_STATUS, OUTBOUND_FLIGHT, DESTINATION, ${TS('OUTBOUND_EST')} AS OUTBOUND_EST,
         OUTBOUND_GATE, LAST_EVENT, LAST_ZONE, MINUTES_TO_DEPARTURE, SLACK_MIN, RISK_LEVEL
       FROM DEMO.AIRPORT.V_AT_RISK_BAGS
       WHERE RISK_LEVEL IN ('HIGH', 'MEDIUM')
       ORDER BY SLACK_MIN, PRIORITY LIMIT 60`,
    );
    return Response.json(
      rows.map((r) => ({
        tag: r.BAG_TAG,
        priority: r.PRIORITY,
        inbound: r.INBOUND_FLIGHT,
        inboundStatus: r.INBOUND_STATUS,
        outbound: r.OUTBOUND_FLIGHT,
        destination: r.DESTINATION,
        outboundEst: r.OUTBOUND_EST,
        outboundGate: r.OUTBOUND_GATE,
        lastEvent: r.LAST_EVENT,
        lastZone: r.LAST_ZONE,
        minutesToDeparture: n(r.MINUTES_TO_DEPARTURE),
        slack: n(r.SLACK_MIN),
        risk: r.RISK_LEVEL,
      })),
    );
  } catch (e) {
    return errorResponse(e, 'at-risk');
  }
}
