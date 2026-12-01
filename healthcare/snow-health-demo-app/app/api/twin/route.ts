/** Digital twin of one hospital. GET /api/twin?hospital=N — zones with the latest sensor snapshot, 30-minute replay, beds, supplies, events. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';

export async function GET(req: Request) {
  try {
    const n = Math.trunc(Number(new URL(req.url).searchParams.get('hospital')));
    const h = n >= 1 && n <= 8 ? n : 1;
    const [hospitals, zones, history, supplies, recent, live, plan] = await Promise.all([
      rows(`SELECT HOSPITAL_ID id, HOSPITAL_NAME name, CITY city, REGION region, TIER tier FROM ${S}.HOSPITALS ORDER BY 1`),
      rows(`SELECT z.ZONE_ID zone_id, z.ZONE_NAME zone_name, z.ZONE_TYPE zone_type, z.DEPT_ID dept_id, d.DEPT_NAME dept, z.X x, z.Y y, z.W w, z.H h,
              s.OCCUPANCY_PCT occ, s.PATIENTS patients, s.WAITING waiting, s.WAIT_MIN wait_min, s.SUPPLY_FILL_PCT fill, s.ALERT alert,
              TO_CHAR(s.EVENT_TS,'HH24:MI:SS') ts, b.BED_CAPACITY capacity, b.OVERFLOW_BEDS_OPEN overflow, b.OCCUPIED_BEDS occupied,
              b.NURSES_ON_SHIFT nurses, b.NURSE_GAP nurse_gap, p.PROJECTED_OCCUPANCY projected, p.PRIORITY priority
            FROM ${S}.HOSPITAL_ZONES z
            LEFT JOIN ${S}.DEPARTMENTS d ON d.DEPT_ID=z.DEPT_ID
            LEFT JOIN ${S}.V_BED_STATUS b ON b.HOSPITAL_ID=z.HOSPITAL_ID AND b.DEPT_ID=z.DEPT_ID
            LEFT JOIN ${S}.CAPACITY_PLAN p ON p.HOSPITAL_ID=z.HOSPITAL_ID AND p.DEPT_ID=z.DEPT_ID
            LEFT JOIN ${S}.LIVE_ZONE_SENSORS s ON s.HOSPITAL_ID=z.HOSPITAL_ID AND s.ZONE_ID=z.ZONE_ID
              AND s.EVENT_TS=(SELECT MAX(EVENT_TS) FROM ${S}.LIVE_ZONE_SENSORS WHERE HOSPITAL_ID=?)
            WHERE z.HOSPITAL_ID=? ORDER BY z.ZONE_ID`, [h, h]),
      rows(`SELECT TO_CHAR(EVENT_TS,'HH24:MI:SS') ts, ZONE_ID zone_id, OCCUPANCY_PCT occ, PATIENTS patients, WAITING waiting, WAIT_MIN wait_min,
              SUPPLY_FILL_PCT fill, ALERT alert
            FROM ${S}.LIVE_ZONE_SENSORS WHERE HOSPITAL_ID=? ORDER BY EVENT_TS`, [h]),
      rows(`SELECT SUPPLY_NAME supply, SUPPLY_CATEGORY category, ON_HAND_UNITS on_hand, ON_ORDER_UNITS on_order, DAYS_OF_SUPPLY dos, SUPPLY_STATUS status
            FROM ${S}.V_SUPPLY_STATUS WHERE HOSPITAL_ID=? AND SUPPLY_STATUS IN ('Out of Stock','Critical','Reorder')
            ORDER BY CASE SUPPLY_STATUS WHEN 'Out of Stock' THEN 0 WHEN 'Critical' THEN 1 ELSE 2 END, DAYS_OF_SUPPLY LIMIT 6`, [h]),
      rows(`SELECT e.EVENT_ID event_id, TO_CHAR(e.EVENT_TS,'HH24:MI:SS') ts, e.EVENT_TYPE event, d.DEPT_NAME dept, e.ACUITY_LEVEL acuity, e.ARRIVAL_MODE mode
            FROM ${S}.LIVE_PATIENT_EVENTS e JOIN ${S}.DEPARTMENTS d ON d.DEPT_ID=e.DEPT_ID WHERE e.HOSPITAL_ID=? ORDER BY e.EVENT_TS DESC LIMIT 10`, [h]),
      rows(`SELECT COUNT_IF(EVENT_TYPE='ED Arrival') arrivals, COUNT_IF(EVENT_TYPE='Admission') admissions, COUNT_IF(EVENT_TYPE='Discharge') discharges,
              COUNT_IF(ARRIVAL_MODE='Ambulance') ambulances FROM ${S}.LIVE_PATIENT_EVENTS WHERE HOSPITAL_ID=?`, [h]),
      rows(`SELECT SUM(OCCUPIED_BEDS) occupied, SUM(BED_CAPACITY+OVERFLOW_BEDS_OPEN) capacity, SUM(NURSES_ON_SHIFT) nurses, SUM(GREATEST(0,NURSE_GAP)) gap
            FROM ${S}.V_BED_STATUS WHERE HOSPITAL_ID=?`, [h]),
    ]);
    return Response.json({ hospital: h, hospitals, zones, history, supplies, recent, live: live[0] ?? null, beds: plan[0] ?? null });
  } catch (e) {
    return errorResponse(e, 'twin');
  }
}
