/** Predictive maintenance: ML predictions (MFG_FAILURE_MODEL), model card, 60-day risk history, components for the 3D explorer. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET() {
  try {
    const [fleet, metrics, importance, history, failures, components] = await Promise.all([
      rows(`WITH c AS (SELECT EQTYP, AVG(o.ACTUAL_COST_USD) cost, AVG(o.DOWNTIME_HOURS) dt FROM ${S}.SAP_AUFK o JOIN ${S}.SAP_EQUI e USING(EQUNR)
                       WHERE o.AUART = 'PM01' AND o.STATUS = 'TECO' GROUP BY 1)
            SELECT p.EQUIPMENT_ID equipment_id, p.EQUNR equnr, h.EQUIPMENT_NAME equipment_name, h.EQUIPMENT_TYPE equipment_type, h.MANUFACTURER manufacturer,
              h.PLANT_CODE plant_code, h.PLANT_NAME plant_name, h.LINE_NAME line_name, h.DEVICE_ID device_id,
              p.FAILURE_PROB_7D prob, p.RISK_BAND band, p.EST_DAYS_TO_FAILURE est_days, p.DRIVER_1 driver_1, p.DRIVER_2 driver_2, p.DRIVER_3 driver_3,
              p.DRIVER_1_SHAP shap_1, p.DRIVER_2_SHAP shap_2, p.DRIVER_3_SHAP shap_3, p.SCORE_DATE score_date,
              h.VIB_RECENT_MM_S vib, h.TEMP_RECENT_C temp, h.POWER_RECENT_KW kw, h.TEMP_LIMIT_C temp_limit, h.VIB_LIMIT_MM_S vib_limit,
              TO_CHAR(h.LAST_PM_DATE,'YYYY-MM-DD') last_pm, h.DAYS_SINCE_PM days_since_pm, ROUND(c.cost) breakdown_cost, ROUND(c.dt,1) breakdown_hours,
              EXISTS (SELECT 1 FROM ${S}.PM_NOTIFICATIONS n WHERE n.EQUNR = p.EQUNR AND n.CREATED_AT > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) notified
            FROM ${S}.PDM_PREDICTIONS p JOIN ${S}.V_MACHINE_HEALTH h ON h.EQUNR = p.EQUNR LEFT JOIN c ON c.EQTYP = h.EQUIPMENT_TYPE
            ORDER BY p.FAILURE_PROB_7D DESC`),
      rows(`SELECT * FROM ${S}.PDM_MODEL_METRICS`),
      rows(`SELECT FEATURE feature, IMPORTANCE importance FROM ${S}.PDM_FEATURE_IMPORTANCE ORDER BY IMPORTANCE DESC`),
      rows(`SELECT EQUIPMENT_ID equipment_id, TO_CHAR(DATE_DAY,'YYYY-MM-DD') d, FAILURE_PROB prob FROM ${S}.PDM_RISK_HISTORY ORDER BY DATE_DAY`),
      rows(`SELECT EQUIPMENT_ID equipment_id, TO_CHAR(GSTRP,'YYYY-MM-DD') d, KTEXT text FROM ${S}.SAP_AUFK
            WHERE AUART = 'PM01' AND GSTRP >= DATEADD(day,-60,CURRENT_DATE()) ORDER BY GSTRP`),
      rows(`SELECT EQUIPMENT_ID equipment_id, COMPONENT_ID component_id, COMPONENT_NAME component_name, DRIVER driver, RISK_SHARE share,
              COMPONENT_FAILURE_PROB prob, COMPONENT_HEALTH health, POS_X x, POS_Y y, POS_Z z
            FROM ${S}.PDM_COMPONENT_HEALTH ORDER BY EQUIPMENT_ID, COMPONENT_ID`),
    ]);
    return Response.json({ fleet, metrics: metrics[0] ? Object.fromEntries(Object.entries(metrics[0]).map(([k, v]) => [k.toUpperCase(), v])) : null, importance, history, failures, components });
  } catch (e) {
    return errorResponse(e, 'predictive');
  }
}
