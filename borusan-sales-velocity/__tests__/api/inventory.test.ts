import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('../../lib/snowflake', () => ({ snowflake: { query: mocks.query } }));

import { GET } from '../../app/api/inventory/route';

const row = {
  VEHICLE_ID: 'V1', BRAND: 'MINI', MODEL_NAME: 'Cooper 3 Kapi', FUEL: 'Dizel', MODEL_YEAR: '2026', LOCATION: 'Sakarya',
  MILEAGE_KM: '4080', DAYS_IN_LISTING: '39', PRED_MEDIAN_DAYS_TO_SALE: '9.1', OVERDUE_RATIO: '4.29', LIST_PRICE: '2720000',
  MARKET_PRICE: '2627500', PRICE_TO_MARKET_RATIO: '1.035', PRICE_CHANGE_COUNT: '0', SUGGESTED_PRICE: '2495000',
  PAINTED_PART_COUNT: '0', LOKAL_BOYALI_PART_COUNT: '0', DEGISEN_PART_COUNT: '0', TOTAL_DAMAGE: '0', TOTAL_COUNT: '1234',
};
// brand, sort, dir, status, city, fuel, 12 range bounds, then the row offset
const defaults = (over: Record<number, unknown> = {}) => {
  const b: unknown[] = [null, 'RISK', 'DESC', 'ALL', null, null, ...Array(12).fill(null), 0];
  for (const [i, v] of Object.entries(over)) b[Number(i)] = v;
  return { binds: b };
};
const binds = (i = 0) => mocks.query.mock.calls[i][1];

describe('GET /api/inventory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('passes the brand as a bind and maps rows plus the total count', async () => {
    mocks.query.mockResolvedValue({ rows: [row] });
    const json = await (await GET(new Request('http://x/api/inventory?brand=MINI'))).json();
    expect(binds()).toEqual(defaults({ 0: 'MINI' }));
    expect(json.total).toBe(1234);
    expect(json.items[0]).toMatchObject({ id: 'V1', brand: 'MINI', daysListed: 39, suggested: 2495000, ratio: 1.035 });
  });

  it('accepts any brand, upper-cased', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    const json = await (await GET(new Request('http://x/api/inventory?brand=Renault'))).json();
    expect(binds()).toEqual(defaults({ 0: 'RENAULT' }));
    expect(json).toEqual({ total: 0, page: 1, pageSize: 25, items: [] });
  });

  it('accepts a comma-separated brand list, de-duplicated and upper-cased', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await GET(new Request(`http://x/api/inventory?brand=${encodeURIComponent('bmw, MINI,LAND ROVER,BMW,x%;--')}`));
    expect(binds()).toEqual(defaults({ 0: 'BMW,MINI,LAND ROVER' }));
  });

  it('ignores values that are not brand names (no injection or wildcards, defaults to all brands)', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await GET(new Request("http://x/api/inventory?brand=x');drop table t;--"));
    expect(binds()).toEqual(defaults());
  });

  it('passes allowlisted sort, direction and status, defaults anything else', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await GET(new Request('http://x/api/inventory?sort=PRICE&dir=ASC&status=AT_RISK'));
    expect(binds(0)).toEqual(defaults({ 1: 'PRICE', 2: 'ASC', 3: 'AT_RISK' }));
    await GET(new Request('http://x/api/inventory?sort=list_price;drop&dir=sideways&status=EVERYTHING'));
    expect(binds(1)).toEqual(defaults());
  });

  it('passes city, fuel and numeric ranges; drops invalid values', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    const qs = 'city=İstanbul&fuel=Dizel&daysMin=10&daysMax=60&overdueMin=1.5&priceMin=1000000&priceMax=5000000'
      + '&ratioMax=1.1&yearMin=2018&yearMax=2024&kmMax=150000';
    await GET(new Request(`http://x/api/inventory?${encodeURI(qs)}`));
    expect(binds(0)).toEqual(defaults({ 4: 'İstanbul', 5: 'Dizel', 6: 10, 7: 60, 8: 1.5, 10: 1000000, 11: 5000000, 13: 1.1, 14: 2018, 15: 2024, 17: 150000 }));
    await GET(new Request("http://x/api/inventory?city=x';--&fuel=Kerosene&daysMin=abc&priceMax=-5&yearMin=1800"));
    expect(binds(1)).toEqual(defaults());
  });

  it('turns page into a row offset and ignores invalid pages', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    const json = await (await GET(new Request('http://x/api/inventory?page=3'))).json();
    expect(binds(0)).toEqual(defaults({ 18: 50 }));
    expect(json.page).toBe(3);
    await GET(new Request('http://x/api/inventory?page=-4'));
    await GET(new Request('http://x/api/inventory?page=abc'));
    expect(binds(1)).toEqual(defaults());
    expect(binds(2)).toEqual(defaults());
  });

  it('returns a safe 500 when the query fails', async () => {
    mocks.query.mockRejectedValue(new Error('boom'));
    const res = await GET(new Request('http://x/api/inventory'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/query failed/i);
  });
});
