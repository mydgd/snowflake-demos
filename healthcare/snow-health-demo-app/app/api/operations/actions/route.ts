/**
 * Write-back from Operations.
 * POST /api/operations/actions { kind: 'overflow' | 'staff' | 'supply', items: [{ hospital_id, dept_id?, supply_id? }] }
 * Quantities are re-read on the server from CAPACITY_PLAN / V_SUPPLY_STATUS (the client only sends keys),
 * the same action for the same unit is skipped if one was logged in the last 7 days, and the state tables are updated
 * so the Command Center, twin and agent see the change.
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';
const TYPE = { overflow: 'Open overflow beds', staff: 'Call in nurses', supply: 'Supply order' } as const;
// Synthetic unit costs for the action log: an overflow bed-day and a nurse shift.
const BED_COST_TRY = 6500;
const NURSE_SHIFT_TRY = 4200;

type Item = { hospital_id: number; dept_id?: number; supply_id?: number };

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { kind?: keyof typeof TYPE; items?: Item[] };
    const kind = body.kind;
    if (!kind || !(kind in TYPE)) return Response.json({ error: 'Unknown action' }, { status: 400 });
    const items = (body.items ?? [])
      .slice(0, 40)
      .map((i) => ({ h: Math.trunc(Number(i.hospital_id)), k: Math.trunc(Number(kind === 'supply' ? i.supply_id : i.dept_id)) }))
      .filter((i) => Number.isFinite(i.h) && Number.isFinite(i.k) && i.h > 0 && i.k > 0);
    const type = TYPE[kind];
    let created = 0, skipped = 0, units = 0, cost = 0;

    for (const { h, k } of items) {
      const dupe = await rows(
        `SELECT COUNT(*) n FROM ${S}.HC_ACTIONS WHERE HOSPITAL_ID=? AND ${kind === 'supply' ? 'SUPPLY_ID' : 'DEPT_ID'}=? AND ACTION_TYPE=?
           AND CREATED_AT >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
        [h, k, type],
      );
      if (Number(dupe[0]?.n) > 0) { skipped++; continue; }

      let qty = 0, est = 0;
      if (kind === 'supply') {
        const r = await rows(`SELECT SUGGESTED_ORDER_QTY q, SUGGESTED_ORDER_COST_TRY c FROM ${S}.V_SUPPLY_STATUS WHERE HOSPITAL_ID=? AND SUPPLY_ID=?`, [h, k]);
        qty = Number(r[0]?.q ?? 0); est = Number(r[0]?.c ?? 0);
        if (qty <= 0) { skipped++; continue; }
        await rows(`UPDATE ${S}.SUPPLY_INVENTORY SET ON_ORDER_UNITS = ON_ORDER_UNITS + ?, LAST_UPDATED = CURRENT_TIMESTAMP()::TIMESTAMP_NTZ WHERE HOSPITAL_ID=? AND SUPPLY_ID=?`, [qty, h, k]);
      } else {
        const r = await rows(`SELECT RECOMMENDED_OVERFLOW_BEDS b, RECOMMENDED_EXTRA_NURSES n, BED_CAPACITY cap FROM ${S}.CAPACITY_PLAN WHERE HOSPITAL_ID=? AND DEPT_ID=?`, [h, k]);
        if (!r.length) { skipped++; continue; }
        if (kind === 'overflow') {
          qty = Math.max(Number(r[0].b ?? 0), Math.ceil(Number(r[0].cap ?? 10) * 0.1));
          est = qty * BED_COST_TRY * 14;
          await rows(`UPDATE ${S}.BED_STATE SET OVERFLOW_BEDS_OPEN = OVERFLOW_BEDS_OPEN + ?, LAST_UPDATED = CURRENT_TIMESTAMP()::TIMESTAMP_NTZ WHERE HOSPITAL_ID=? AND DEPT_ID=?`, [qty, h, k]);
        } else {
          qty = Math.max(1, Number(r[0].n ?? 0));
          est = qty * NURSE_SHIFT_TRY * 14;
          await rows(`UPDATE ${S}.BED_STATE SET NURSES_ON_SHIFT = NURSES_ON_SHIFT + ?, LAST_UPDATED = CURRENT_TIMESTAMP()::TIMESTAMP_NTZ WHERE HOSPITAL_ID=? AND DEPT_ID=?`, [qty, h, k]);
        }
      }
      await rows(
        `INSERT INTO ${S}.HC_ACTIONS (HOSPITAL_ID, ${kind === 'supply' ? 'SUPPLY_ID' : 'DEPT_ID'}, ACTION_TYPE, QUANTITY, EST_COST_TRY) SELECT ?, ?, ?, ?, ?`,
        [h, k, type, qty, Math.round(est)],
      );
      created++; units += qty; cost += est;
    }
    return Response.json({ created, skipped, units, cost });
  } catch (e) {
    return errorResponse(e, 'actions');
  }
}
