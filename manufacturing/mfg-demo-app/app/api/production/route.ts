/** Production analytics (SAP PP + QM, with IoT): OEE by line, OEE trend, scrap by family, top scrap materials, vibration vs defects. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';
const PLANTS = ['ALL', '1000', '2000', '3000', '4000'];
const TYPES = ['ALL', 'Machining', 'Stamping & Welding', 'Final Assembly'];
const OEE = 'DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN))*DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN))*DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY))';

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const plant = PLANTS.includes(q.get('plant') ?? '') ? q.get('plant')! : 'ALL';
    const ltype = TYPES.includes(q.get('type') ?? '') ? q.get('type')! : 'ALL';
    const days = [30, 90, 365].includes(Number(q.get('days'))) ? Number(q.get('days')) : 30;
    const grain = days > 90 ? 'week' : 'day';
    const where = `PROD_DATE > DATEADD(day,-${days},(SELECT MAX(BUDAT) FROM ${S}.SAP_AFRU)) AND (? = 'ALL' OR PLANT_CODE = ?) AND (? = 'ALL' OR LINE_TYPE = ?)`;
    const b = [plant, plant, ltype, ltype];
    const [lines, trend, families, topScrap, iot] = await Promise.all([
      rows(`SELECT LINE_ID line_id, LINE_NAME line_name, PLANT_CODE plant_code, LINE_TYPE line_type,
              DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN)) availability, DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN)) performance,
              DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)) quality, ${OEE} oee, SUM(GOOD_QTY) good, DIV0(SUM(SCRAP_QTY),SUM(PRODUCED_QTY)) scrap_rate,
              SUM(DOWNTIME_MIN)/60 downtime_h, SUM(OUTPUT_VALUE) output_value
            FROM ${S}.V_PRODUCTION_ENRICHED WHERE ${where} GROUP BY 1,2,3,4 ORDER BY oee`, b),
      rows(`SELECT TO_CHAR(DATE_TRUNC('${grain}',PROD_DATE),'YYYY-MM-DD') d, ${OEE} oee, DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN)) availability,
              DIV0(SUM(SCRAP_QTY),SUM(PRODUCED_QTY)) scrap_rate, SUM(GOOD_QTY) good
            FROM ${S}.V_PRODUCTION_ENRICHED WHERE ${where} AND DAYOFWEEKISO(PROD_DATE) <= 6 GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT PRODUCT_FAMILY family, SUM(GOOD_QTY) good, SUM(SCRAP_QTY) scrap, SUM(SCRAP_COST) scrap_cost,
              DIV0(SUM(SCRAP_QTY),SUM(PRODUCED_QTY)) scrap_rate, SUM(OUTPUT_VALUE) output_value
            FROM ${S}.V_PRODUCTION_ENRICHED WHERE ${where} GROUP BY 1 ORDER BY scrap_cost DESC`, b),
      rows(`SELECT MATERIAL material, MATERIAL_NAME material_name, LINE_NAME line_name, SUM(SCRAP_QTY) scrap, SUM(SCRAP_COST) scrap_cost,
              DIV0(SUM(SCRAP_QTY),SUM(PRODUCED_QTY)) scrap_rate
            FROM ${S}.V_PRODUCTION_ENRICHED WHERE ${where} GROUP BY 1,2,3 ORDER BY scrap_cost DESC LIMIT 10`, b),
      rows(`SELECT q.LINE_ID line_id, q.LINE_NAME line_name, q.PLANT_CODE plant_code, ROUND(AVG(q.AVG_VIBRATION_MM_S),2) vib,
              ROUND(AVG(q.DEFECT_RATE),4) defect_rate, SUM(q.REJECTED_LOTS) rejected, SUM(q.LOTS) lots
            FROM ${S}.V_QUALITY_VS_IOT q JOIN ${S}.SAP_CRHD c ON c.LINE_ID = q.LINE_ID
            WHERE q.INSPECTION_DATE >= DATEADD(day,-14,CURRENT_DATE()) AND (? = 'ALL' OR q.PLANT_CODE = ?) AND (? = 'ALL' OR c.LINE_TYPE = ?)
            GROUP BY 1,2,3 ORDER BY 1`, b),
    ]);
    return Response.json({ lines, trend, families, topScrap, iot, grain });
  } catch (e) {
    return errorResponse(e, 'production');
  }
}
