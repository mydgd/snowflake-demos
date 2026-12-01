/** Allow-listed filter values for API routes. Values are bound, never concatenated into SQL. */
export const TITLE_NAMES: Record<string, string> = {
  '1': 'Snow Crush Saga',
  '2': 'Frost Legends',
  '3': 'Glacier Rush',
  '4': 'Idle Iceberg Tycoon',
};

export function titleParam(url: URL): { id: string; name: string } {
  const v = url.searchParams.get('title') ?? 'ALL';
  return v in TITLE_NAMES ? { id: v, name: TITLE_NAMES[v] } : { id: 'ALL', name: 'ALL' };
}

export function platformParam(url: URL): string {
  const v = url.searchParams.get('platform') ?? 'ALL';
  return v === 'iOS' || v === 'Android' ? v : 'ALL';
}
