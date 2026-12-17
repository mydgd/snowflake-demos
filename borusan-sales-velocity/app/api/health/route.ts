import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

type Row = Record<string, unknown>;

export async function GET() {
  try {
    const [auc, gap, runs] = await Promise.all([
      snowflake.query<Row>(`
        select event_timestamp as week, metric_value as auc
        from table(model_monitor_performance_metric('${DS}.SOLD_7D_MONITOR', 'ROC_AUC', '7 DAY',
             '2025-07-01'::timestamp_ntz, '2026-12-16'::timestamp_ntz))
        order by 1`),
      snowflake.query<Row>(`
        select date_trunc('month', listing_ts) as month, avg(pred_sold_7d) as pred, avg(sold_within_7d) as actual, count(*) as n
        from ${DS}.MONITOR_BASE_ALL group by 1 order by 1`),
      snowflake.query<Row>(`show runs in experiment ${DS}.BORUSAN_SOLD_7D`),
    ]);

    const runRows = runs.rows.map((r) => {
      const meta = typeof r.metadata === 'string' ? JSON.parse(r.metadata) : (r.metadata as Record<string, unknown>);
      const m = (meta?.metrics ?? {}) as Record<string, { value: number }>;
      return {
        name: String(r.name),
        rocAuc: m.roc_auc?.value ?? null,
        prAuc: m.pr_auc?.value ?? null,
        brier: m.brier?.value ?? null,
        logLoss: m.log_loss?.value ?? null,
      };
    });
    runRows.sort((a, b) => (b.rocAuc ?? 0) - (a.rocAuc ?? 0));

    return Response.json({
      auc: auc.rows.map((r) => ({ week: String(r.WEEK), auc: n(r.AUC) })),
      gap: gap.rows.map((r) => ({ month: String(r.MONTH), pred: n(r.PRED), actual: n(r.ACTUAL), n: n(r.N) })),
      runs: runRows,
    });
  } catch (e) {
    return errorResponse('health', e);
  }
}
