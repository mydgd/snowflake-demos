'use client';

/**
 * Live mode: while the app is open (and the tab visible), POST /api/live every 5 seconds.
 * Each POST asks Snowflake to generate a fresh batch of parcel scans, truck GPS moves and hub-sensor events, so the
 * data only streams while someone is watching. Turning live mode off stops the calls.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';

export type LiveFeed = {
  totals: { scans: number; parcels: number; revenue: number; exceptions: number; last_event: string | null } | null;
  perMinute: { minute: string; parcels: number; revenue: number }[];
  recent: {
    scan_id: string;
    ts: string;
    city: string;
    lane_code: string;
    service_level: string;
    segment: string;
    parcels: number;
    revenue_eur: number;
    scan_type: string;
  }[];
  scanTypes: { scan_type: string; parcels: number }[];
  alerts: { hub_id: number; city: string; zone_id: string; zone_name: string; alert: string; ts: string }[];
  trucks: { truck_id: number; plate: string; truck_type: string; status: string; delay_min: number; lane_code: string; origin_city: string; dest_city: string; lat: number; lon: number; progress: number }[];
  fleet: { trucks: number; en_route: number; delayed: number; at_dock: number } | null;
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
