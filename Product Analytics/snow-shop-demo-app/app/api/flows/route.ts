/**
 * User flows (Mixpanel-style Sankey) straight from raw SHOP_EVENTS.
 * Per session: order events, optionally collapse consecutive repeats, anchor on the first occurrence of an event and
 * walk N steps after (or before) it. A path ends at session_end; missing steps become "Drop-off"; per step only the
 * top-N events (plus purchase / checkout_error, always shown) keep their own node, the rest become "Other events".
 * GET /api/flows?anchor=session_start&dir=after|before&steps=3..6&rows=3..8&days=1|3|7&region=...|ALL
 *              &breakdown=platform|region|channel|country&hide=a,b&collapse=1|0
 */
import { errorResponse, rows } from '@/lib/data';
import { regionParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';
const EVENTS = ['session_start', 'search', 'view_item', 'add_to_cart', 'begin_checkout', 'purchase', 'checkout_error', 'session_end'];
const BREAKDOWN: Record<string, string> = { platform: 'g.PLATFORM', region: 'c.REGION', channel: 'n.CHANNEL_NAME', country: 'g.COUNTRY_CODE' };
const clamp = (v: string | null, lo: number, hi: number, d: number) => (v != null && v !== "" && Number.isInteger(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const q = url.searchParams;
    const anchor = EVENTS.includes(q.get('anchor') ?? '') ? q.get('anchor')! : 'session_start';
    const before = q.get('dir') === 'before';
    const steps = clamp(q.get('steps'), 3, 6, 5);
    const topN = clamp(q.get('rows'), 3, 8, 4);
    const days = [1, 3, 7].includes(Number(q.get('days'))) ? Number(q.get('days')) : 7;
    const bdKey = q.get('breakdown') && q.get('breakdown')! in BREAKDOWN ? q.get('breakdown')! : 'platform';
    const hide = (q.get('hide') ?? '').split(',').filter((e) => EVENTS.includes(e) && e !== anchor);
    const collapse = q.get('collapse') !== '0';
    const region = regionParam(url);

    // Shared CTE chain; step = distance from the anchor (forward or backward), path truncated at session_end going forward.
    const cte = `
      WITH m AS (SELECT MAX(EVENT_TS) mx FROM ${S}.SHOP_EVENTS),
      e AS (SELECT g.SESSION_ID sid, g.EVENT_TS ts, g.EVENT_ID eid, g.EVENT_NAME ev, ${BREAKDOWN[bdKey]} bd
            FROM ${S}.SHOP_EVENTS g JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = g.COUNTRY_CODE
              JOIN ${S}.CHANNELS n ON n.CHANNEL_ID = g.CHANNEL_ID CROSS JOIN m
            WHERE g.EVENT_TS > DATEADD(day, -?, m.mx) AND (? = 'ALL' OR c.REGION = ?)
              AND NOT ARRAY_CONTAINS(g.EVENT_NAME::VARIANT, PARSE_JSON(?))),
      d AS (SELECT *, LAG(ev) OVER (PARTITION BY sid ORDER BY ts, eid) prev FROM e),
      c AS (SELECT * FROM d WHERE ${collapse ? 'prev IS NULL OR prev <> ev' : 'TRUE'}),
      o AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY sid ORDER BY ts, eid) rn FROM c),
      a AS (SELECT sid, MIN(rn) arn FROM o WHERE ev = ? GROUP BY 1),
      x AS (SELECT o.sid, MIN(IFF(o.ev = 'session_end' AND o.rn >= a.arn, o.rn, NULL)) ern FROM o JOIN a USING (sid) GROUP BY 1),
      s AS (SELECT o.sid, o.bd, ${before ? 'a.arn - o.rn' : 'o.rn - a.arn'} step, o.ev FROM o JOIN a USING (sid) JOIN x USING (sid)
            WHERE ${before ? 'a.arn - o.rn' : 'o.rn - a.arn'} BETWEEN 0 AND ${steps - 1} ${before ? '' : 'AND (x.ern IS NULL OR o.rn <= x.ern)'}),
      p AS (SELECT sid, ANY_VALUE(bd) bd, ARRAY_AGG(ev) WITHIN GROUP (ORDER BY step) path FROM s GROUP BY 1),
      k AS (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 k FROM TABLE(GENERATOR(ROWCOUNT => ${steps}))),
      g AS (SELECT p.sid, p.bd, k.k, IFF(k.k < ARRAY_SIZE(p.path), p.path[k.k]::STRING, 'Drop-off') ev
            FROM p JOIN k ON k.k <= ARRAY_SIZE(p.path) AND k.k < ${steps}
            WHERE NOT (k.k = ARRAY_SIZE(p.path) AND p.path[k.k - 1]::STRING = 'session_end')),
      r AS (SELECT k, ev, IFF(ev IN ('Drop-off', 'purchase', 'checkout_error')
                 OR RANK() OVER (PARTITION BY k ORDER BY IFF(ev IN ('Drop-off', 'purchase', 'checkout_error'), 0, COUNT(*)) DESC) <= ${topN}, ev, 'Other events') ev2
            FROM g GROUP BY k, ev),
      gm AS (SELECT g.sid, g.bd, g.k, r.ev2 ev FROM g JOIN r USING (k, ev))`;
    const binds = [days, region, region, JSON.stringify(hide), anchor];
    const [graph, top] = await Promise.all([
      rows(`${cte}
        SELECT 'node' t, k, ev, NULL tgt, TO_VARCHAR(bd) bd, COUNT(*) n FROM gm GROUP BY 2, 3, 5
        UNION ALL
        SELECT 'edge', a.k, a.ev, b.ev, NULL, COUNT(*) FROM gm a JOIN gm b ON b.sid = a.sid AND b.k = a.k + 1 GROUP BY 2, 3, 4`, binds),
      rows(`${cte},
        pp AS (SELECT sid, ARRAY_TO_STRING(ARRAY_AGG(ev) WITHIN GROUP (ORDER BY k), ' → ') path FROM gm GROUP BY sid)
        SELECT path, COUNT(*) n FROM pp GROUP BY 1 ORDER BY 2 DESC LIMIT 200`, binds),
    ]);
    const nodes = graph.filter((r) => r.t === 'node').map((r) => ({ step: Number(r.k), ev: String(r.ev), bd: String(r.bd), n: Number(r.n) }));
    const edges = graph.filter((r) => r.t === 'edge').map((r) => ({ step: Number(r.k), from: String(r.ev), to: String(r.tgt), n: Number(r.n) }));
    return Response.json({ anchor, before, steps, days, breakdown: bdKey, hide, collapse, nodes, edges, paths: top });
  } catch (e) {
    return errorResponse(e, 'flows');
  }
}
