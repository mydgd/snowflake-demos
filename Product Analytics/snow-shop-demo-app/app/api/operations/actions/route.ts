/**
 * Write-back for every "do something" button in the app. Each action is one row in SHOP_ACTIONS.
 * The server re-reads all amounts from Snowflake (the client only sends ids / allow-listed names) and skips
 * duplicates of the same action type + target created in the last 24 hours.
 * POST { type: 'LAUNCH_CAMPAIGN', category, discountPct, channel }
 *      { type: 'SCALE_SERVICE', serviceId }
 *      { type: 'APPLY_CAPACITY_PLAN', items: [{ region, service }] }
 *      { type: 'BUDGET_SHIFT', items: [{ channel, country }] }
 */
import { errorResponse, rows } from '@/lib/data';
import { REGIONS } from '@/lib/filters';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';
const BY = 'Snow Shop Product Analytics app';
const CAMPAIGN_CHANNELS = ['Push', 'Email', 'Paid Social', 'Push + Email'];
const SERVICES = ['Checkout', 'Payments', 'Cart'];
const int = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

async function insert(type: string, target: string, details: string, impact: number) {
  const dup = await rows(
    `SELECT COUNT(*) n FROM ${S}.SHOP_ACTIONS WHERE ACTION_TYPE = ? AND TARGET = ? AND CREATED_AT >= DATEADD(hour, -24, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
    [type, target],
  );
  if (Number(dup[0]?.n) > 0) return 0;
  await snowflake.query(
    `INSERT INTO ${S}.SHOP_ACTIONS (ACTION_ID, CREATED_AT, ACTION_TYPE, TARGET, DETAILS, EXPECTED_IMPACT_USD, STATUS, CREATED_BY)
     SELECT UUID_STRING(), CURRENT_TIMESTAMP()::TIMESTAMP_NTZ, ?, ?, ?, ?, 'QUEUED', ?`,
    { binds: [type, target, details, Math.round(impact * 100) / 100, BY] } as never,
  );
  return 1;
}

export async function POST(req: Request) {
  try {
    const b = (await req.json()) as Record<string, unknown>;
    let created = 0;
    if (b.type === 'LAUNCH_CAMPAIGN') {
      const disc = Math.min(40, Math.max(0, Number(b.discountPct) || 0));
      const channel = CAMPAIGN_CHANNELS.includes(String(b.channel)) ? String(b.channel) : CAMPAIGN_CHANNELS[0];
      const r = await rows(
        `SELECT g.CATEGORY category, g.PRICE_ELASTICITY e, g.MARGIN margin,
           (SELECT SUM(REVENUE_USD) FROM ${S}.CATEGORY_DAILY WHERE CATEGORY = g.CATEGORY AND KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.CATEGORY_DAILY) - 7) rev7
         FROM ${S}.CATEGORIES g WHERE g.CATEGORY = ?`,
        [String(b.category ?? '')],
      );
      if (!r[0]) return Response.json({ error: 'Pick a category' }, { status: 400 });
      const d = disc / 100;
      const e = Math.abs(Number(r[0].e));
      const m = Number(r[0].margin);
      // 7-day gross-margin impact: revenue × (1 − d)(1 + |e|·d) at margin (m − d)/(1 − d), vs baseline revenue × m; +5% traffic from the send.
      const revNew = Number(r[0].rev7) * (1 - d) * (1 + e * d) * 1.05;
      const impact = revNew * (d > 0 ? (m - d) / (1 - d) : m) - Number(r[0].rev7) * m;
      created = await insert('LAUNCH_CAMPAIGN', `${r[0].category} · ${channel}`,
        `${disc}% off ${r[0].category} via ${channel} for 7 days (elasticity ${Number(r[0].e).toFixed(2)})`, impact);
    } else if (b.type === 'SCALE_SERVICE') {
      const serviceId = int(b.serviceId);
      const r = await rows(
        `SELECT s.CLUSTER_NAME name, s.NODE_COUNT nodes, m.UTILISATION_PCT util,
           (SELECT SUM(k.REVENUE_USD) / 7 FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES co ON co.COUNTRY_CODE = k.COUNTRY_CODE
             WHERE co.REGION = s.REGION AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 7) rev_day
         FROM ${S}.PLATFORM_SERVICES s LEFT JOIN ${S}.LIVE_SERVICE_METRICS m ON m.SERVICE_ID = s.SERVICE_ID
           AND m.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_SERVICE_METRICS)
         WHERE s.SERVICE_ID = ?`,
        [serviceId ?? -1],
      );
      if (!r[0]) return Response.json({ error: 'Unknown service' }, { status: 400 });
      const add = Math.max(2, Math.ceil(Number(r[0].nodes) * 0.3));
      created = await insert('SCALE_SERVICE', String(r[0].name),
        `Add ${add} nodes to ${r[0].name} (${r[0].nodes} → ${Number(r[0].nodes) + add}); utilisation ${r[0].util ?? '—'}%`,
        Number(r[0].rev_day) * 0.03);
    } else if (b.type === 'APPLY_CAPACITY_PLAN') {
      const items = (Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [])
        .filter((x) => (REGIONS as readonly string[]).includes(String(x.region)) && SERVICES.includes(String(x.service)))
        .slice(0, 12)
        .map((x) => `${x.region}|${x.service}`);
      if (!items.length) return Response.json({ error: 'Pick at least one service' }, { status: 400 });
      // One set-based insert: amounts come from CAPACITY_PLAN; revenue protected ≈ the peak-day share of orders above capacity.
      const res = await snowflake.query<Record<string, unknown>>(
        `INSERT INTO ${S}.SHOP_ACTIONS (ACTION_ID, CREATED_AT, ACTION_TYPE, TARGET, DETAILS, EXPECTED_IMPACT_USD, STATUS, CREATED_BY)
         SELECT UUID_STRING(), CURRENT_TIMESTAMP()::TIMESTAMP_NTZ, 'SCALE_CAPACITY', p.REGION || ' · ' || p.SERVICE_NAME,
           'Add ' || TO_VARCHAR(p.EXTRA_NODES) || ' nodes before ' || TO_CHAR(p.PEAK_DATE, 'YYYY-MM-DD') || ' (peak ' || TO_VARCHAR(p.PEAK_UTILISATION_PCT) || '% of capacity)',
           ROUND(GREATEST(0, 1 - 100 / NULLIF(p.PEAK_UTILISATION_PCT, 0)) * p.PEAK_ORDERS * a.aov, 2), 'QUEUED', ?
         FROM ${S}.CAPACITY_PLAN p
           JOIN (SELECT c.REGION, DIV0(SUM(k.REVENUE_USD), SUM(k.ORDERS)) aov FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
                 WHERE k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 30 GROUP BY 1) a ON a.REGION = p.REGION
         WHERE p.EXTRA_NODES > 0 AND ARRAY_CONTAINS((p.REGION || '|' || p.SERVICE_NAME)::VARIANT, PARSE_JSON(?))
           AND NOT EXISTS (SELECT 1 FROM ${S}.SHOP_ACTIONS x WHERE x.ACTION_TYPE = 'SCALE_CAPACITY' AND x.TARGET = p.REGION || ' · ' || p.SERVICE_NAME
                           AND x.CREATED_AT >= DATEADD(hour, -24, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
        { binds: [BY, JSON.stringify(items)] } as never,
      );
      created = Number(Object.values(res.rows[0] ?? {})[0] ?? 0);
    } else if (b.type === 'BUDGET_SHIFT') {
      const items = (Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [])
        .filter((x) => /^[A-Za-z /]{2,30}$/.test(String(x.channel)) && /^[A-Z]{2}$/.test(String(x.country)))
        .slice(0, 60)
        .map((x) => `${x.channel}|${x.country}`);
      if (!items.length) return Response.json({ error: 'Pick at least one channel' }, { status: 400 });
      const res = await snowflake.query<Record<string, unknown>>(
        `INSERT INTO ${S}.SHOP_ACTIONS (ACTION_ID, CREATED_AT, ACTION_TYPE, TARGET, DETAILS, EXPECTED_IMPACT_USD, STATUS, CREATED_BY)
         SELECT UUID_STRING(), CURRENT_TIMESTAMP()::TIMESTAMP_NTZ, 'BUDGET_SHIFT', p.CHANNEL_NAME || ' · ' || p.COUNTRY_CODE,
           p.RECOMMENDATION || ': daily budget $' || TO_VARCHAR(ROUND(p.CURRENT_DAILY_SPEND_USD)) || ' → $' || TO_VARCHAR(ROUND(p.RECOMMENDED_DAILY_SPEND_USD))
             || ' (180-day margin ROAS ' || TO_VARCHAR(ROUND(p.MARGIN_ROAS_D180 * 100)) || '%)',
           ROUND((p.RECOMMENDED_DAILY_SPEND_USD - p.CURRENT_DAILY_SPEND_USD) * 30 * (p.MARGIN_ROAS_D180 - 1), 2), 'QUEUED', ?
         FROM ${S}.MARKETING_BUDGET_PLAN p
         WHERE p.RECOMMENDATION <> 'MAINTAIN' AND ARRAY_CONTAINS((p.CHANNEL_NAME || '|' || p.COUNTRY_CODE)::VARIANT, PARSE_JSON(?))
           AND NOT EXISTS (SELECT 1 FROM ${S}.SHOP_ACTIONS x WHERE x.ACTION_TYPE = 'BUDGET_SHIFT' AND x.TARGET = p.CHANNEL_NAME || ' · ' || p.COUNTRY_CODE
                           AND x.CREATED_AT >= DATEADD(hour, -24, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
        { binds: [BY, JSON.stringify(items)] } as never,
      );
      created = Number(Object.values(res.rows[0] ?? {})[0] ?? 0);
    } else {
      return Response.json({ error: 'Unknown action type' }, { status: 400 });
    }
    return Response.json({ created });
  } catch (e) {
    return errorResponse(e, 'operations action');
  }
}
