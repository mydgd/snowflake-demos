/**
 * Write-back actions (same stored procedures the Ops Copilot calls).
 *   GET  /api/actions            — latest ACTIONS_LOG entries
 *   POST /api/actions            — { type: "rebook", bagTag, flightNo? } | { type: "reassign", flightNo, gate, reason? }
 */
import { errorResponse, q } from '@/lib/airport';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const rows = await q(
      `SELECT ACTION_TYPE, TARGET, OLD_VALUE, NEW_VALUE, REASON, ACTOR, TO_CHAR(ACTION_TS, 'YYYY-MM-DD"T"HH24:MI:SS') AS TS
       FROM DEMO.AIRPORT.ACTIONS_LOG ORDER BY ACTION_TS DESC LIMIT 20`,
    );
    return Response.json(
      rows.map((r) => ({
        type: r.ACTION_TYPE,
        target: r.TARGET,
        from: r.OLD_VALUE,
        to: r.NEW_VALUE,
        reason: r.REASON,
        actor: r.ACTOR,
        ts: r.TS,
      })),
    );
  } catch (e) {
    return errorResponse(e, 'actions-list');
  }
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const str = (v: unknown, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  try {
    let rows: { RESULT: string }[];
    if (body.type === 'rebook') {
      const tag = str(body.bagTag, 12);
      if (!tag || !/^\d{6,12}$/.test(tag)) return Response.json({ error: 'A valid bag tag is required' }, { status: 400 });
      rows = await q<{ RESULT: string }>(
        `CALL DEMO.AIRPORT.REBOOK_BAG(?, ?, ?)`,
        [tag, str(body.flightNo, 10), str(body.reason, 200) ?? 'Rebooked from Baggage Tracker'],
      );
    } else if (body.type === 'reassign') {
      const flight = str(body.flightNo, 10);
      const gate = str(body.gate, 4);
      if (!flight || !gate) return Response.json({ error: 'flightNo and gate are required' }, { status: 400 });
      rows = await q<{ RESULT: string }>(
        `CALL DEMO.AIRPORT.REASSIGN_GATE(?, ?, ?)`,
        [flight, gate, str(body.reason, 200) ?? 'Reassigned from Airport Map'],
      );
    } else {
      return Response.json({ error: 'Unknown action type' }, { status: 400 });
    }
    const raw = rows[0] ? (Object.values(rows[0])[0] as string) : '{}';
    return Response.json(JSON.parse(raw));
  } catch (e) {
    return errorResponse(e, 'actions');
  }
}
