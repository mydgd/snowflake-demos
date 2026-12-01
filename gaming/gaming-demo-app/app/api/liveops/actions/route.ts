/**
 * Write-back for every "do something" button in the app. Each action is one row in LIVEOPS_ACTIONS.
 * The server re-reads all amounts from Snowflake (the client only sends ids) and skips duplicates of the same
 * action type + target created in the last 24 hours.
 * POST { type: 'LAUNCH_OFFER', titleId, offerId, discountPct, segment }
 *      { type: 'SCALE_CLUSTER', clusterId }
 *      { type: 'SHIP_AB_WINNER', experimentId }
 *      { type: 'UA_BUDGET_SHIFT', campaignIds: number[] }
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const SEGMENTS = ['All players', 'Non-payers D7+', 'Lapsed payers', 'Whales'];
const int = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

async function insert(type: string, titleId: number | null, target: string, details: string, impact: number) {
  const dup = await rows(
    `SELECT COUNT(*) n FROM ${S}.LIVEOPS_ACTIONS WHERE ACTION_TYPE = ? AND TARGET = ? AND CREATED_AT >= DATEADD(hour, -24, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
    [type, target],
  );
  if (Number(dup[0]?.n) > 0) return 0;
  await snowflake.query(
    `INSERT INTO ${S}.LIVEOPS_ACTIONS (ACTION_ID, CREATED_AT, ACTION_TYPE, TITLE_ID, TARGET, DETAILS, EXPECTED_IMPACT_USD, STATUS, CREATED_BY)
     SELECT UUID_STRING(), CURRENT_TIMESTAMP()::TIMESTAMP_NTZ, ?, ?, ?, ?, ?, 'QUEUED', 'Snow Studios Live Ops app'`,
    { binds: [type, titleId as never, target, details, Math.round(impact * 100) / 100] } as never,
  );
  return 1;
}

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as Record<string, unknown>;
    let created = 0;
    if (b.type === 'LAUNCH_OFFER') {
      const titleId = int(b.titleId), offerId = int(b.offerId);
      const disc = Math.min(50, Math.max(0, Number(b.discountPct) || 0));
      const segment = SEGMENTS.includes(String(b.segment)) ? String(b.segment) : SEGMENTS[0];
      if (!titleId || !offerId) return Response.json({ error: 'Pick a title and an offer' }, { status: 400 });
      const r = await rows(
        `SELECT t.TITLE_NAME title, o.OFFER_NAME offer, o.PRICE_USD price,
           (SELECT SUM(IAP_REVENUE_USD) FROM ${S}.DAILY_KPIS WHERE TITLE_ID = t.TITLE_ID AND KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 7) iap7
         FROM ${S}.TITLES t, ${S}.OFFERS o WHERE t.TITLE_ID = ? AND o.OFFER_ID = ?`,
        [titleId, offerId],
      );
      if (!r[0]) return Response.json({ error: 'Unknown title or offer' }, { status: 400 });
      const d = disc / 100;
      const share = segment === 'All players' ? 0.35 : segment === 'Whales' ? 0.2 : 0.12;
      const impact = Number(r[0].iap7) * share * ((1 - d) * (1 + 1.8 * d) - 1 + 0.1);
      created = await insert('LAUNCH_OFFER', titleId, `${r[0].offer} · ${segment}`,
        `${r[0].offer} ($${Number(r[0].price).toFixed(2)}) at ${disc}% off for ${segment} in ${r[0].title}, 7 days`, impact);
    } else if (b.type === 'SCALE_CLUSTER') {
      const clusterId = int(b.clusterId);
      const r = await rows(
        `SELECT c.CLUSTER_NAME name, c.TITLE_ID title_id, c.NODE_COUNT nodes, m.UTILISATION_PCT util,
           (SELECT SUM(TOTAL_REVENUE_USD) / 7 FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES co ON co.COUNTRY_CODE = k.COUNTRY_CODE
             WHERE k.TITLE_ID = c.TITLE_ID AND co.REGION = c.REGION AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 7) rev_day
         FROM ${S}.SERVER_CLUSTERS c LEFT JOIN ${S}.LIVE_SERVER_METRICS m ON m.CLUSTER_ID = c.CLUSTER_ID
           AND m.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_SERVER_METRICS)
         WHERE c.CLUSTER_ID = ?`,
        [clusterId ?? -1],
      );
      if (!r[0]) return Response.json({ error: 'Unknown cluster' }, { status: 400 });
      const add = Math.max(2, Math.ceil(Number(r[0].nodes) * 0.3));
      created = await insert('SCALE_CLUSTER', Number(r[0].title_id), String(r[0].name),
        `Add ${add} nodes to ${r[0].name} (${r[0].nodes} → ${Number(r[0].nodes) + add}); utilisation ${r[0].util ?? '—'}%`,
        Number(r[0].rev_day) * 0.04);
    } else if (b.type === 'SHIP_AB_WINNER') {
      const id = int(b.experimentId);
      const r = await rows(
        `SELECT e.EXPERIMENT_NAME name, e.TITLE_ID title_id, e.TREATMENT_DESC treatment, v.PRIMARY_LIFT lift, v.VERDICT verdict, v.ARPU_D7 arpu,
           c.ARPU_D7 arpu_c, (SELECT SUM(INSTALLS) / 30 FROM ${S}.DAILY_KPIS WHERE TITLE_ID = e.TITLE_ID AND KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 30) installs_day
         FROM ${S}.AB_EXPERIMENTS e JOIN ${S}.V_AB_RESULTS v ON v.EXPERIMENT_ID = e.EXPERIMENT_ID AND v.VARIANT = 'Treatment'
           JOIN ${S}.V_AB_RESULTS c ON c.EXPERIMENT_ID = e.EXPERIMENT_ID AND c.VARIANT = 'Control'
         WHERE e.EXPERIMENT_ID = ?`,
        [id ?? -1],
      );
      if (!r[0]) return Response.json({ error: 'Unknown experiment' }, { status: 400 });
      if (r[0].verdict !== 'Treatment wins') return Response.json({ error: 'Only significant winners can be shipped' }, { status: 400 });
      const impact = Math.max(0, (Number(r[0].arpu) - Number(r[0].arpu_c)) * Number(r[0].installs_day) * 30);
      created = await insert('SHIP_AB_WINNER', Number(r[0].title_id), String(r[0].name),
        `Roll out "${r[0].treatment}" to 100% (primary lift ${(Number(r[0].lift) * 100).toFixed(1)}%)`, impact);
    } else if (b.type === 'UA_BUDGET_SHIFT') {
      const ids = Array.isArray(b.campaignIds) ? (b.campaignIds as unknown[]).map(int).filter((x): x is number => x != null).slice(0, 200) : [];
      if (!ids.length) return Response.json({ error: 'Pick at least one campaign' }, { status: 400 });
      // One set-based insert: the server re-reads every amount from UA_BUDGET_PLAN and skips 24-hour duplicates.
      const res = await snowflake.query<Record<string, unknown>>(
        `INSERT INTO ${S}.LIVEOPS_ACTIONS (ACTION_ID, CREATED_AT, ACTION_TYPE, TITLE_ID, TARGET, DETAILS, EXPECTED_IMPACT_USD, STATUS, CREATED_BY)
         SELECT UUID_STRING(), CURRENT_TIMESTAMP()::TIMESTAMP_NTZ, 'UA_BUDGET_SHIFT', c.TITLE_ID, p.CAMPAIGN_NAME,
           p.RECOMMENDATION || ': daily budget $' || TO_VARCHAR(ROUND(p.CURRENT_DAILY_SPEND_USD)) || ' → $' || TO_VARCHAR(ROUND(p.RECOMMENDED_DAILY_SPEND_USD))
             || ' (predicted ROAS D180 ' || TO_VARCHAR(ROUND(p.PREDICTED_ROAS_D180 * 100)) || '%)',
           ROUND((p.RECOMMENDED_DAILY_SPEND_USD - p.CURRENT_DAILY_SPEND_USD) * 30 * (p.PREDICTED_ROAS_D180 - 1), 2), 'QUEUED', 'Snow Studios Live Ops app'
         FROM ${S}.UA_BUDGET_PLAN p JOIN ${S}.CAMPAIGNS c ON c.CAMPAIGN_ID = p.CAMPAIGN_ID
         WHERE p.RECOMMENDATION <> 'MAINTAIN' AND ARRAY_CONTAINS(p.CAMPAIGN_ID::VARIANT, PARSE_JSON(?))
           AND NOT EXISTS (SELECT 1 FROM ${S}.LIVEOPS_ACTIONS a WHERE a.ACTION_TYPE = 'UA_BUDGET_SHIFT' AND a.TARGET = p.CAMPAIGN_NAME
                           AND a.CREATED_AT >= DATEADD(hour, -24, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
        { binds: [JSON.stringify(ids)] } as never,
      );
      created = Number(Object.values(res.rows[0] ?? {})[0] ?? 0);
    } else {
      return Response.json({ error: 'Unknown action type' }, { status: 400 });
    }
    return Response.json({ created });
  } catch (e) {
    return errorResponse(e, 'liveops action');
  }
}
