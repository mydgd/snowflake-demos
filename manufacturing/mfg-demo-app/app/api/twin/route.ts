/** Digital twin of one plant: zone layout, latest live zone status, machines (live IoT or recent baseline), 30-minute history, line context. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET(req: Request) {
  try {
    const raw = new URL(req.url).searchParams.get('plant') ?? '1000';
    const plant = ['1000', '2000', '3000', '4000'].includes(raw) ? raw : '1000';
    const b = [plant];
    const [zones, status, machines, history, lines, plantInfo] = await Promise.all([
      rows(`SELECT ZONE_ID zone_id, ZONE_NAME zone_name, ZONE_TYPE zone_type, X x, Y y, W w, H h FROM ${S}.PLANT_ZONES WHERE WERKS = ? ORDER BY 1`, b),
      rows(`SELECT ZONE_ID zone_id, UTILIZATION_PCT util, TEMPERATURE_C temp, MAX_VIBRATION vib, FILL_PCT fill, TRUCKS trucks, STATUS status, ALERT alert,
              TO_CHAR(EVENT_TS,'HH24:MI:SS') ts
            FROM ${S}.LIVE_ZONE_STATUS WHERE WERKS = ? AND EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_ZONE_STATUS)`, b),
      rows(`WITH lt AS (SELECT * FROM ${S}.LIVE_MACHINE_TELEMETRY WHERE WERKS = ? QUALIFY ROW_NUMBER() OVER (PARTITION BY EQUNR ORDER BY EVENT_TS DESC) = 1)
            SELECT h.EQUIPMENT_ID equipment_id, h.EQUNR equnr, h.EQUIPMENT_NAME equipment_name, h.EQUIPMENT_TYPE equipment_type, h.ZONE_ID zone_id,
              h.LINE_NAME line_name, h.DEVICE_ID device_id, h.HEALTH_SCORE health, h.RISK_LEVEL risk_level, h.TEMP_LIMIT_C temp_limit, h.VIB_LIMIT_MM_S vib_limit,
              COALESCE(lt.TEMPERATURE_C, h.TEMP_RECENT_C) temp, COALESCE(lt.VIBRATION_MM_S, h.VIB_RECENT_MM_S) vib, COALESCE(lt.POWER_KW, h.POWER_RECENT_KW) kw,
              COALESCE(lt.STATUS,'RUNNING') status, lt.ALERT alert, TO_CHAR(h.LAST_PM_DATE,'YYYY-MM-DD') last_pm, h.RECOMMENDED_ACTION action,
              lt.RAW_PAYLOAD payload
            FROM ${S}.V_MACHINE_HEALTH h LEFT JOIN lt ON lt.EQUNR = h.EQUNR WHERE h.PLANT_CODE = ? ORDER BY h.EQUIPMENT_ID`, [plant, plant]),
      rows(`SELECT TO_CHAR(EVENT_TS,'HH24:MI:SS') ts, ZONE_ID zone_id, UTILIZATION_PCT util, MAX_VIBRATION vib, TEMPERATURE_C temp, FILL_PCT fill, STATUS status
            FROM ${S}.LIVE_ZONE_STATUS WHERE WERKS = ? ORDER BY EVENT_TS`, b),
      rows(`SELECT LINE_ID line_id, LINE_NAME line_name, LINE_TYPE line_type, OEE_14D oee, UTILIZATION utilization, PRIORITY priority, RECOMMENDED_ACTION action
            FROM ${S}.PRODUCTION_ACTION_PLAN WHERE PLANT_CODE = ? ORDER BY LINE_ID`, b),
      rows(`SELECT WERKS werks, NAME1 plant_name, ORT01 city FROM ${S}.SAP_T001W WHERE WERKS = ?`, b),
    ]);
    return Response.json({ plant: plantInfo[0], zones, status, machines, history, lines });
  } catch (e) {
    return errorResponse(e, 'twin');
  }
}
