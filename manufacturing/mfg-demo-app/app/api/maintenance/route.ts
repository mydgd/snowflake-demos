/** Maintenance & supply: IoT machine health + SAP PM history, forecast-driven action plan, raw material status, notifications. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET() {
  try {
    const [machines, plan, stock, stockStatus, vib, notifications, breakdowns] = await Promise.all([
      rows(`SELECT h.EQUIPMENT_ID equipment_id, h.EQUNR equnr, h.EQUIPMENT_NAME equipment_name, h.EQUIPMENT_TYPE equipment_type, h.MANUFACTURER manufacturer,
              h.PLANT_CODE plant_code, h.PLANT_NAME plant_name, h.LINE_NAME line_name, h.DEVICE_ID device_id, h.HEALTH_SCORE health, h.RISK_LEVEL risk_level,
              h.VIB_RECENT_MM_S vib, h.VIB_BASELINE_MM_S vib_base, h.TEMP_RECENT_C temp, h.TEMP_LIMIT_C temp_limit, h.FAILURE_PROB_7D failure_prob,
              TO_CHAR(h.LAST_PM_DATE,'YYYY-MM-DD') last_pm, TO_CHAR(h.NEXT_PM_DATE,'YYYY-MM-DD') next_pm, h.DAYS_SINCE_PM days_since_pm,
              h.BREAKDOWNS_90D breakdowns_90d, h.BREAKDOWN_COST_365D breakdown_cost, h.RECOMMENDED_ACTION action,
              EXISTS (SELECT 1 FROM ${S}.PM_NOTIFICATIONS n WHERE n.EQUNR = h.EQUNR AND n.CREATED_AT > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) notified
            FROM ${S}.V_MACHINE_HEALTH h ORDER BY h.HEALTH_SCORE, h.EQUIPMENT_ID`),
      rows(`SELECT LINE_ID line_id, LINE_NAME line_name, PLANT_CODE plant_code, LINE_TYPE line_type, FORECAST_30D_QTY forecast_30d, CAPACITY_30D_QTY capacity_30d,
              UTILIZATION utilization, CAPACITY_GAP_QTY gap, EXTRA_SHIFTS_NEEDED extra_shifts, MIN_MACHINE_HEALTH min_health, WORST_MACHINE worst_machine,
              RECOMMENDED_ACTION action, PRIORITY priority, OEE_14D oee_14d
            FROM ${S}.PRODUCTION_ACTION_PLAN ORDER BY DECODE(PRIORITY,'URGENT',0,'SOON',1,2), UTILIZATION DESC`),
      rows(`SELECT PLANT_CODE plant_code, PLANT_NAME plant_name, MATERIAL material, MATERIAL_NAME material_name, VENDOR vendor, LEAD_TIME_DAYS lead_time,
              ON_HAND_QTY on_hand, ON_ORDER_QTY on_order, DAYS_OF_COVER cover, STOCK_STATUS status, SUGGESTED_ORDER_QTY suggested, VALUE_AT_RISK at_risk
            FROM ${S}.V_RAW_MATERIAL_STATUS WHERE STOCK_STATUS IN ('Out of Stock','Critical','Reorder')
            ORDER BY DECODE(STOCK_STATUS,'Out of Stock',0,'Critical',1,2), VALUE_AT_RISK DESC LIMIT 20`),
      rows(`SELECT STOCK_STATUS status, COUNT(*) n, SUM(STOCK_VALUE) value FROM ${S}.V_RAW_MATERIAL_STATUS GROUP BY 1`),
      rows(`SELECT h.EQUIPMENT_NAME equipment_name, TO_CHAR(DATE_TRUNC('day',t.EVENT_TS),'YYYY-MM-DD') d, ROUND(AVG(t.VIBRATION_MM_S),2) vib
            FROM ${S}.V_IOT_TELEMETRY t JOIN ${S}.V_MACHINE_HEALTH h ON h.EQUNR = t.EQUNR
            WHERE t.MACHINE_STATUS = 'RUNNING' AND h.RISK_LEVEL <> 'Healthy' GROUP BY 1,2 ORDER BY 2`),
      rows(`SELECT n.QMNUM qmnum, TO_CHAR(n.CREATED_AT,'YYYY-MM-DD HH24:MI') created, n.EQUNR equnr, e.EQKTX equipment_name, n.WERKS werks,
              n.PRIORITY priority, n.QMTXT text, n.STATUS status
            FROM ${S}.PM_NOTIFICATIONS n LEFT JOIN ${S}.SAP_EQUI e ON e.EQUNR = n.EQUNR ORDER BY n.CREATED_AT DESC LIMIT 10`),
      rows(`SELECT o.WERKS werks, p.ORT01 city, COUNT_IF(o.AUART='PM01') breakdowns, COUNT_IF(o.AUART='PM02' AND o.STATUS='TECO') preventive,
              SUM(IFF(o.STATUS='TECO', o.ACTUAL_COST_USD, 0)) cost, SUM(IFF(o.STATUS='TECO', o.DOWNTIME_HOURS, 0)) downtime_h
            FROM ${S}.SAP_AUFK o JOIN ${S}.SAP_T001W p ON p.WERKS = o.WERKS
            WHERE o.GSTRP >= DATEADD(day,-90,CURRENT_DATE()) AND o.GSTRP < CURRENT_DATE() GROUP BY 1,2 ORDER BY 1`),
    ]);
    return Response.json({ machines, plan, stock, stockStatus, vib, notifications, breakdowns });
  } catch (e) {
    return errorResponse(e, 'maintenance');
  }
}
