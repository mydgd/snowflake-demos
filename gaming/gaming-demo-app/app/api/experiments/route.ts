/** A/B tests: per-variant results with lift, z-score, p-value and verdict, plus daily enrollment per variant. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';

export async function GET() {
  try {
    const [results, experiments, enrollment] = await Promise.all([
      rows(`SELECT EXPERIMENT_ID id, VARIANT variant, USERS users, D1_RETENTION d1, D7_RETENTION d7, PAYER_CONV_D7 payer_conv,
              ARPU_D7 arpu_d7, AD_ARPDAU ad_arpdau, TUTORIAL_RATE tutorial, PRIMARY_RATE primary_rate, PRIMARY_LIFT lift,
              Z_SCORE z, P_VALUE p, VERDICT verdict
            FROM ${S}.V_AB_RESULTS ORDER BY EXPERIMENT_ID, IFF(VARIANT = 'Control', 0, 1)`),
      rows(`SELECT e.EXPERIMENT_ID id, e.EXPERIMENT_NAME name, t.TITLE_NAME title, e.HYPOTHESIS hypothesis, e.PRIMARY_METRIC metric,
              e.CONTROL_DESC control, e.TREATMENT_DESC treatment, TO_CHAR(e.START_DATE, 'YYYY-MM-DD') start_date,
              TO_CHAR(e.END_DATE, 'YYYY-MM-DD') end_date, e.STATUS status
            FROM ${S}.AB_EXPERIMENTS e JOIN ${S}.TITLES t ON t.TITLE_ID = e.TITLE_ID ORDER BY e.START_DATE DESC`),
      rows(`SELECT EXPERIMENT_ID id, TO_CHAR(INSTALL_DATE, 'YYYY-MM-DD') d, COUNT_IF(AB_VARIANT = 'Control') control, COUNT_IF(AB_VARIANT = 'Treatment') treatment
            FROM ${S}.PLAYERS WHERE EXPERIMENT_ID IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`),
    ]);
    return Response.json({ results, experiments, enrollment });
  } catch (e) {
    return errorResponse(e, 'experiments');
  }
}
