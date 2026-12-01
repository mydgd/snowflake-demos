/**
 * POST /api/agent — calls the Cortex Agent DEMO.AIRPORT.AIRPORT_OPS_AGENT through
 * SNOWFLAKE.CORTEX.DATA_AGENT_RUN on the app's SAR SDK connection (no session token handling).
 * Body: { messages: [{ role: "user" | "assistant", content: [{ type: "text", text }] }], lang?: "en" | "tr" }
 * With lang "tr" the last user turn gets a hidden instruction to answer in Turkish.
 */
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const AGENT = 'DEMO.AIRPORT.AIRPORT_OPS_AGENT';

type Content = { type: string; text?: string; tool_use?: { name?: string; input?: unknown }; tool_result?: { name?: string; content?: unknown } };

export async function POST(req: Request) {
  type Msg = { role: string; content: { type: string; text?: string }[] };
  let messages: unknown;
  let lang: unknown;
  try {
    const body = await req.json();
    messages = body.messages;
    lang = body.lang;
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return Response.json({ error: 'messages must be a non-empty array' }, { status: 400 });
  }
  try {
    if (lang === 'tr') {
      const list = messages as Msg[];
      const last = list[list.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content)) {
        last.content = [...last.content, { type: 'text', text: '(Lütfen yanıtı Türkçe ver. Please answer in Turkish; keep flight numbers, gate ids and bag tags unchanged.)' }];
      }
    }
    const res = await snowflake.query<Record<string, unknown>>(
      `SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('${AGENT}', ?) AS RESP`,
      { binds: [JSON.stringify({ messages })] } as never,
    );
    const raw = res.rows[0]?.RESP;
    const body = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { content?: Content[] } | undefined;
    const content = body?.content ?? [];
    const answer = content
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('\n\n')
      .trim();
    const tools = content.filter((c) => c.type === 'tool_use').map((c) => c.tool_use?.name ?? 'tool');
    return Response.json({ answer: answer || 'The agent returned no text.', tools });
  } catch (e) {
    console.error(new Date().toISOString(), '[agent]', e);
    return Response.json({ error: 'Could not reach the Ops Copilot agent.' }, { status: 502 });
  }
}
