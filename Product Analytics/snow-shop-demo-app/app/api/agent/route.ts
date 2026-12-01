/**
 * Snow Shop CoWork — calls the Cortex Agent DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT through
 * SNOWFLAKE.CORTEX.DATA_AGENT_RUN and returns the answer text plus any SQL / result tables it ran.
 * POST /api/agent  { messages: [{ role: 'user' | 'assistant', text: string }] }
 */
import { errorResponse } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

type Msg = { role: 'user' | 'assistant'; text: string };
type ResultSet = { columns: string[]; rows: unknown[][] };

type Json = Record<string, unknown>;

function collect(node: unknown, out: { sql: string[]; tables: ResultSet[] }) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((n) => collect(n, out));
  const o = node as Json;
  if (typeof o.sql === 'string' && o.sql.trim()) out.sql.push(o.sql);
  const rs = o.result_set as Json | undefined;
  if (rs && Array.isArray(rs.data)) {
    const meta = (rs.resultSetMetaData as Json | undefined)?.rowType as { name: string }[] | undefined;
    out.tables.push({ columns: meta?.map((c) => c.name) ?? [], rows: (rs.data as unknown[][]).slice(0, 50) });
  }
  for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== rs) collect(v, out);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { messages?: Msg[]; lang?: string };
    const turkish = body.lang === 'tr';
    const history = (body.messages ?? [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-8);
    if (!history.length || history[history.length - 1].role !== 'user') {
      return Response.json({ error: turkish ? 'Önce bir soru sorun' : 'Ask a question first' }, { status: 400 });
    }
    const payload = JSON.stringify({
      messages: history.map((m, i) => {
        let text = m.text.slice(0, 2000);
        // Language is chosen per request: the latest user turn carries the instruction.
        if (turkish && i === history.length - 1) {
          text += '\n\n(Lütfen yanıtını Türkçe ver. Para birimi USD; tablo ve kolon adlarını değiştirme.)';
        }
        return { role: m.role, content: [{ type: 'text', text }] };
      }),
    });
    const started = Date.now();
    const res = await snowflake.query<Record<string, unknown>>(
      `SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT', ?) AS RESP`,
      { binds: [payload] } as never,
    );
    const raw = res.rows[0]?.RESP;
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { content?: Json[] };
    const content = parsed?.content ?? [];
    const text = content
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('\n\n')
      .trim();
    const out = { sql: [] as string[], tables: [] as ResultSet[] };
    content.filter((c) => c.type === 'tool_result').forEach((c) => collect(c, out));
    return Response.json({
      text:
        text ||
        (turkish
          ? 'Bu soru için yanıt bulamadım — metrik ve zaman aralığı belirterek tekrar deneyin.'
          : 'I could not find an answer for that — try rephrasing with a metric and a time range.'),
      sql: out.sql.slice(-1)[0] ?? null,
      table: out.tables.slice(-1)[0] ?? null,
      ms: Date.now() - started,
    });
  } catch (e) {
    return errorResponse(e, 'agent');
  }
}
