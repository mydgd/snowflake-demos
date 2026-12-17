import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('../../lib/snowflake', () => ({ snowflake: { query: mocks.query } }));

import { GET } from '../../app/api/vehicle/[id]/route';

const call = (id: string) => GET(new Request(`http://x/api/vehicle/${id}`), { params: Promise.resolve({ id }) });

const detail = {
  vehicle: {
    VEHICLE_ID: 'V022101338', BRAND: 'VOLKSWAGEN', MODEL_NAME: 'Tiguan', FUEL: 'Benzin', SEGMENT: 'VOLUME', MODEL_YEAR: 2026,
    LOCATION: 'İstanbul', MILEAGE_KM: 3110, TOTAL_DAMAGE: 0, DAMAGE_BAND: '0 - 10.000', PAINTED_PART_COUNT: 0,
    LOKAL_BOYALI_PART_COUNT: 0, DEGISEN_PART_COUNT: 0, LISTING_DATE: '2026-10-31', DAYS_IN_LISTING: 46,
    PRED_MEDIAN_DAYS_TO_SALE: 8.3, PRED_SOLD_7D_AT_LISTING: 0.4279, LIST_PRICE: 3340000, MARKET_PRICE: 3129500,
    PRICE_TO_MARKET_RATIO: 1.067, PRICE_CHANGE_COUNT: 1, CUM_PRICE_CHANGE_PCT: -0.0457, SUGGESTED_PRICE: 2975000,
    INSPECTION_JSON: { kaput: 'orijinal', tavan: 'boyali' },
  },
  price_history: [{ d: '2026-10-31', price: 3500000, market: 3314000 }],
  similar: {
    window_days: 90, n: 2413, median_price: 3170000, median_ratio: 1.016, median_days: 8,
    sales: [{ id: 'V002755624', year: 2026, km: 3110, damage: 13500, city: 'Antalya', date: '2026-11-19', price: 3190000, ratio: 0.985, days: 4, channel: 'Showroom' }],
  },
};

describe('GET /api/vehicle/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('passes the id as a bind and maps the JSON detail', async () => {
    mocks.query.mockResolvedValue({ rows: [{ VEHICLE_DETAIL: JSON.stringify(detail) }] });
    const json = await (await call('V022101338')).json();
    expect(mocks.query.mock.calls[0][1]).toEqual({ binds: ['V022101338'] });
    expect(json.vehicle).toMatchObject({ id: 'V022101338', brand: 'VOLKSWAGEN', daysListed: 46, suggested: 2975000, inspection: { tavan: 'boyali' } });
    expect(json.priceHistory[0]).toEqual({ d: '2026-10-31', price: 3500000, market: 3314000 });
    expect(json.similar).toMatchObject({ windowDays: 90, n: 2413, medianDays: 8 });
    expect(json.similar.sales[0]).toMatchObject({ id: 'V002755624', price: 3190000, channel: 'Showroom' });
  });

  it('rejects ids that are not vehicle ids without querying', async () => {
    for (const id of ["V1'; drop table t;--", 'abc', 'V12']) {
      const res = await call(id);
      expect(res.status).toBe(400);
    }
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('returns 404 when the vehicle is not in active inventory', async () => {
    mocks.query.mockResolvedValue({ rows: [{ VEHICLE_DETAIL: null }] });
    expect((await call('V000000001')).status).toBe(404);
  });

  it('returns a safe 500 when the query fails', async () => {
    mocks.query.mockRejectedValue(new Error('boom'));
    const res = await call('V022101338');
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/query failed/i);
  });
});
