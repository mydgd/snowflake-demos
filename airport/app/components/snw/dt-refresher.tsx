'use client';

import { useEffect } from 'react';

/** How often a visible page asks the server to refresh the airport dynamic tables. */
const REFRESH_MS = 45_000;

/**
 * Keeps DEMO.AIRPORT dynamic tables fresh only while someone is looking at the app: refreshes
 * on load, every REFRESH_MS while the tab is visible, and right away when it becomes visible
 * again. The server throttles, so many open tabs do not multiply refreshes. Renders nothing.
 */
export function DtRefresher() {
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;

    const refresh = () => {
      fetch('/api/refresh', { method: 'POST' }).catch((e) => console.warn('[dt-refresh]', e));
    };
    const start = () => {
      if (timer || document.visibilityState !== 'visible') return;
      refresh();
      timer = setInterval(refresh, REFRESH_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return null;
}
