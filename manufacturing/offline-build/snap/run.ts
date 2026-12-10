import fs from 'node:fs';
import { dump } from './rowsShim';
import * as overview from '../app/api/overview/route';
import * as production from '../app/api/production/route';
import * as forecast from '../app/api/forecast/route';
import * as maintenance from '../app/api/maintenance/route';
import * as predictive from '../app/api/predictive/route';
import * as plive from '../app/api/predictive/live/route';
import * as twin from '../app/api/twin/route';
import * as live from '../app/api/live/route';
const R = (u: string) => new Request('http://x' + u);
const out: Record<string, unknown> = {};
async function get(url: string, h: any) { const r = await h.GET(R(url)); out[url] = await r.json(); }
(async () => {
  await get('/api/overview', overview);
  for (const p of ['ALL','1000','2000','3000','4000']) for (const t of ['ALL','Machining','Stamping & Welding','Final Assembly']) for (const d of [30,90,365])
    await get(`/api/production?plant=${p}&type=${encodeURIComponent(t)}&days=${d}`, production);
  for (const l of ['ALL', ...Array.from({length:12},(_, i)=>String(i+1))]) await get(`/api/forecast?line=${l}`, forecast);
  await get('/api/maintenance', maintenance);
  await get('/api/predictive', predictive);
  for (let i = 1; i <= 48; i++) await get(`/api/predictive/live?eq=${i}`, plive);
  for (const p of ['1000','2000','3000','4000']) await get(`/api/twin?plant=${p}`, twin);
  await get('/api/live', live);
  if (process.env.SNAP_MODE === 'collect') dump(); else fs.writeFileSync(__dirname + '/snapshot.json', JSON.stringify(out));
  console.log('done', Object.keys(out).length);
})();
