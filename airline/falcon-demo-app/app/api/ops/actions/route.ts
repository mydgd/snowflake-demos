/**
 * Ops actions raised from the app. Every input is allow-listed and re-validated on the server.
 *   GATE      { flight_no }          → moves the flight to a free compatible gate (no flight within ±60 min) and logs the action
 *   CREW      { date, rank }         → calls in standby crew to cover the gap for that day and rank
 *   CAPACITY  { items: [{route_code, cabin_code}] } → submits the capacity-plan recommendation (7-day dedupe)
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const RANKS = ['Captain', 'First Officer', 'Cabin Crew'];

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      type?: string; flight_no?: string; date?: string; rank?: string; items?: { route_code?: string; cabin_code?: string }[];
    };

    if (body.type === 'GATE') {
      const flight = String(body.flight_no ?? '');
      if (!/^FW\d{4}$/.test(flight)) return Response.json({ error: 'Invalid flight' }, { status: 400 });
      const [f] = await rows(`SELECT flight_no, gate_id, aircraft_type, route_code, TO_CHAR(DATEADD(minute,delay_min,sched_ts),'YYYY-MM-DD HH24:MI:SS') est FROM DEMO.AIRLINE.FLIGHT_SCHEDULE WHERE flight_no = ?`, [flight]);
      if (!f) return Response.json({ error: 'Flight not found' }, { status: 404 });
      const [gate] = await rows(`SELECT g.gate_id FROM DEMO.AIRLINE.GATES g
          WHERE g.gate_id <> ? AND (? <> 'A380' OR g.max_aircraft = 'A380')
            AND NOT EXISTS (SELECT 1 FROM DEMO.AIRLINE.FLIGHT_SCHEDULE o WHERE o.gate_id = g.gate_id
                            AND ABS(DATEDIFF(minute, DATEADD(minute,o.delay_min,o.sched_ts), ?::TIMESTAMP_NTZ)) < 60)
          ORDER BY IFF(LEFT(g.gate_id,1) = LEFT(?,1),0,1), g.gate_id LIMIT 1`, [String(f.gate_id), String(f.aircraft_type), String(f.est), String(f.gate_id)]);
      if (!gate) return Response.json({ error: 'No free compatible gate in the next hour' }, { status: 409 });
      await rows(`UPDATE DEMO.AIRLINE.FLIGHT_SCHEDULE SET gate_id = ? WHERE flight_no = ?`, [String(gate.gate_id), flight]);
      await rows(`INSERT INTO DEMO.AIRLINE.OPS_ACTIONS (action_type, flight_no, route_code, from_value, to_value, detail, status)
          VALUES ('GATE', ?, ?, ?, ?, 'Gate reassigned to resolve conflict', 'DONE')`, [flight, String(f.route_code), String(f.gate_id), String(gate.gate_id)]);
      return Response.json({ ok: true, from: f.gate_id, to: gate.gate_id });
    }

    if (body.type === 'CREW') {
      const date = String(body.date ?? '');
      const rank = String(body.rank ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !RANKS.includes(rank)) return Response.json({ error: 'Invalid crew request' }, { status: 400 });
      const [c] = await rows(`SELECT required, available, sick, standby FROM DEMO.AIRLINE.CREW_ROSTER WHERE date_day = ?::DATE AND crew_rank = ?`, [date, rank]);
      if (!c) return Response.json({ error: 'Roster day not found' }, { status: 404 });
      const gap = Math.max(0, Number(c.required) - (Number(c.available) - Number(c.sick)));
      if (gap === 0) return Response.json({ ok: true, called: 0 });
      const called = Math.min(gap + 5, Number(c.standby));
      await rows(`UPDATE DEMO.AIRLINE.CREW_ROSTER SET available = available + ?, standby = standby - ? WHERE date_day = ?::DATE AND crew_rank = ?`, [called, called, date, rank]);
      await rows(`INSERT INTO DEMO.AIRLINE.OPS_ACTIONS (action_type, from_value, to_value, detail, status)
          VALUES ('CREW', ?, ?, ?, 'DONE')`, [rank, date, `Called in ${called} standby ${rank.toLowerCase()} for ${date}`]);
      return Response.json({ ok: true, called });
    }

    if (body.type === 'CAPACITY') {
      const items = (body.items ?? [])
        .filter((i) => /^DXB-[A-Z]{3}$/.test(String(i.route_code)) && ['F', 'J', 'Y'].includes(String(i.cabin_code)))
        .slice(0, 50);
      if (!items.length) return Response.json({ error: 'Nothing selected' }, { status: 400 });
      let created = 0;
      for (const i of items) {
        const res = await rows(`INSERT INTO DEMO.AIRLINE.OPS_ACTIONS (action_type, route_code, from_value, to_value, detail)
            SELECT 'CAPACITY', p.route_code, p.cabin_code, p.recommended_action,
              'Forecast LF ' || ROUND(p.forecast_load_factor*100) || '%, 30-day spill ' || p.spill_pax_30d || ' pax'
            FROM DEMO.AIRLINE.CAPACITY_PLAN p
            WHERE p.route_code = ? AND p.cabin_code = ?
              AND NOT EXISTS (SELECT 1 FROM DEMO.AIRLINE.OPS_ACTIONS a WHERE a.action_type='CAPACITY' AND a.route_code=p.route_code
                              AND a.from_value=p.cabin_code AND a.created_at >= DATEADD(day,-7,CURRENT_TIMESTAMP()))`,
          [String(i.route_code), String(i.cabin_code)]);
        created += Number((res[0] as Record<string, unknown> | undefined)?.['number of rows inserted'] ?? 0);
      }
      return Response.json({ ok: true, created });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (e) {
    return errorResponse(e, 'ops action');
  }
}
