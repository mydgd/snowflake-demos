/** Device telemetry: 7-day crash/FPS/latency by device and OS, plus the last 30 minutes of live device events. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const LIVE = `${S}.LIVE_GAME_EVENTS WHERE EVENT_TS >= DATEADD(minute, -30, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`;

export async function GET() {
  try {
    const [devices, os, liveDevices, fps, latency] = await Promise.all([
      rows(`SELECT h.DEVICE_MODEL device, h.PLATFORM platform, h.OS_VERSION os, d.TIER tier, h.SESSIONS sessions, h.CRASHES crashes,
              h.CRASH_RATE_PCT crash_pct, h.AVG_FPS fps, h.AVG_LATENCY_MS latency
            FROM ${S}.V_DEVICE_HEALTH h LEFT JOIN ${S}.DEVICES d ON d.DEVICE_MODEL = h.DEVICE_MODEL AND d.OS_VERSION = h.OS_VERSION
            ORDER BY h.CRASH_RATE_PCT DESC`),
      rows(`SELECT OS_VERSION os, PLATFORM platform, SUM(SESSIONS) sessions, ROUND(100 * DIV0(SUM(CRASHES), SUM(SESSIONS)), 2) crash_pct,
              ROUND(DIV0(SUM(AVG_FPS * SESSIONS), SUM(SESSIONS)), 1) fps
            FROM ${S}.V_DEVICE_HEALTH GROUP BY 1, 2 ORDER BY crash_pct DESC`),
      rows(`SELECT DEVICE_MODEL device, PLATFORM platform, COUNT(*) events, COUNT_IF(EVENT_NAME = 'app_crash') crashes,
              COUNT_IF(EVENT_NAME = 'session_start') sessions, ROUND(AVG(FPS)) fps, ROUND(AVG(LATENCY_MS)) latency
            FROM ${LIVE} GROUP BY 1, 2 ORDER BY events DESC`),
      rows(`SELECT LEAST(FLOOR(FPS / 10) * 10, 120) bucket, COUNT(*) n FROM ${LIVE} GROUP BY 1 ORDER BY 1`),
      rows(`SELECT COUNTRY_CODE country, ROUND(AVG(LATENCY_MS)) avg_ms, ROUND(APPROX_PERCENTILE(LATENCY_MS, 0.95)) p95_ms, COUNT(*) events
            FROM ${LIVE} GROUP BY 1 ORDER BY avg_ms DESC`),
    ]);
    return Response.json({ devices, os, liveDevices, fps, latency });
  } catch (e) {
    return errorResponse(e, 'devices');
  }
}
