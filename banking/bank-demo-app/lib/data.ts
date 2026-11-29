/**
 * Server-only query helper. Runs owner's-rights SQL and normalises rows:
 * lower-case keys and numeric strings converted to numbers (the driver returns NUMBER as strings).
 */
import { snowflake } from '@/lib/snowflake';

export type Row = Record<string, string | number | boolean | null>;

const NUMERIC = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i;

function normalise(row: Record<string, unknown>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    const key = k.toLowerCase();
    if (typeof v === 'string' && NUMERIC.test(v)) out[key] = Number(v);
    else if (v === undefined) out[key] = null;
    else if (typeof v === 'object' && v !== null) out[key] = JSON.stringify(v);
    else out[key] = v as string | number | boolean | null;
  }
  return out;
}

export async function rows<T = Row>(sql: string, binds?: (string | number)[]): Promise<T[]> {
  const res = await snowflake.query<Record<string, unknown>>(sql, binds ? ({ binds } as never) : undefined);
  return res.rows.map(normalise) as T[];
}

export function errorResponse(e: unknown, label: string) {
  console.error(`${label} error:`, e);
  const cause = (e as { cause?: { message?: string } })?.cause?.message;
  return Response.json({ error: cause ?? (e instanceof Error ? e.message : 'Query failed') }, { status: 500 });
}
