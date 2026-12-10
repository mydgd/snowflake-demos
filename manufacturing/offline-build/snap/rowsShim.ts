import { createHash } from 'node:crypto';
import fs from 'node:fs';
const MODE = process.env.SNAP_MODE!; // collect | replay
const qfile = __dirname + '/queries.json', rfile = __dirname + '/results.json';
const g = globalThis as any;
g.__q ??= {}; g.__r ??= MODE === 'replay' ? JSON.parse(fs.readFileSync(rfile, 'utf8')) : {};
export const key = (sql: string, b?: unknown[]) => createHash('md5').update(sql + JSON.stringify(b ?? [])).digest('hex');
export async function rows(sql: string, binds?: (string | number)[]) {
  const k = key(sql, binds);
  if (MODE === 'collect') { g.__q[k] = { sql, binds: binds ?? [] }; return []; }
  if (!(k in g.__r)) throw new Error('missing ' + sql.slice(0, 80));
  return g.__r[k];
}
export function errorResponse(e: unknown) { console.error(e); return Response.json({ error: String(e) }, { status: 500 }); }
export const snowflake = { query: async () => ({ rows: [] }) };
export function dump() { fs.writeFileSync(qfile, JSON.stringify(g.__q)); }
