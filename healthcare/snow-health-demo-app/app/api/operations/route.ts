/** Operations data: bed grid, supply status, 180-day supply history, forecast-driven action queues and the action log. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';

export async function GET() {
  try {
    const [beds, supplyStatus, supplyCats, history, capacityQueue, supplyQueue, actions] = await Promise.all([
      rows(`SELECT HOSPITAL_ID hospital_id, CITY city, DEPT_ID dept_id, DEPT_NAME dept, BED_CAPACITY capacity, OVERFLOW_BEDS_OPEN overflow,
              OCCUPIED_BEDS occupied, AVAILABLE_BEDS available, OCCUPANCY_RATE occupancy, NURSES_ON_SHIFT nurses, NURSE_GAP nurse_gap,
              PATIENTS_PER_NURSE ppn, CAPACITY_STATUS status
            FROM ${S}.V_BED_STATUS ORDER BY HOSPITAL_ID, DEPT_ID`),
      rows(`SELECT SUPPLY_STATUS status, COUNT(*) n, SUM(INVENTORY_VALUE_TRY) value FROM ${S}.V_SUPPLY_STATUS GROUP BY 1`),
      rows(`SELECT SUPPLY_CATEGORY category, COUNT_IF(SUPPLY_STATUS IN ('Out of Stock','Critical')) shortages,
              SUM(IFF(SUPPLY_STATUS IN ('Out of Stock','Critical','Reorder'),SUGGESTED_ORDER_COST_TRY,0)) order_cost, SUM(INVENTORY_VALUE_TRY) value
            FROM ${S}.V_SUPPLY_STATUS GROUP BY 1 ORDER BY order_cost DESC`),
      rows(`SELECT TO_CHAR(DATE_DAY,'YYYY-MM-DD') d, SUM(INVENTORY_VALUE_TRY) value, SUM(SHORTAGE_ITEMS) shortages
            FROM ${S}.SUPPLY_HISTORY GROUP BY 1 ORDER BY 1`),
      rows(`SELECT p.HOSPITAL_ID hospital_id, p.CITY city, p.DEPT_ID dept_id, p.DEPT_NAME dept, p.BED_CAPACITY capacity, p.OCCUPIED_BEDS occupied,
              p.CURRENT_OCCUPANCY current_occ, p.PROJECTED_OCCUPANCY projected_occ, p.PEAK_OCCUPIED_BEDS_P95 peak_beds,
              p.RECOMMENDED_OVERFLOW_BEDS overflow_beds, p.RECOMMENDED_EXTRA_NURSES extra_nurses, p.PRIORITY priority,
              EXISTS (SELECT 1 FROM ${S}.HC_ACTIONS a WHERE a.HOSPITAL_ID=p.HOSPITAL_ID AND a.DEPT_ID=p.DEPT_ID
                      AND a.ACTION_TYPE IN ('Open overflow beds','Call in nurses') AND a.CREATED_AT >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) actioned
            FROM ${S}.CAPACITY_PLAN p WHERE p.PRIORITY IN ('URGENT','SOON') AND (p.RECOMMENDED_OVERFLOW_BEDS > 0 OR p.RECOMMENDED_EXTRA_NURSES > 0)
            ORDER BY IFF(p.PRIORITY='URGENT',0,1), p.PROJECTED_OCCUPANCY DESC LIMIT 30`),
      rows(`SELECT s.HOSPITAL_ID hospital_id, s.HOSPITAL_NAME hospital, s.SUPPLY_ID supply_id, s.SUPPLY_NAME supply, s.SUPPLY_CATEGORY category,
              s.SUPPLIER supplier, s.ON_HAND_UNITS on_hand, s.ON_ORDER_UNITS on_order, s.DAYS_OF_SUPPLY dos, s.LEAD_TIME_DAYS lead,
              s.SUPPLY_STATUS status, s.SUGGESTED_ORDER_QTY qty, s.SUGGESTED_ORDER_COST_TRY cost,
              EXISTS (SELECT 1 FROM ${S}.HC_ACTIONS a WHERE a.HOSPITAL_ID=s.HOSPITAL_ID AND a.SUPPLY_ID=s.SUPPLY_ID
                      AND a.ACTION_TYPE='Supply order' AND a.CREATED_AT >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) actioned
            FROM ${S}.V_SUPPLY_STATUS s WHERE s.SUPPLY_STATUS IN ('Out of Stock','Critical','Reorder') AND s.SUGGESTED_ORDER_QTY > 0
            ORDER BY CASE s.SUPPLY_STATUS WHEN 'Out of Stock' THEN 0 WHEN 'Critical' THEN 1 ELSE 2 END, s.DAYS_OF_SUPPLY LIMIT 30`),
      rows(`SELECT a.ACTION_ID id, TO_CHAR(a.CREATED_AT,'YYYY-MM-DD HH24:MI') ts, a.ACTION_TYPE type, h.CITY city, d.DEPT_NAME dept, s.SUPPLY_NAME supply,
              a.QUANTITY qty, a.EST_COST_TRY cost, a.STATUS status
            FROM ${S}.HC_ACTIONS a JOIN ${S}.HOSPITALS h ON h.HOSPITAL_ID=a.HOSPITAL_ID
            LEFT JOIN ${S}.DEPARTMENTS d ON d.DEPT_ID=a.DEPT_ID LEFT JOIN ${S}.SUPPLIES s ON s.SUPPLY_ID=a.SUPPLY_ID
            ORDER BY a.CREATED_AT DESC LIMIT 20`),
    ]);
    return Response.json({ beds, supplyStatus, supplyCats, history, capacityQueue, supplyQueue, actions });
  } catch (e) {
    return errorResponse(e, 'operations');
  }
}
