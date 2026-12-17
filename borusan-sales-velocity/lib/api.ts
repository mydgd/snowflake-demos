import { isSarError } from '@snowflake/sar-sdk';

/** Map a Snowflake / SDK error to a safe JSON response. Full details go to the server log only. */
export function errorResponse(where: string, e: unknown, status = 500) {
  console.error(new Date().toISOString(), `[${where}]`, e);
  const code = isSarError(e) ? (e.details as { errorCode?: string } | undefined)?.errorCode : undefined;
  const message =
    code === '002003'
      ? 'Object does not exist or is not authorized.'
      : code === '003001'
        ? 'The app role does not have access to that.'
        : 'The query failed. Check the server log for details.';
  return Response.json({ error: message, code }, { status });
}

/** Snowflake returns NUMBER values as strings in JSON results. */
export function n(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}
