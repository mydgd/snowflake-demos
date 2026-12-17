import { errorResponse } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const AGENT = `${DS}.BORUSAN_SALES_ADVISOR`;
const AGENT_PATH = '/api/v2/databases/CUSTOM_DEMOS/schemas/BORUSAN_OTOMOTIV/agents/BORUSAN_SALES_ADVISOR:run';

type Turn = { role: 'user' | 'assistant'; text: string };
type Table = { columns: string[]; rows: unknown[][] };
type AgentMessage = { content?: Array<Record<string, any>> };

/** Pull answer text, SQL and result tables out of an agent response message. */
function digest(msg: AgentMessage) {
  const text: string[] = [];
  const sql: string[] = [];
  const tables: Table[] = [];
  const toTable = (rs: any): Table | null => {
    const cols = rs?.resultSetMetaData?.rowType?.map((c: { name: string }) => c.name);
    return cols && Array.isArray(rs.data) ? { columns: cols, rows: rs.data.slice(0, 50) } : null;
  };
  for (const c of msg.content ?? []) {
    if (c.type === 'text' && c.text) text.push(c.text);
    if (c.type === 'tool_result') {
      for (const part of c.tool_result?.content ?? []) {
        const j = part?.json;
        if (j?.sql) sql.push(j.sql);
        const t = j?.result_set && toTable(j.result_set);
        if (t) tables.push(t);
      }
    }
    if (c.type === 'table') {
      const t = toTable(c.table?.result_set);
      if (t) tables.push(t);
    }
  }
  return { answer: text.join('\n\n').trim(), sql: [...new Set(sql)], tables: tables.slice(0, 3) };
}

/** The final `response` event of the SSE stream carries the complete message. */
function parseSse(raw: string): AgentMessage | null {
  let event = '';
  let found: AgentMessage | null = null;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:') && event === 'response') {
      try {
        found = JSON.parse(line.slice(5).trim());
      } catch {
        /* partial line; keep scanning */
      }
    }
  }
  return found;
}

export async function POST(req: Request) {
  let body: { question?: string; lang?: string; history?: Turn[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const question = (body.question ?? '').trim().slice(0, 2000);
  if (!question) return Response.json({ error: 'question is required' }, { status: 400 });
  const lang = body.lang === 'en' ? 'en' : 'tr';

  const history = (body.history ?? []).slice(-6).filter((t) => t.text && (t.role === 'user' || t.role === 'assistant'));
  const messages = [
    ...history.map((t) => ({ role: t.role, content: [{ type: 'text', text: t.text.slice(0, 4000) }] })),
    { role: 'user', content: [{ type: 'text', text: `[lang=${lang}] ${question}` }] },
  ];
  const payload = JSON.stringify({ messages });

  // 1) Agent Run REST API (streaming); 2) fallback: SNOWFLAKE.CORTEX.DATA_AGENT_RUN via SQL.
  try {
    const res = await snowflake.fetch(AGENT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: payload,
      timeoutMs: 280_000,
    });
    if (res.ok) {
      const msg = parseSse(await res.text());
      if (msg) return Response.json({ ...digest(msg), via: 'rest' });
    } else {
      console.error('[advisor] REST status', res.status, (await res.text()).slice(0, 500));
    }
  } catch (e) {
    console.error('[advisor] REST call failed, falling back to SQL', e);
  }

  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(
      'select SNOWFLAKE.CORTEX.DATA_AGENT_RUN(?, ?) as r',
      { binds: [AGENT, payload] },
    );
    const raw = rows[0]?.R;
    const msg: AgentMessage = typeof raw === 'string' ? JSON.parse(raw) : (raw as AgentMessage);
    return Response.json({ ...digest(msg), via: 'sql' });
  } catch (e) {
    return errorResponse('advisor', e);
  }
}
