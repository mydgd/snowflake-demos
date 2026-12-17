'use client';

import { useEffect } from 'react';

const EVERY_MS = 45_000; // below XS_WH's 60 s auto-suspend

/** Keeps the warehouse and the Python models warm while the app is open in a visible tab. */
export function Warmup() {
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const ping = () => fetch('/api/warmup').catch(() => {});
    const start = () => {
      if (timer) return;
      ping();
      timer = setInterval(ping, EVERY_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVis = () => (document.visibilityState === 'visible' ? start() : stop());
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return null;
}
