import { errorResponse } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

// One representative feature row (26 inputs, same order as SCORE_LISTING).
const ROW = [5, 60000, 12000, 0, 0, 0, 0, 0, 1.0, 40, 2, 0, 1, 1, 50, 0.3, 12, 12, 2, 0, 0, 0, 1.0, 1.0, 38, 31]
  .map((x) => `${x}::float`).join(', ');
const SQL = `select
  MODEL(${DS}.SOLD_7D_CLASSIFIER, V1)!PREDICT_PROBA(${ROW}):output_feature_1::float as p7,
  MODEL(${DS}.TIME_TO_SALE_SURVIVAL, V1)!PREDICT(${ROW}):output_feature_0::float as days`;

const MIN_GAP_MS = 30_000; // many open tabs share one warm-up every 30 s
let last = 0;
let inflight: Promise<unknown> | null = null;

/**
 * GET /api/warmup: resumes the app warehouse and loads both registered Python models, so the first
 * score / price simulation does not pay the cold start. The client calls this on open and every 45 s
 * while the tab is visible (the warehouse auto-suspends after 60 s idle).
 */
export async function GET() {
  const now = Date.now();
  if (now - last < MIN_GAP_MS) return Response.json({ warm: true, cached: true });
  try {
    const started = Date.now();
    inflight ??= snowflake.query(SQL).finally(() => { inflight = null; });
    await inflight;
    last = Date.now();
    return Response.json({ warm: true, ms: last - started });
  } catch (e) {
    return errorResponse('warmup', e);
  }
}
