/** GET /api/bag/:tag — a bag's revealed scan journey, its flights and exceptions. */
import { bool, errorResponse, n, nn, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

const TS = (c: string) => `TO_CHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS')`;

export async function GET(_req: Request, { params }: { params: Promise<{ tag: string }> }) {
  try {
    const tag = (await params).tag.trim();
    if (!/^\d{6,12}$/.test(tag)) return Response.json({ error: 'Bag tags are 11 digits, e.g. 03963395628' }, { status: 400 });
    const [bag, scans, exceptions] = await Promise.all([
      q(
        `SELECT b.BAG_TAG, b.BAG_TYPE, b.IS_TRANSFER, b.PRIORITY, b.WEIGHT_KG, b.CONNECT_MIN,
           fi.FLIGHT_ID AS IN_ID, fi.FLIGHT_NO AS IN_NO, fi.ORIGIN AS IN_FROM, ${TS('fi.EST_TS')} AS IN_EST, fi.GATE_ID AS IN_GATE, fi.STATUS AS IN_STATUS,
           fo.FLIGHT_ID AS OUT_ID, fo.FLIGHT_NO AS OUT_NO, fo.DESTINATION AS OUT_TO, ${TS('fo.EST_TS')} AS OUT_EST, fo.GATE_ID AS OUT_GATE, fo.STATUS AS OUT_STATUS
         FROM DEMO.AIRPORT.BAGS b
         LEFT JOIN DEMO.AIRPORT.FLIGHTS fi ON fi.FLIGHT_ID = b.INBOUND_FLIGHT_ID
         LEFT JOIN DEMO.AIRPORT.FLIGHTS fo ON fo.FLIGHT_ID = b.OUTBOUND_FLIGHT_ID
         WHERE b.BAG_TAG = ?`,
        [tag],
      ),
      q(
        `SELECT s.EVENT_TYPE, s.ZONE_ID, COALESCE(z.ZONE_NAME, 'Gate ' || s.ZONE_ID) AS ZONE_NAME, ${TS('s.EVENT_TS')} AS TS
         FROM DEMO.AIRPORT.BAG_SCAN_EVENTS s LEFT JOIN DEMO.AIRPORT.BAGGAGE_ZONES z ON z.ZONE_ID = s.ZONE_ID
         WHERE s.BAG_TAG = ? ORDER BY s.EVENT_TS`,
        [tag],
      ),
      q(
        `SELECT EXCEPTION_TYPE, STATUS, ${TS('EXCEPTION_TS')} AS TS, NOTES, REBOOKED_FLIGHT_ID
         FROM DEMO.AIRPORT.BAG_EXCEPTIONS WHERE BAG_TAG = ? ORDER BY EXCEPTION_TS`,
        [tag],
      ),
    ]);
    const b = bag[0];
    if (!b) return Response.json({ error: `No bag with tag ${tag}` }, { status: 404 });
    return Response.json({
      tag: b.BAG_TAG,
      type: b.BAG_TYPE,
      transfer: bool(b.IS_TRANSFER),
      priority: b.PRIORITY,
      weight: n(b.WEIGHT_KG),
      connectMin: nn(b.CONNECT_MIN),
      inbound: b.IN_ID ? { id: b.IN_ID, no: b.IN_NO, from: b.IN_FROM, est: b.IN_EST, gate: b.IN_GATE, status: b.IN_STATUS } : null,
      outbound: b.OUT_ID ? { id: b.OUT_ID, no: b.OUT_NO, to: b.OUT_TO, est: b.OUT_EST, gate: b.OUT_GATE, status: b.OUT_STATUS } : null,
      scans: scans.map((s) => ({ type: s.EVENT_TYPE, zone: s.ZONE_ID, zoneName: s.ZONE_NAME, ts: s.TS })),
      exceptions: exceptions.map((e) => ({ type: e.EXCEPTION_TYPE, status: e.STATUS, ts: e.TS, notes: e.NOTES })),
    });
  } catch (e) {
    return errorResponse(e, 'bag');
  }
}
