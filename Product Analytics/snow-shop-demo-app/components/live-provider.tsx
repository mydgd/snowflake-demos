'use client';

/**
 * Live mode: while the app is open (and the tab visible), POST /api/live every 5 seconds.
 * Each POST asks Snowflake to generate a fresh batch of clickstream events + service health snapshots, so the
 * data only streams while someone is watching. Turning live mode off stops the calls.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';

export type LiveEvent = {
  event_id: string;
  ts: string;
  event: string;
  platform: string;
  country: string;
  channel: string;
  category: string | null;
  product: string | null;
  revenue: number | null;
  latency: number;
};
export type ServiceSnap = {
  service_id: number;
  cluster: string;
  region: string;
  service: string;
  rps: number;
  capacity: number;
  util: number;
  latency: number;
  slo: number;
  errors: number;
  conversion: number;
  alert: string | null;
  ts: string;
};
export type LiveFeed = {
  totals: {
    events: number;
    revenue: number;
    orders: number;
    errors: number;
    sessions: number;
    carts: number;
    checkouts: number;
    active_5m: number;
    avg_latency: number | null;
    last_event: string | null;
  } | null;
  perMinute: { minute: string; events: number; revenue: number; orders: number; errors: number }[];
  recent: LiveEvent[];
  services: ServiceSnap[];
  byEvent: { event: string; n: number }[];
  byPlatform: { platform: string; events: number; orders: number; revenue: number }[];
  serverTime: string;
  generated?: boolean;
};

type LiveContextValue = {
  live: boolean;
  setLive: (v: boolean) => void;
  feed: LiveFeed | undefined;
  error: Error | null;
  /** Increments every time a new batch lands; pages can key refetches off it. */
  tick: number;
};

const LiveContext = createContext<LiveContextValue>({
  live: true,
  setLive: () => {},
  feed: undefined,
  error: null,
  tick: 0,
});

export const LIVE_INTERVAL_MS = 5000;

export function useLive() {
  return useContext(LiveContext);
}

export function LiveProvider({ children }: { children: React.ReactNode }) {
  const [live, setLiveState] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (localStorage.getItem('live') === 'off') setLiveState(false);
  }, []);

  const setLive = (v: boolean) => {
    setLiveState(v);
    localStorage.setItem('live', v ? 'on' : 'off');
  };

  const { data, error } = useQuery<LiveFeed>({
    queryKey: ['live', live],
    queryFn: async () => {
      const r = await fetch('/api/live', { method: live ? 'POST' : 'GET' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Live feed failed');
      return j;
    },
    refetchInterval: live ? LIVE_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (data) setTick((t) => t + 1);
  }, [data]);

  return (
    <LiveContext.Provider value={{ live, setLive, feed: data, error: error as Error | null, tick }}>
      {children}
    </LiveContext.Provider>
  );
}
