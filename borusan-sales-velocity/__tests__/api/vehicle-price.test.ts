import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('../../lib/snowflake', () => ({ snowflake: { query: mocks.query } }));

import { POST } from '../../app/api/vehicle/[id]/price/route';

const call = (id: string, body: unknown) =>
  POST(new Request(`http://x/api/vehicle/${id}/price`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

describe('POST /api/vehicle/[id]/price', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('binds id, rounded price and clamped scores', async () => {
    mocks.query.mockResolvedValue({ rows: [{ SET_LISTING_PRICE: '{"vehicle_id":"V022101338","old_price":3340000,"new_price":3000000}' }] });
    const json = await (await call('V022101338', { price: 3000000.4, p7: 1.4, days: -2 })).json();
    expect(mocks.query.mock.calls[0][1]).toEqual({ binds: ['V022101338', 3000000, 1, 0] });
    expect(json).toEqual({ id: 'V022101338', oldPrice: 3340000, newPrice: 3000000 });
  });

  it('rejects bad ids and prices without querying', async () => {
    expect((await call("V1';--", { price: 3000000 })).status).toBe(400);
    expect((await call('V022101338', { price: '3000000' })).status).toBe(400);
    expect((await call('V022101338', { price: 10 })).status).toBe(400);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('maps procedure errors to 404 / 400', async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ SET_LISTING_PRICE: '{"error": "not_found"}' }] });
    expect((await call('V000000001', { price: 1000000 })).status).toBe(404);
    mocks.query.mockResolvedValueOnce({ rows: [{ SET_LISTING_PRICE: '{"error": "out_of_range"}' }] });
    expect((await call('V022101338', { price: 9000000 })).status).toBe(400);
  });

  it('returns a safe 500 when the query fails', async () => {
    mocks.query.mockRejectedValue(new Error('boom'));
    const res = await call('V022101338', { price: 3000000 });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/query failed/i);
  });
});
