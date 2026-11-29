/**
 * POST /api/agent — proxy to the Cortex Agent REST API:
 *   POST /api/v2/databases/DEMO/schemas/AIRPORT/agents/AIRPORT_OPS_AGENT:run
 *
 * In the deployed service (SPCS) the request is authenticated with the service's OAuth session
 * token from /snowflake/session/token as `Authorization: Bearer <token>` against SNOWFLAKE_HOST.
 * Where no session token is mounted (local dev), it falls back to the SAR SDK's authenticated fetch.
 * Body: { messages: [{ role: "user" | "assistant", content: [{ type: "text", text }] }], lang?: "en" | "tr" }
 * With lang "tr" the last user turn gets a hidden instruction to answer in Turkish.
 */
import { readFile } from 'node:fs/promises';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const PATH = '/api/v2/databases/DEMO/schemas/AIRPORT/agents/AIRPORT_OPS_AGENT:run';
const TOKEN_FILE = '/snowflake/session/token';

type Content = { type: string; text?: string; tool_use?: { name?: string; input?: unknown }; tool_result?: { name?: string; content?: unknown } };

async function callAgent(payload: string): Promise<Response> {
  let token: string | null = null;
  try {
    token = (await readFile(TOKEN_FILE, 'utf8')).trim();
  } catch {
    token = null;
  }
  const host = process.env.SNOWFLAKE_HOST;
  if (token && host) {
    return fetch(`https://${host}${PATH}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: payload,
      signal: AbortSignal.timeout(280_000),
    });
  }
  return snowflake.fetch(PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: payload,
    timeoutMs: 280_000,
  }) as unknown as Promise<Response>;
}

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
    const res = await callAgent(JSON.stringify({ messages, stream: false }));
    const text = await res.text();
    if (!res.ok) {
      console.error(new Date().toISOString(), '[agent] HTTP', res.status, text.slice(0, 2000));
      return Response.json({ error: `The agent returned HTTP ${res.status}.` }, { status: 502 });
    }
    const body = JSON.parse(text) as { content?: Content[] };
    const content = body.content ?? [];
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
