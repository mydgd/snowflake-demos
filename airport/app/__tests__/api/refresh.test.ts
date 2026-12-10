import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../app/api/refresh/route';
import { DYNAMIC_TABLES, MIN_INTERVAL_MS, REPLAY_TICK_SQL } from '../../lib/dynamic-tables';

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock('../../lib/snowflake', () => ({
  snowflake: { query: mocks.query },
  asCaller: vi.fn(),
}));

const state = globalThis as typeof globalThis & { snwLastRefresh?: number };

describe('POST /api/refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    delete state.snwLastRefresh;
  });

  it('ticks the replay, then refreshes every airport dynamic table', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    const json = await (await POST()).json();

    expect(json.refreshed).toBe(true);
    expect(mocks.query.mock.calls.map((c) => c[0])).toEqual([
      REPLAY_TICK_SQL,
      ...DYNAMIC_TABLES.map((dt) => `ALTER DYNAMIC TABLE ${dt} REFRESH`),
    ]);
  });

  it('skips a refresh inside the throttle window', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    await POST();
    mocks.query.mockClear();

    const json = await (await POST()).json();
    expect(json.refreshed).toBe(false);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('refreshes again once the window has passed', async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    state.snwLastRefresh = Date.now() - MIN_INTERVAL_MS - 1;

    expect((await (await POST()).json()).refreshed).toBe(true);
  });

  it('returns 500 and releases the slot when a refresh fails', async () => {
    mocks.query.mockRejectedValue(new Error('boom'));
    const response = await POST();

    expect(response.status).toBe(500);
    expect(state.snwLastRefresh ?? 0).toBe(0);
  });
});
