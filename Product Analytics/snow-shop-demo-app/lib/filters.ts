/** Allow-listed filter values for API routes. Values are bound, never concatenated into SQL. */
export const PLATFORMS = ['Web', 'iOS', 'Android'] as const;
export const REGIONS = ['North America', 'Europe', 'MEA', 'APAC'] as const;

export function platformParam(url: URL): string {
  const v = url.searchParams.get('platform') ?? 'ALL';
  return (PLATFORMS as readonly string[]).includes(v) ? v : 'ALL';
}

export function regionParam(url: URL): string {
  const v = url.searchParams.get('region') ?? 'ALL';
  return (REGIONS as readonly string[]).includes(v) ? v : 'ALL';
}

export function daysParam(url: URL, allowed: number[], fallback: number): number {
  const v = Number(url.searchParams.get('days'));
  return allowed.includes(v) ? v : fallback;
}
