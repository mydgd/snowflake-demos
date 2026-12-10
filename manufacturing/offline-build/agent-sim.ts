/**
 * Simulated CoWork agent (stands in for the Cortex Agent DEMO.MANUFACTURING.MFG_AGENT).
 * Matches the question to an intent and answers from the embedded snapshot with text, the SQL it "ran" and a result table.
 */
import { DOCS_RE, docsAnswer } from './docs-sim';

type Row = Record<string, any>;
type Lang = 'en' | 'tr';
type Answer = { text: string; sql: string | null; table: { columns: string[]; rows: unknown[][] } | null };

const S = 'DEMO.MANUFACTURING';
const pct = (x: number | null | undefined, d = 1) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);
const num = (x: number | null | undefined) => (x == null ? '—' : Math.round(x).toLocaleString('en-US'));
const usd = (x: number | null | undefined) =>
  x == null ? '—' : Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `$${(x / 1e3).toFixed(1)}K` : `$${Math.round(x)}`;
const r = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

const CITY_TR: Record<string, string> = { Izmir: 'İzmir' };
const norm = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');

function corr(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

const PROD30 = '/api/production?plant=ALL&type=ALL&days=30';
const OEE = 'DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN))*DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN))*DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY))';

type Intent = { id: string; re: RegExp; run: (q: string, L: Lang, s: Record<string, any>) => Answer };

const T = (L: Lang, en: string, tr: string) => (L === 'tr' ? tr : en);

const intents: Intent[] = [
  {
    id: 'vib-defect',
    re: /(vibration|titresim).*(defect|hata|kalite|quality)|(defect|hata).*(vibration|titresim)/,
    run: (q, L, s) => {
      const iot: Row[] = s[PROD30].iot;
      const nq = norm(q);
      const pick = iot.find((l) => {
        const [city, ...rest] = norm(l.line_name).split(' ');
        const kind = rest[0];
        return nq.includes(city) && (nq.includes(kind) || (kind === 'machining' && nq.includes('talas')) || (kind === 'final' && nq.includes('montaj')) || (kind === 'stamping' && nq.includes('pres')));
      }) ?? iot.find((l) => nq.includes(norm(l.line_name.split(' ')[0])));
      const c = corr(iot.map((l) => l.vib), iot.map((l) => l.rejected / Math.max(1, l.lots)));
      const rows = iot.map((l) => [l.line_name, l.vib, l.lots, l.rejected, r(l.rejected / Math.max(1, l.lots), 4)]);
      const focus = pick
        ? T(L, `**${pick.line_name}** averaged **${pick.vib} mm/s** vibration over the last 14 days with **${pick.rejected} of ${pick.lots}** inspection lots rejected.`,
               `**${pick.line_name}** son 14 günde ortalama **${pick.vib} mm/s** titreşimle çalıştı; **${pick.lots}** muayene partisinden **${pick.rejected}** tanesi reddedildi.`)
        : '';
      const hi = [...iot].sort((a, b) => b.vib - a.vib)[0];
      const verdict = c == null || Math.abs(c) < 0.3
        ? T(L, `Across all 12 lines the correlation between vibration and lot rejection rate is weak (r = ${c == null ? 'n/a' : c.toFixed(2)}), so vibration alone does not explain quality right now — defect rates are very low everywhere.`,
               `12 hat genelinde titreşim ile parti red oranı arasındaki korelasyon zayıf (r = ${c == null ? 'yok' : c.toFixed(2)}); şu an kaliteyi tek başına titreşim açıklamıyor — hata oranları her yerde çok düşük.`)
        : T(L, `Across all 12 lines there is a ${c > 0 ? 'positive' : 'negative'} correlation between vibration and lot rejection rate (r = ${c.toFixed(2)}).`,
               `12 hat genelinde titreşim ile parti red oranı arasında ${c > 0 ? 'pozitif' : 'negatif'} bir korelasyon var (r = ${c.toFixed(2)}).`);
      return {
        text: [focus, verdict, T(L, `The highest-vibration line is **${hi.line_name}** at ${hi.vib} mm/s — worth watching as the press heads toward its vibration limit.`,
          `En yüksek titreşimli hat **${hi.line_name}** (${hi.vib} mm/s) — pres titreşim limitine yaklaştığı için izlenmeli.`)].filter(Boolean).join('\n\n'),
        sql: `SELECT LINE_NAME, ROUND(AVG(AVG_VIBRATION_MM_S),2) AS VIB, SUM(LOTS) AS LOTS, SUM(REJECTED_LOTS) AS REJECTED,\n       DIV0(SUM(REJECTED_LOTS), SUM(LOTS)) AS REJECT_RATE\nFROM ${S}.V_QUALITY_VS_IOT\nWHERE INSPECTION_DATE >= DATEADD(day, -14, CURRENT_DATE())\nGROUP BY LINE_NAME ORDER BY VIB DESC;`,
        table: { columns: ['LINE_NAME', 'VIB', 'LOTS', 'REJECTED', 'REJECT_RATE'], rows },
      };
    },
  },
  {
    id: 'lowest-oee',
    re: /(lowest|worst|en dusuk|kotu).*oee|oee.*(lowest|worst|en dusuk)|oee.*(line|hat)/,
    run: (_q, L, s) => {
      const lines: Row[] = [...s[PROD30].lines].sort((a, b) => a.oee - b.oee);
      const w = lines[0];
      const parts = [
        { k: T(L, 'availability', 'kullanılabilirlik'), v: w.availability },
        { k: T(L, 'performance', 'performans'), v: w.performance },
        { k: T(L, 'quality', 'kalite'), v: w.quality },
      ].sort((a, b) => a.v - b.v);
      const avgAvail = lines.reduce((a, l) => a + l.availability, 0) / lines.length;
      const plan = (s['/api/maintenance'].plan as Row[]).find((p) => p.line_id === w.line_id);
      return {
        text: [
          T(L, `**${w.line_name}** has the lowest OEE in the last 30 days at **${pct(w.oee)}** (A ${pct(w.availability)} × P ${pct(w.performance)} × Q ${pct(w.quality)}).`,
               `Son 30 günde en düşük OEE **${w.line_name}** hattında: **${pct(w.oee)}** (K ${pct(w.availability)} × P ${pct(w.performance)} × Kal ${pct(w.quality)}).`),
          T(L, `**Why:**\n\n- The weakest factor is ${parts[0].k} at ${pct(parts[0].v)} versus a fleet average availability of ${pct(avgAvail)}\n- ${w.downtime_h.toFixed(0)} hours of downtime were booked on this line in SAP confirmations (AFRU)\n- ${plan ? `IoT health of its worst machine, ${plan.worst_machine}, is ${plan.min_health}/100` : 'Machine health on this line is below fleet average'}`,
               `**Neden:**\n\n- En zayıf bileşen ${parts[0].k}: ${pct(parts[0].v)} (filo ortalama kullanılabilirlik ${pct(avgAvail)})\n- Bu hatta SAP onaylarında (AFRU) ${w.downtime_h.toFixed(0)} saat duruş kaydedildi\n- ${plan ? `En kötü makinesi ${plan.worst_machine} için IoT sağlık skoru ${plan.min_health}/100` : 'Hattaki makine sağlığı filo ortalamasının altında'}`),
          plan ? T(L, `**Recommended:** ${plan.action}.`, `**Öneri:** ${plan.action}.`) : '',
        ].filter(Boolean).join('\n\n'),
        sql: `SELECT LINE_NAME,\n       DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN)) AS AVAILABILITY,\n       DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN)) AS PERFORMANCE,\n       DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)) AS QUALITY,\n       ${OEE} AS OEE,\n       SUM(DOWNTIME_MIN)/60 AS DOWNTIME_H\nFROM ${S}.V_PRODUCTION_ENRICHED\nWHERE PROD_DATE > DATEADD(day, -30, (SELECT MAX(BUDAT) FROM ${S}.SAP_AFRU))\nGROUP BY LINE_NAME ORDER BY OEE LIMIT 5;`,
        table: { columns: ['LINE_NAME', 'AVAILABILITY', 'PERFORMANCE', 'QUALITY', 'OEE', 'DOWNTIME_H'], rows: lines.slice(0, 5).map((l) => [l.line_name, r(l.availability), r(l.performance), r(l.quality), r(l.oee), r(l.downtime_h, 1)]) },
      };
    },
  },
  {
    id: 'risk',
    re: /(risk|at risk|fail|failure|ariza|bakim|maintenance|health|saglik)/,
    run: (_q, L, s) => {
      const ms: Row[] = (s['/api/maintenance'].machines as Row[]).filter((m) => m.risk_level !== 'Healthy');
      const pred: Row[] = s['/api/predictive'].fleet;
      const top = pred.slice(0, 3);
      const bullets = ms.map((m) =>
        T(L, `- **${m.equipment_name}** (${m.line_name}) — ${m.risk_level}, health ${m.health}/100, vibration ${m.vib} mm/s vs ${m.vib_base} baseline; last PM ${m.last_pm} (${m.days_since_pm} days ago)`,
             `- **${m.equipment_name}** (${m.line_name}) — ${m.risk_level === 'Critical' ? 'Kritik' : 'Uyarı'}, sağlık ${m.health}/100, titreşim ${m.vib} mm/s (baz ${m.vib_base}); son önleyici bakım ${m.last_pm} (${m.days_since_pm} gün önce)`)).join('\n');
      const ml = top.map((p) => T(L, `- ${p.equipment_name}: ${pct(p.prob, 0)} 7-day failure probability, driven by ${p.driver_1.toLowerCase()}`,
        `- ${p.equipment_name}: 7 günlük arıza olasılığı ${pct(p.prob, 0)}, ana etken: ${p.driver_1.toLowerCase()}`)).join('\n');
      return {
        text: [
          T(L, `**${ms.length} machines** are flagged by IoT condition monitoring combined with SAP PM history:`, `IoT durum izleme ve SAP PM geçmişine göre **${ms.length} makine** risk altında:`),
          bullets,
          T(L, `The ML model MFG_FAILURE_MODEL additionally ranks these highest for the next 7 days:`, `MFG_FAILURE_MODEL ML modeli önümüzdeki 7 gün için şunları en yüksek riskte görüyor:`),
          ml,
          T(L, `Raise PM notifications for the critical machines from the **Maintenance** page — they flow back to SAP as QMEL notifications.`, `Kritik makineler için **Bakım** sayfasından PM bildirimi açın — SAP’ye QMEL bildirimi olarak gider.`),
        ].join('\n\n'),
        sql: `SELECT EQUIPMENT_NAME, LINE_NAME, RISK_LEVEL, HEALTH_SCORE, VIB_RECENT_MM_S, VIB_BASELINE_MM_S,\n       LAST_PM_DATE, DAYS_SINCE_PM, FAILURE_PROB_7D, RECOMMENDED_ACTION\nFROM ${S}.V_MACHINE_HEALTH\nWHERE RISK_LEVEL <> 'Healthy'\nORDER BY HEALTH_SCORE;`,
        table: { columns: ['EQUIPMENT_NAME', 'LINE_NAME', 'RISK_LEVEL', 'HEALTH_SCORE', 'VIB_RECENT_MM_S', 'LAST_PM_DATE', 'DAYS_SINCE_PM', 'FAILURE_PROB_7D'], rows: ms.map((m) => [m.equipment_name, m.line_name, m.risk_level, m.health, m.vib, m.last_pm, m.days_since_pm, m.failure_prob]) },
      };
    },
  },
  {
    id: 'capacity',
    re: /(capacity|kapasite|over ?load|utili[sz]ation|shift|vardiya)/,
    run: (_q, L, s) => {
      const plan: Row[] = s['/api/maintenance'].plan;
      const over = plan.filter((p) => p.utilization > 1);
      return {
        text: [
          over.length
            ? T(L, `**${over.length} line${over.length > 1 ? 's are' : ' is'} over capacity** in the next 30 days based on the ML forecast:`, `ML tahminine göre önümüzdeki 30 günde **${over.length} hat kapasitenin üzerinde**:`)
            : T(L, 'No line is over capacity in the next 30 days.', 'Önümüzdeki 30 günde kapasitenin üzerinde hat yok.'),
          over.map((p) => T(L, `- **${p.line_name}** — ${pct(p.utilization, 0)} utilization, gap ${num(p.gap)} units, ${p.extra_shifts} extra shifts needed (${p.priority})`,
            `- **${p.line_name}** — kullanım ${pct(p.utilization, 0)}, açık ${num(p.gap)} adet, ${p.extra_shifts} ek vardiya gerekli (${p.priority})`)).join('\n'),
          over[0] ? T(L, `**Recommended for ${over[0].line_name}:** ${over[0].action}.`, `**${over[0].line_name} için öneri:** ${over[0].action}.`) : '',
        ].filter(Boolean).join('\n\n'),
        sql: `SELECT LINE_NAME, FORECAST_30D_QTY, CAPACITY_30D_QTY, UTILIZATION, CAPACITY_GAP_QTY, EXTRA_SHIFTS_NEEDED, PRIORITY, RECOMMENDED_ACTION\nFROM ${S}.PRODUCTION_ACTION_PLAN\nORDER BY UTILIZATION DESC;`,
        table: { columns: ['LINE_NAME', 'FORECAST_30D_QTY', 'CAPACITY_30D_QTY', 'UTILIZATION', 'CAPACITY_GAP_QTY', 'EXTRA_SHIFTS_NEEDED', 'PRIORITY'], rows: [...plan].sort((a, b) => b.utilization - a.utilization).map((p) => [p.line_name, p.forecast_30d, p.capacity_30d, p.utilization, p.gap, p.extra_shifts, p.priority]) },
      };
    },
  },
  {
    id: 'stock',
    re: /(raw material|stock|hammadde|stok|inventory|envanter|supplier|tedarik|reorder)/,
    run: (_q, L, s) => {
      const st: Row[] = s['/api/maintenance'].stock;
      const status: Row[] = s['/api/maintenance'].stockStatus;
      const oos = st.filter((x) => x.status === 'Out of Stock'), crit = st.filter((x) => x.status === 'Critical');
      const byPlant = new Map<string, Row[]>();
      st.forEach((x) => byPlant.set(x.plant_name, [...(byPlant.get(x.plant_name) ?? []), x]));
      const summary = status.map((x) => `${x.status}: ${x.n}`).join(' · ');
      return {
        text: [
          T(L, `Out of stock: **${oos.length}**, critical: **${crit.length}**, below reorder point: **${st.length - oos.length - crit.length}** (top 20 by value at risk). Full status — ${summary}.`,
               `Tükenen: **${oos.length}**, kritik: **${crit.length}**, yeniden sipariş noktasının altında: **${st.length - oos.length - crit.length}** (riskteki değere göre ilk 20). Tam durum — ${summary}.`),
          [...byPlant.entries()].map(([p, xs]) => `- **${p}**: ${xs.slice(0, 3).map((x) => `${x.material_name} (${x.cover} ${T(L, 'days cover', 'gün')}, ${x.status})`).join(', ')}`).join('\n'),
          T(L, `Highest value at risk: **${st[0]?.material_name}** at ${st[0]?.plant_name} — ${usd(st[0]?.at_risk)}; suggested order ${num(st[0]?.suggested)} from ${st[0]?.vendor} (lead time ${st[0]?.lead_time} days).`,
               `En yüksek riskteki değer: **${st[0]?.material_name}** (${st[0]?.plant_name}) — ${usd(st[0]?.at_risk)}; ${st[0]?.vendor} firmasından ${num(st[0]?.suggested)} adet sipariş önerilir (tedarik süresi ${st[0]?.lead_time} gün).`),
        ].join('\n\n'),
        sql: `SELECT PLANT_NAME, MATERIAL_NAME, VENDOR, ON_HAND_QTY, ON_ORDER_QTY, DAYS_OF_COVER, STOCK_STATUS, SUGGESTED_ORDER_QTY, VALUE_AT_RISK\nFROM ${S}.V_RAW_MATERIAL_STATUS\nWHERE STOCK_STATUS IN ('Out of Stock','Critical','Reorder')\nORDER BY DECODE(STOCK_STATUS,'Out of Stock',0,'Critical',1,2), VALUE_AT_RISK DESC\nLIMIT 20;`,
        table: { columns: ['PLANT_NAME', 'MATERIAL_NAME', 'VENDOR', 'ON_HAND_QTY', 'DAYS_OF_COVER', 'STOCK_STATUS', 'VALUE_AT_RISK'], rows: st.map((x) => [x.plant_name, x.material_name, x.vendor, x.on_hand, x.cover, x.status, x.at_risk]) },
      };
    },
  },
  {
    id: 'scrap',
    re: /(scrap|hurda|fire|waste|reject)/,
    run: (_q, L, s) => {
      const fam: Row[] = s[PROD30].families;
      const top: Row[] = s[PROD30].topScrap;
      const total = fam.reduce((a, f) => a + f.scrap_cost, 0);
      return {
        text: [
          T(L, `Scrap cost over the last 30 days was **${usd(total)}** across ${fam.length} product families:`, `Son 30 günde hurda maliyeti ${fam.length} ürün ailesinde toplam **${usd(total)}**:`),
          fam.map((f) => `- **${f.family}** — ${usd(f.scrap_cost)} (${num(f.scrap)} ${T(L, 'units', 'adet')}, ${pct(f.scrap_rate, 2)} ${T(L, 'scrap rate', 'hurda oranı')})`).join('\n'),
          T(L, `The single most expensive scrap material is **${top[0].material_name}** on ${top[0].line_name} at ${usd(top[0].scrap_cost)}.`,
               `En pahalı hurda malzemesi **${top[0].material_name}** (${top[0].line_name}): ${usd(top[0].scrap_cost)}.`),
        ].join('\n\n'),
        sql: `SELECT PRODUCT_FAMILY, SUM(SCRAP_QTY) AS SCRAP_QTY, SUM(SCRAP_COST) AS SCRAP_COST,\n       DIV0(SUM(SCRAP_QTY), SUM(PRODUCED_QTY)) AS SCRAP_RATE\nFROM ${S}.V_PRODUCTION_ENRICHED\nWHERE PROD_DATE > DATEADD(day, -30, (SELECT MAX(BUDAT) FROM ${S}.SAP_AFRU))\nGROUP BY PRODUCT_FAMILY ORDER BY SCRAP_COST DESC;`,
        table: { columns: ['PRODUCT_FAMILY', 'SCRAP_QTY', 'SCRAP_COST', 'SCRAP_RATE'], rows: fam.map((f) => [f.family, f.scrap, r(f.scrap_cost, 2), r(f.scrap_rate, 4)]) },
      };
    },
  },
  {
    id: 'forecast',
    re: /(forecast|tahmin|demand|talep|next month|gelecek|predict)/,
    run: (_q, L, s) => {
      const f = s['/api/forecast?line=ALL'];
      const tot = f.forecast.reduce((a: number, d: Row) => a + d.fc, 0);
      const lines: Row[] = [...f.lines].sort((a, b) => b.utilization - a.utilization);
      return {
        text: [
          T(L, `The Snowflake ML FORECAST model projects **${num(tot)} units** over the next ${f.forecast.length} days across all 12 lines (backtest WAPE ${pct(f.wape)}).`,
               `Snowflake ML FORECAST modeli önümüzdeki ${f.forecast.length} günde 12 hat genelinde **${num(tot)} adet** öngörüyor (geriye dönük test WAPE ${pct(f.wape)}).`),
          T(L, `Most loaded lines:`, `En yüklü hatlar:`),
          lines.slice(0, 4).map((l) => `- **${l.line_name}** — ${num(l.forecast_30d)} / ${num(l.capacity_30d)} (${pct(l.utilization, 0)})`).join('\n'),
          T(L, `Top drivers: ${f.features.slice(0, 3).map((x: Row) => x.feature).join(', ')}. Try the what-if levers in **Forecast Lab**.`,
               `Ana etkenler: ${f.features.slice(0, 3).map((x: Row) => x.feature).join(', ')}. **Tahmin Laboratuvarı**’ndaki senaryo kollarını deneyin.`),
        ].join('\n\n'),
        sql: `SELECT LINE_NAME, FORECAST_30D_QTY, CAPACITY_30D_QTY, UTILIZATION\nFROM ${S}.PRODUCTION_ACTION_PLAN ORDER BY UTILIZATION DESC;`,
        table: { columns: ['LINE_NAME', 'FORECAST_30D_QTY', 'CAPACITY_30D_QTY', 'UTILIZATION'], rows: lines.map((l) => [l.line_name, l.forecast_30d, l.capacity_30d, l.utilization]) },
      };
    },
  },
  {
    id: 'downtime',
    re: /(downtime|durus|breakdown|stoppage)/,
    run: (_q, L, s) => {
      const b: Row[] = s['/api/maintenance'].breakdowns;
      return {
        text: [
          T(L, `Maintenance activity in the last 90 days from SAP PM orders (AUFK):`, `SAP PM emirlerine (AUFK) göre son 90 gündeki bakım faaliyeti:`),
          b.map((x) => T(L, `- **${x.city}** — ${x.breakdowns} breakdowns, ${x.preventive} preventive orders completed, ${x.downtime_h} h downtime, ${usd(x.cost)} cost`,
            `- **${x.city}** — ${x.breakdowns} arıza, ${x.preventive} tamamlanan önleyici emir, ${x.downtime_h} sa duruş, ${usd(x.cost)} maliyet`)).join('\n'),
        ].join('\n\n'),
        sql: `SELECT p.ORT01 AS CITY, COUNT_IF(o.AUART='PM01') AS BREAKDOWNS, COUNT_IF(o.AUART='PM02' AND o.STATUS='TECO') AS PREVENTIVE,\n       SUM(IFF(o.STATUS='TECO', o.ACTUAL_COST_USD, 0)) AS COST, SUM(IFF(o.STATUS='TECO', o.DOWNTIME_HOURS, 0)) AS DOWNTIME_H\nFROM ${S}.SAP_AUFK o JOIN ${S}.SAP_T001W p ON p.WERKS = o.WERKS\nWHERE o.GSTRP >= DATEADD(day, -90, CURRENT_DATE())\nGROUP BY 1 ORDER BY 1;`,
        table: { columns: ['CITY', 'BREAKDOWNS', 'PREVENTIVE', 'COST', 'DOWNTIME_H'], rows: b.map((x) => [x.city, x.breakdowns, x.preventive, x.cost, x.downtime_h]) },
      };
    },
  },
  {
    id: 'plants',
    re: /(plant|fabrika|tesis|city|sehir|bursa|kocaeli|izmir|ankara|compare|karsilastir|output|uretim|production)/,
    run: (_q, L, s) => {
      const p: Row[] = s['/api/overview'].plants;
      const best = [...p].sort((a, b) => b.oee - a.oee)[0];
      return {
        text: [
          T(L, `Plant performance over the last 30 days (SAP production confirmations):`, `Son 30 günde fabrika performansı (SAP üretim onayları):`),
          p.map((x) => T(L, `- **${x.city}** — ${num(x.good)} good parts, ${usd(x.output_value)} output, OEE ${pct(x.oee)}, ${x.critical} critical machine(s)`,
            `- **${CITY_TR[x.city] ?? x.city}** — ${num(x.good)} sağlam parça, ${usd(x.output_value)} üretim değeri, OEE ${pct(x.oee)}, ${x.critical} kritik makine`)).join('\n'),
          T(L, `**${best.city}** leads on OEE.`, `OEE’de **${CITY_TR[best.city] ?? best.city}** önde.`),
        ].join('\n\n'),
        sql: `SELECT p.ORT01 AS CITY, SUM(e.GOOD_QTY) AS GOOD_QTY, SUM(e.OUTPUT_VALUE) AS OUTPUT_VALUE,\n       ${OEE.replace(/SUM\(/g, 'SUM(e.')} AS OEE\nFROM ${S}.SAP_T001W p JOIN ${S}.V_PRODUCTION_ENRICHED e ON e.PLANT_CODE = p.WERKS\nWHERE e.PROD_DATE > DATEADD(day, -30, (SELECT MAX(PROD_DATE) FROM ${S}.V_PRODUCTION_ENRICHED))\nGROUP BY 1 ORDER BY 1;`,
        table: { columns: ['CITY', 'GOOD_QTY', 'OUTPUT_VALUE', 'OEE'], rows: p.map((x) => [x.city, x.good, r(x.output_value, 2), r(x.oee)]) },
      };
    },
  },
  {
    id: 'oee',
    re: /(oee|kpi|availability|performance|quality|kalite|performans)/,
    run: (_q, L, s) => {
      const { cur, prev } = s['/api/overview'];
      const d = cur.oee - prev.oee;
      return {
        text: [
          T(L, `Fleet OEE for the last 30 days is **${pct(cur.oee)}**, ${d >= 0 ? 'up' : 'down'} ${pct(Math.abs(d))} points versus the prior 30 days.`,
               `Son 30 günde filo OEE’si **${pct(cur.oee)}**; önceki 30 güne göre ${pct(Math.abs(d))} puan ${d >= 0 ? 'arttı' : 'düştü'}.`),
          T(L, `- Availability ${pct(cur.availability)} (prev ${pct(prev.availability)})\n- Performance ${pct(cur.performance)} (prev ${pct(prev.performance)})\n- Quality ${pct(cur.quality)} (prev ${pct(prev.quality)})\n- Downtime ${num(cur.downtime_h)} h, scrap cost ${usd(cur.scrap_cost)}`,
               `- Kullanılabilirlik ${pct(cur.availability)} (önceki ${pct(prev.availability)})\n- Performans ${pct(cur.performance)} (önceki ${pct(prev.performance)})\n- Kalite ${pct(cur.quality)} (önceki ${pct(prev.quality)})\n- Duruş ${num(cur.downtime_h)} sa, hurda maliyeti ${usd(cur.scrap_cost)}`),
        ].join('\n\n'),
        sql: `SELECT IFF(PROD_DATE > DATEADD(day,-30,m.d),'cur','prev') AS PERIOD, ${OEE} AS OEE,\n       DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN)) AS AVAILABILITY, DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN)) AS PERFORMANCE,\n       DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)) AS QUALITY\nFROM ${S}.V_PRODUCTION_ENRICHED CROSS JOIN (SELECT MAX(PROD_DATE) d FROM ${S}.V_PRODUCTION_ENRICHED) m\nWHERE PROD_DATE > DATEADD(day,-60,m.d) GROUP BY 1;`,
        table: { columns: ['PERIOD', 'OEE', 'AVAILABILITY', 'PERFORMANCE', 'QUALITY'], rows: [cur, prev].map((x) => [x.p, r(x.oee), r(x.availability), r(x.performance), r(x.quality)]) },
      };
    },
  },
];

export function agentAnswer(question: string, L: Lang, snap: Record<string, any>, _history: unknown[]): Answer {
  const q = norm(question);
  if (DOCS_RE.test(q)) return docsAnswer(question, L, snap);
  const hit = intents.find((i) => i.re.test(q));
  if (hit) return hit.run(question, L, snap);
  return {
    text: T(L,
      `This is an offline demo, so CoWork answers from a snapshot of the Snow Factory data. I can help with:\n\n- OEE by line or plant, and why a line is underperforming\n- Machines at risk and their maintenance history\n- Vibration versus defect rate\n- Capacity versus the 30-day forecast\n- Raw material stock-outs\n- Scrap cost by product family\n- Downtime and breakdowns by plant\n- What machine manuals, SOPs and technician notes say about a fault\n\nTry rephrasing with one of these topics.`,
      `Bu çevrimdışı bir demo; CoWork Snow Factory verisinin bir anlık görüntüsünden yanıt veriyor. Şunlarda yardımcı olabilirim:\n\n- Hat veya fabrika bazında OEE ve bir hattın neden düşük kaldığı\n- Risk altındaki makineler ve bakım geçmişleri\n- Titreşim ile hata oranı ilişkisi\n- 30 günlük tahmine karşı kapasite\n- Hammadde stok tükenmeleri\n- Ürün ailesine göre hurda maliyeti\n- Fabrika bazında duruş ve arızalar\n- Makine kılavuzları, SOP’ler ve teknisyen notlarının bir arıza hakkında söyledikleri\n\nSorunuzu bu konulardan biriyle yeniden ifade edin.`),
    sql: null,
    table: null,
  };
}
