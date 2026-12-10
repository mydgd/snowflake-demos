/**
 * Offline API: replaces window.fetch for /api/* with embedded Snowflake snapshots plus in-browser simulations
 * (live IoT stream, PM notifications, CoWork agent). Nothing leaves the page.
 */
import { agentAnswer } from './agent-sim';

type Row = Record<string, any>;
declare const __SNAPSHOT__: Record<string, any>;
declare const __MODELS__: Record<string, string>;
export const SNAP: Record<string, any> = __SNAPSHOT__;

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const hhmmss = (d = new Date()) => d.toTimeString().slice(0, 8);
const isoLocal = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
const uuid = () => (crypto as any).randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => ((Math.random() * 16) | (c === 'x' ? 0 : 8)).toString(16));

/* ---------------- live factory simulator ---------------- */

const PLANTS = ['1000', '2000', '3000', '4000'];
const CITY: Record<string, string> = {};
for (const p of SNAP['/api/overview'].plants) CITY[String(p.werks)] = p.city;

type Sim = {
  equipment_id: number; equnr: number; werks: string; zone_id: string; name: string; device_id: string; line_name: string;
  base_t: number; base_v: number; base_kw: number; t_lim: number; v_lim: number; risk: string;
  temp: number; vib: number; kw: number; status: string; alert: string | null; parts: number; stopTicks: number;
};
const machines: Sim[] = [];
for (const p of PLANTS) {
  for (const m of SNAP[`/api/twin?plant=${p}`].machines) {
    machines.push({
      equipment_id: m.equipment_id, equnr: m.equnr, werks: p, zone_id: m.zone_id, name: m.equipment_name, device_id: m.device_id, line_name: m.line_name,
      base_t: m.temp ?? 50, base_v: m.vib ?? 2, base_kw: m.kw ?? 20, t_lim: m.temp_limit ?? 80, v_lim: m.vib_limit ?? 7, risk: m.risk_level,
      temp: m.temp ?? 50, vib: m.vib ?? 2, kw: m.kw ?? 20, status: m.status ?? 'RUNNING', alert: m.alert ?? null, parts: 0, stopTicks: 0,
    });
  }
}
const byEq = new Map(machines.map((m) => [m.equipment_id, m]));

const lines: string[] = SNAP['/api/forecast?line=ALL'].lines.map((l: Row) => l.line_name);
const materials: string[] = Array.from(new Set<string>(SNAP['/api/production?plant=ALL&type=ALL&days=30'].topScrap.map((r: Row) => r.material))).concat(['SF-0009', 'FG-0004']);

const seed = SNAP['/api/live'];
let totalParts: number = seed.totals?.parts ?? 0;
let checks: number = seed.totals?.checks ?? 0;
let passes: number = Math.round(checks * (seed.totals?.fpy ?? 0.988));
let quality: Row[] = clone(seed.quality ?? []);
const perMinute = new Map<string, { parts: number; max_vib: number }>();
// Back-fill 30 minutes so the counter chart has history on first paint.
{
  const now = Date.now();
  for (let i = 30; i >= 1; i--) {
    const d = new Date(now - i * 60000);
    perMinute.set(d.toTimeString().slice(0, 5), { parts: Math.round(rnd(1150, 1450)), max_vib: r2(rnd(6.5, 9)) });
  }
}

const zoneState: Record<string, Row[]> = {};
const zoneHistory: Record<string, Row[]> = {};
for (const p of PLANTS) {
  zoneState[p] = clone(SNAP[`/api/twin?plant=${p}`].status);
  zoneHistory[p] = clone(SNAP[`/api/twin?plant=${p}`].history);
}
let lastEvent = new Date();

function alertFor(m: Sim): string | null {
  if (m.status === 'STOPPED') return 'Line stop - machine stopped';
  if (m.temp > m.t_lim) return 'Overheat';
  if (m.vib > m.v_lim) return 'Vibration anomaly';
  return null;
}

function step() {
  lastEvent = new Date();
  const ts = hhmmss(lastEvent);
  let tickParts = 0;
  let maxVib = 0;
  for (const m of machines) {
    // Unhealthy machines keep drifting around their elevated level; healthy ones stay near baseline.
    const drift = m.risk === 'Critical' ? 1.0 : m.risk === 'Warning' ? 0.5 : 0.18;
    m.vib = Math.max(0.2, r2(m.vib + (m.base_v - m.vib) * 0.3 + gauss() * drift));
    m.temp = r1(m.temp + (m.base_t - m.temp) * 0.3 + gauss() * 1.2);
    if (m.stopTicks > 0) { m.stopTicks--; if (!m.stopTicks) m.status = 'RUNNING'; }
    else if (Math.random() < 0.004) { m.status = 'STOPPED'; m.stopTicks = 3 + Math.floor(Math.random() * 6); }
    m.kw = m.status === 'STOPPED' ? r1(m.base_kw * 0.08) : r1(m.base_kw * (1 + gauss() * 0.06));
    m.parts = m.status === 'STOPPED' ? 0 : Math.max(0, Math.round(rnd(2, 7)));
    m.alert = alertFor(m);
    tickParts += m.parts;
    maxVib = Math.max(maxVib, m.vib);
  }
  totalParts += tickParts;
  const minute = lastEvent.toTimeString().slice(0, 5);
  const pm = perMinute.get(minute) ?? { parts: 0, max_vib: 0 };
  pm.parts += tickParts;
  pm.max_vib = Math.max(pm.max_vib, maxVib);
  perMinute.set(minute, pm);
  while (perMinute.size > 31) perMinute.delete(perMinute.keys().next().value!);

  const n = 10 + Math.floor(Math.random() * 16);
  for (let i = 0; i < n; i++) {
    const fail = Math.random() < 0.012;
    const measured = Math.round((50 + gauss() * (fail ? 0.12 : 0.02)) * 1000) / 1000;
    quality.unshift({ check_id: uuid(), ts, line_name: lines[Math.floor(Math.random() * lines.length)], matnr: materials[Math.floor(Math.random() * materials.length)], measured, result: fail ? 'FAIL' : 'PASS' });
    checks++;
    if (!fail) passes++;
  }
  quality = quality.slice(0, 8);

  for (const p of PLANTS) {
    zoneState[p] = zoneState[p].map((z) => {
      const ms = machines.filter((m) => m.werks === p && m.zone_id === z.zone_id);
      const alerting = ms.find((m) => m.alert);
      const out: Row = { ...z, ts };
      if (z.util != null) out.util = Math.max(40, Math.min(100, Math.round(z.util + gauss() * 3)));
      if (z.fill != null) out.fill = Math.max(20, Math.min(98, r1(z.fill + gauss() * 0.8)));
      if (z.trucks != null) out.trucks = Math.max(0, Math.min(4, z.trucks + (Math.random() < 0.15 ? (Math.random() < 0.5 ? -1 : 1) : 0)));
      if (ms.length) {
        out.vib = r2(Math.max(...ms.map((m) => m.vib)));
        out.temp = r1(ms.reduce((s, m) => s + m.temp, 0) / ms.length);
        if (ms.some((m) => m.status === 'STOPPED')) out.util = Math.min(out.util ?? 60, 55);
      }
      out.alert = alerting?.alert ?? null;
      out.status = alerting ? (alerting.alert!.startsWith('Line stop') ? 'ALERT' : 'WARNING') : 'OK';
      return out;
    });
    zoneHistory[p].push(...zoneState[p].map(({ ts: t, zone_id, util, vib, temp, fill, status }) => ({ ts: t, zone_id, util, vib, temp, fill, status })));
    zoneHistory[p] = zoneHistory[p].slice(-12 * 360);
  }
}

const ALERT_ORDER = (a: string) => (/^Line stop/i.test(a) ? 0 : /^Overheat/i.test(a) ? 1 : /^Vibration/i.test(a) ? 2 : 3);

function feed() {
  const ts = hhmmss(lastEvent);
  const recent = [...machines]
    .sort((a, b) => (a.alert ? 0 : 1) - (b.alert ? 0 : 1) || b.vib - a.vib)
    .slice(0, 12)
    .map((m) => ({ device_id: m.device_id, equipment: m.name, city: CITY[m.werks], temp: m.temp, vib: m.vib, kw: m.kw, status: m.status, alert: m.alert, ts }));
  const zones = SNAP;
  const alerts: Row[] = [];
  for (const p of PLANTS) {
    const names = new Map(zones[`/api/twin?plant=${p}`].zones.map((z: Row) => [z.zone_id, z.zone_name]));
    for (const z of zoneState[p]) if (z.alert) alerts.push({ werks: Number(p), city: CITY[p], zone_id: z.zone_id, zone_name: names.get(z.zone_id), alert: z.alert, ts });
  }
  alerts.sort((a, b) => ALERT_ORDER(a.alert) - ALERT_ORDER(b.alert) || a.city.localeCompare(b.city));
  return {
    totals: {
      parts: totalParts,
      running: machines.filter((m) => m.status === 'RUNNING').length,
      machines: machines.length,
      open_alerts: machines.filter((m) => m.alert).length,
      avg_vib: r2(machines.reduce((s, m) => s + m.vib, 0) / machines.length),
      checks,
      fpy: checks ? passes / checks : null,
      last_event: isoLocal(lastEvent),
    },
    perMinute: [...perMinute.entries()].map(([minute, v]) => ({ minute, parts: v.parts, max_vib: r2(v.max_vib) })),
    recent,
    quality,
    alerts: alerts.slice(0, 12),
    serverTime: new Date().toISOString(),
  };
}

/* ---------------- PM notifications ---------------- */

const notified = new Set<number>();
const newNotifications: Row[] = [];
function healthOf(equnr: number): Row | undefined {
  return SNAP['/api/maintenance'].machines.find((m: Row) => m.equnr === equnr);
}
function notify(equnrs: string[]) {
  const recentlyNotified = new Set<number>(SNAP['/api/maintenance'].machines.filter((m: Row) => m.notified).map((m: Row) => m.equnr));
  for (const e of equnrs.map(Number)) {
    if (notified.has(e) || recentlyNotified.has(e)) continue;
    const h = healthOf(e);
    if (!h) continue;
    notified.add(e);
    const d = new Date();
    newNotifications.unshift({
      qmnum: uuid(), created: `${isoLocal(d).slice(0, 10)} ${d.toTimeString().slice(0, 5)}`, equnr: e, equipment_name: h.equipment_name, werks: h.plant_code,
      priority: h.risk_level === 'Critical' ? '1-Very high' : h.risk_level === 'Warning' ? '2-High' : '3-Medium',
      text: `${h.action} | IoT ${h.device_id}: vibration ${h.vib} mm/s, temperature ${h.temp} C, health ${h.health}`.slice(0, 240),
      status: 'OUTBOUND_TO_SAP',
    });
  }
  const open = SNAP['/api/maintenance'].notifications.length + newNotifications.length;
  return { ok: true, requested: equnrs.length, open };
}

/* ---------------- routing ---------------- */

function get(path: string, qs: URLSearchParams): any {
  if (path === '/api/live') return feed();
  if (path === '/api/maintenance') {
    const d = clone(SNAP['/api/maintenance']);
    d.machines.forEach((m: Row) => { if (notified.has(m.equnr)) m.notified = true; });
    d.notifications = [...newNotifications, ...d.notifications].slice(0, 10);
    return d;
  }
  if (path === '/api/predictive') {
    const d = clone(SNAP['/api/predictive']);
    d.fleet.forEach((m: Row) => { if (notified.has(m.equnr)) m.notified = true; });
    return d;
  }
  if (path === '/api/predictive/live') {
    const eq = Number(qs.get('eq') ?? 5);
    const m = byEq.get(eq);
    if (!m) return null;
    return { equipment_id: eq, temp: m.temp, vib: m.vib, kw: m.kw, status: m.status, alert: m.alert, ts: hhmmss(lastEvent), is_live: true };
  }
  if (path === '/api/twin') {
    const p = PLANTS.includes(qs.get('plant') ?? '') ? qs.get('plant')! : '1000';
    const d = clone(SNAP[`/api/twin?plant=${p}`]);
    d.status = clone(zoneState[p]);
    d.history = clone(zoneHistory[p].slice(-12 * 60));
    d.machines = d.machines.map((x: Row) => {
      const m = byEq.get(x.equipment_id)!;
      const payload = JSON.stringify({ deviceId: m.device_id, metrics: { parts_count: m.parts, power_kw: m.kw, temperature_c: m.temp, vibration_mm_s: m.vib }, schema: 'telemetry.v2', status: m.status, ts: lastEvent.toISOString().slice(0, 19) + 'Z' }, null, 2);
      return { ...x, temp: m.temp, vib: m.vib, kw: m.kw, status: m.status, alert: m.alert, payload };
    });
    return d;
  }
  if (path === '/api/production') {
    const key = `/api/production?plant=${qs.get('plant') ?? 'ALL'}&type=${encodeURIComponent(qs.get('type') ?? 'ALL')}&days=${qs.get('days') ?? 30}`;
    return clone(SNAP[key] ?? SNAP['/api/production?plant=ALL&type=ALL&days=30']);
  }
  if (path === '/api/forecast') return clone(SNAP[`/api/forecast?line=${qs.get('line') ?? 'ALL'}`] ?? SNAP['/api/forecast?line=ALL']);
  if (path === '/api/query') return { service: { mode: 'service', result: { USER: 'OFFLINE_DEMO', ROLE: 'OFFLINE' } }, caller: { mode: 'caller', result: null }, callersRightsActive: false };
  if (path in SNAP) return clone(SNAP[path]);
  return undefined;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function installMockApi() {
  step();
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const mi = raw.indexOf('/models/');
    if (mi >= 0 && __MODELS__[raw.slice(mi + 8)]) {
      const bin = atob(__MODELS__[raw.slice(mi + 8)]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { status: 200 });
    }
    const url = new URL(raw, 'http://offline.local');
    if (!url.pathname.startsWith('/api/')) return realFetch(input as RequestInfo, init);
    const method = (init?.method ?? 'GET').toUpperCase();
    await wait(60 + Math.random() * 140);
    if (method === 'POST') {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.pathname === '/api/live') { step(); return json({ ...feed(), generated: true }); }
      if (url.pathname === '/api/maintenance/notify') {
        if (!body.equnrs?.length) return json({ error: 'No machines selected' }, 400);
        await wait(400);
        return json(notify(body.equnrs));
      }
      if (url.pathname === '/api/agent') {
        const started = Date.now();
        const msgs = (body.messages ?? []) as { role: string; text: string }[];
        const last = [...msgs].reverse().find((m) => m.role === 'user');
        if (!last) return json({ error: body.lang === 'tr' ? 'Önce bir soru sorun' : 'Ask a question first' }, 400);
        await wait(1400 + Math.random() * 1400);
        return json({ ...agentAnswer(last.text, body.lang === 'tr' ? 'tr' : 'en', SNAP, msgs), ms: Date.now() - started });
      }
    }
    const res = get(url.pathname, url.searchParams);
    if (res === undefined) return json({ error: `Offline demo: no data for ${url.pathname}` }, 404);
    return json(res);
  };
}
