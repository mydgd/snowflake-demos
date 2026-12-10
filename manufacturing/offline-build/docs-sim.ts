/**
 * Simulated unstructured source: OEM machine manuals, plant SOPs and technician work-order notes,
 * as if parsed with AI_PARSE_DOCUMENT, chunked and indexed in a Cortex Search service.
 * Retrieval is a simple keyword score over the chunks below; the answer is grounded in them plus live IoT/SAP data.
 */
type Row = Record<string, any>;
type Lang = 'en' | 'tr';
export type Chunk = { doc: string; type: 'Manual' | 'SOP' | 'Work order note'; eqType: string; section: string; page: number; text: string; tr: string; kw: string[] };

const SEARCH = 'DEMO.MANUFACTURING.MFG_DOCS_SEARCH';

export const DOCS: Chunk[] = [
  { doc: 'Schuler_MSD_Servo_Press_Operating_Manual_v4.2.pdf', type: 'Manual', eqType: 'Hydraulic Press', section: '9.3 Vibration alarms (ISO 10816)', page: 212,
    text: 'Vibration above 7.1 mm/s RMS on the main ram is Zone D: stop the press within one shift. The most common causes are worn ram guide (gib) liners, loose tie-rod nuts and main motor bearing damage. Check gib clearance first; nominal 0.05–0.10 mm, replace liners above 0.25 mm.',
    tr: 'Ana koçta 7,1 mm/s RMS üzeri titreşim Bölge D’dir: presi bir vardiya içinde durdurun. En yaygın nedenler aşınmış koç kılavuz (gib) astarları, gevşek bağlantı çubuğu somunları ve ana motor rulman hasarıdır. Önce gib boşluğunu kontrol edin; nominal 0,05–0,10 mm, 0,25 mm üzerinde astarları değiştirin.',
    kw: ['vibration', 'titresim', 'alarm', 'ram', 'gib', 'bearing', 'rulman', 'stop', 'press', 'pres'] },
  { doc: 'Schuler_MSD_Servo_Press_Operating_Manual_v4.2.pdf', type: 'Manual', eqType: 'Hydraulic Press', section: '11.2 Hydraulic oil temperature', page: 248,
    text: 'Oil temperature must stay below 60 °C at the tank. Above 65 °C seal life drops sharply. Verify cooler flow (min 40 l/min), clean the return filter (Δp > 2.5 bar) and check oil level. Oil grade HLP 46.',
    tr: 'Tank yağ sıcaklığı 60 °C’nin altında kalmalıdır. 65 °C üzerinde conta ömrü hızla düşer. Soğutucu debisini (min 40 l/dk) doğrulayın, dönüş filtresini temizleyin (Δp > 2,5 bar) ve yağ seviyesini kontrol edin. Yağ sınıfı HLP 46.',
    kw: ['temperature', 'sicaklik', 'overheat', 'asiri', 'oil', 'yag', 'hydraulic', 'hidrolik', 'cooler', 'press', 'pres'] },
  { doc: 'SOP-MNT-014_Press_Gib_Liner_Replacement.docx', type: 'SOP', eqType: 'Hydraulic Press', section: 'Procedure steps 1–12', page: 3,
    text: 'Lock-out/tag-out (LOTO) the press and lower the ram onto safety blocks. Remove the 8 gib bolts, measure clearance at 4 points, fit new liner kit SAP material RM-0041, torque bolts to 180 Nm in a cross pattern. Planned duration 4 h, 2 technicians. Record readings in the SAP PM order.',
    tr: 'Presi kilitleyip etiketleyin (LOTO) ve koçu emniyet bloklarına indirin. 8 gib cıvatasını sökün, boşluğu 4 noktada ölçün, yeni astar kiti SAP malzemesi RM-0041’i takın, cıvataları çapraz sırayla 180 Nm’ye sıkın. Planlanan süre 4 saat, 2 teknisyen. Ölçümleri SAP PM emrine kaydedin.',
    kw: ['procedure', 'prosedur', 'replace', 'degistir', 'gib', 'liner', 'astar', 'sop', 'how', 'nasil', 'repair', 'onarim', 'press', 'pres', 'vibration', 'titresim'] },
  { doc: 'WO-4000318 technician notes (SAP PM01, Bursa)', type: 'Work order note', eqType: 'Hydraulic Press', section: 'Breakdown 2026-09-14', page: 1,
    text: 'Ram vibration alarm after night shift. Found gib clearance 0.31 mm on the operator side and one loose tie-rod nut. Replaced liners, re-torqued. Vibration back to 2.4 mm/s. Downtime 6.5 h. Recommend clearance check every 500 operating hours.',
    tr: 'Gece vardiyası sonrası koç titreşim alarmı. Operatör tarafında gib boşluğu 0,31 mm ve bir gevşek bağlantı çubuğu somunu bulundu. Astarlar değiştirildi, yeniden torklandı. Titreşim 2,4 mm/s’ye döndü. Duruş 6,5 saat. Her 500 çalışma saatinde boşluk kontrolü önerilir.',
    kw: ['vibration', 'titresim', 'gib', 'breakdown', 'ariza', 'history', 'gecmis', 'before', 'once', 'press', 'pres'] },
  { doc: 'DMG_MORI_DMU_Maintenance_Manual_EN.pdf', type: 'Manual', eqType: 'CNC Machining Center', section: '6.4 Spindle bearing condition', page: 133,
    text: 'Spindle vibration above 4.5 mm/s or bearing temperature above 70 °C indicates bearing pre-load loss or lubrication failure. Run the spindle warm-up program, check the oil-air lubrication unit and sample the spindle with the vibration analyser before replacing the cartridge.',
    tr: '4,5 mm/s üzeri iş mili titreşimi veya 70 °C üzeri rulman sıcaklığı, rulman ön yük kaybını veya yağlama arızasını gösterir. İş mili ısınma programını çalıştırın, yağ-hava yağlama ünitesini kontrol edin ve kartuşu değiştirmeden önce iş milini titreşim analizörüyle ölçün.',
    kw: ['spindle', 'is mili', 'bearing', 'rulman', 'vibration', 'titresim', 'temperature', 'sicaklik', 'cnc', 'machining', 'talas'] },
  { doc: 'Mazak_QTN_Lathe_Service_Guide.pdf', type: 'Manual', eqType: 'CNC Lathe', section: '8.1 Chuck and turret alarms', page: 97,
    text: 'Repeated turret indexing alarms are usually caused by coolant contamination of the clamp sensor. Clean the sensor, check coolant concentration (6–8 %) and verify hydraulic chuck pressure at 2.5 MPa.',
    tr: 'Tekrarlayan taret indeksleme alarmları genellikle kelepçe sensörünün soğutma sıvısıyla kirlenmesinden kaynaklanır. Sensörü temizleyin, soğutma sıvısı konsantrasyonunu (%6–8) kontrol edin ve hidrolik ayna basıncını 2,5 MPa’da doğrulayın.',
    kw: ['lathe', 'torna', 'turret', 'taret', 'chuck', 'ayna', 'alarm', 'coolant', 'cnc'] },
  { doc: 'ABB_IRB_Welding_Robot_Product_Manual.pdf', type: 'Manual', eqType: 'Robotic Welder', section: '5.7 Weld quality deviations', page: 176,
    text: 'Porosity and spatter increase when the contact tip is worn or shielding gas flow drops below 15 l/min. Replace the contact tip every 8 h of arc time, clean the nozzle and recalibrate the TCP after any collision.',
    tr: 'Kontak ucu aşındığında veya koruyucu gaz debisi 15 l/dk’nın altına düştüğünde gözeneklilik ve sıçrama artar. Kontak ucunu her 8 saatlik ark süresinde değiştirin, nozulu temizleyin ve her çarpışmadan sonra TCP’yi yeniden kalibre edin.',
    kw: ['weld', 'kaynak', 'welder', 'robot', 'quality', 'kalite', 'defect', 'hata', 'porosity', 'spatter', 'tip', 'gas', 'gaz'] },
  { doc: 'Durr_EcoRP_Paint_Robot_Manual.pdf', type: 'Manual', eqType: 'Paint Robot', section: '7.2 Atomizer bell speed', page: 141,
    text: 'Bell speed deviation over 5 % causes orange peel and film-build defects. Inspect bell cup for paint build-up, check turbine air bearing pressure (6 bar) and replace the bell cup every 1,000 h.',
    tr: '%5 üzeri çan hızı sapması portakal kabuğu ve film kalınlığı hatalarına yol açar. Çan kabını boya birikintisi açısından inceleyin, türbin hava yatağı basıncını (6 bar) kontrol edin ve çan kabını her 1.000 saatte değiştirin.',
    kw: ['paint', 'boya', 'atomizer', 'bell', 'can', 'defect', 'hata', 'robot'] },
  { doc: 'SOP-QA-007_Vibration_Defect_Escalation.docx', type: 'SOP', eqType: '*', section: 'Escalation matrix', page: 2,
    text: 'If a machine stays above its vibration limit for more than 2 consecutive readings, the line lead raises an SAP PM notification (priority 1 for Critical health) and quality places parts from the last 30 minutes on hold for 100 % inspection.',
    tr: 'Bir makine titreşim limitinin üzerinde art arda 2’den fazla okuma kalırsa hat sorumlusu bir SAP PM bildirimi açar (Kritik sağlıkta öncelik 1) ve kalite son 30 dakikanın parçalarını %100 kontrol için bekletir.',
    kw: ['vibration', 'titresim', 'escalation', 'eskalasyon', 'quality', 'kalite', 'hold', 'notification', 'bildirim', 'procedure', 'prosedur', 'sop'] },
];

const norm = (s: string) =>
  s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');

export const DOCS_RE = /(manual|handbook|documentation|document|sop|procedure|troubleshoot|work order note|technician note|kilavuz|el kitabi|dokuman|dokumantasyon|prosedur|talimat|teknisyen not|ne diyor|say about|says about)/;

export function docsAnswer(question: string, L: Lang, s: Record<string, any>) {
  const q = norm(question);
  const machines: Row[] = s['/api/maintenance'].machines;
  // Pick the machine: exact name in the question, else an equipment type mentioned, else the worst-health machine.
  const types = Array.from(new Set(machines.map((m) => m.equipment_type)));
  const named = machines.find((m) => q.includes(norm(m.equipment_name)));
  const typeHit = types.find((t) => q.includes(norm(t)) || (t === 'Hydraulic Press' && /\bpres/.test(q)) || (t === 'Robotic Welder' && /kaynak|weld/.test(q)));
  const m = named ?? [...machines].filter((x) => !typeHit || x.equipment_type === typeHit).sort((a, b) => a.health - b.health)[0];
  const words = q.split(/[^a-z0-9.]+/).filter((w) => w.length > 2);
  const scored = DOCS.map((d) => {
    let sc = d.eqType === m.equipment_type ? 3 : d.eqType === '*' ? 1 : 0;
    for (const k of d.kw) if (q.includes(k)) sc += 2;
    for (const w of words) if (norm(d.text).includes(w)) sc += 0.3;
    if (m.vib > (m.vib_base ?? 0) * 1.5 && d.kw.includes('vibration')) sc += 1.5;
    return { d, sc };
  }).filter((x) => x.sc > 2).sort((a, b) => b.sc - a.sc).slice(0, 4);
  const max = scored[0]?.sc ?? 1;
  const cite = (i: number) => `[${i + 1}]`;
  const T = (en: string, tr: string) => (L === 'tr' ? tr : en);
  const body = (c: Chunk) => (L === 'tr' ? c.tr : c.text);

  const top = scored[0]?.d;
  const sop = scored.findIndex((x) => x.d.type === 'SOP');
  const wo = scored.findIndex((x) => x.d.type === 'Work order note');
  const live = T(
    `**${m.equipment_name}** (${m.manufacturer}, ${m.line_name}) — live IoT: vibration **${m.vib} mm/s** (baseline ${m.vib_base}), temperature ${m.temp} °C / limit ${m.temp_limit} °C, health **${m.health}/100** (${m.risk_level}).`,
    `**${m.equipment_name}** (${m.manufacturer}, ${m.line_name}) — canlı IoT: titreşim **${m.vib} mm/s** (baz ${m.vib_base}), sıcaklık ${m.temp} °C / limit ${m.temp_limit} °C, sağlık **${m.health}/100** (${m.risk_level}).`,
  );
  const text = scored.length
    ? [
        live,
        T(`**What the documentation says:**`, `**Dokümantasyon ne diyor:**`),
        scored.map((x, i) => `- ${body(x.d)} ${cite(i)}`).join('\n'),
        T(
          `**Recommended next step:** ${top?.type === 'Manual' ? `follow ${top.section} of the OEM manual` : 'follow the procedure above'}${sop >= 0 ? `, executing ${scored[sop].d.doc.split('_')[0]} ${cite(sop)}` : ''}${wo >= 0 ? `. A similar breakdown was fixed this way before ${cite(wo)}` : ''}. Raise the PM notification from the Maintenance page so the work order carries these references.`,
          `**Önerilen adım:** ${top?.type === 'Manual' ? `OEM kılavuzunun ${top.section} bölümünü izleyin` : 'yukarıdaki prosedürü izleyin'}${sop >= 0 ? `, ${scored[sop].d.doc.split('_')[0]} uygulayın ${cite(sop)}` : ''}${wo >= 0 ? `. Benzer bir arıza daha önce bu şekilde giderildi ${cite(wo)}` : ''}. İş emrinin bu referansları taşıması için Bakım sayfasından PM bildirimi açın.`,
        ),
        T(`**Sources:**`, `**Kaynaklar:**`),
        scored.map((x, i) => `- ${cite(i)} ${x.d.doc} — ${x.d.section}, p. ${x.d.page}`).join('\n'),
      ].join('\n\n')
    : [live, T('I found no matching passages in the indexed manuals, SOPs or work-order notes. Try naming the machine type and the symptom (vibration, temperature, weld quality…).', 'Dizinlenmiş kılavuz, SOP ve iş emri notlarında eşleşen bölüm bulamadım. Makine tipini ve belirtiyi (titreşim, sıcaklık, kaynak kalitesi…) belirterek tekrar deneyin.')].join('\n\n');

  const query = `${m.equipment_type} ${question}`.replace(/'/g, "''").slice(0, 200);
  return {
    text,
    sql: `-- 1) Retrieve passages from parsed PDFs / DOCX (AI_PARSE_DOCUMENT -> chunks -> Cortex Search)\nSELECT PARSE_JSON(SNOWFLAKE.CORTEX.SEARCH_PREVIEW(\n  '${SEARCH}',\n  '{"query": "${query}",\n    "columns": ["DOC_NAME","DOC_TYPE","SECTION","PAGE","CHUNK"],\n    "filter": {"@eq": {"EQUIPMENT_TYPE": "${m.equipment_type}"}},\n    "limit": 4}'\n))['results'] AS RESULTS;\n\n-- 2) Ground the answer in live condition data\nSELECT EQUIPMENT_NAME, VIB_RECENT_MM_S, VIB_BASELINE_MM_S, TEMP_RECENT_C, HEALTH_SCORE, RISK_LEVEL\nFROM DEMO.MANUFACTURING.V_MACHINE_HEALTH WHERE EQUNR = '${m.equnr}';`,
    table: scored.length
      ? { columns: ['#', 'DOC_NAME', 'DOC_TYPE', 'SECTION', 'PAGE', 'SCORE', 'CHUNK'], rows: scored.map((x, i) => [i + 1, x.d.doc, x.d.type, x.d.section, x.d.page, Math.round((x.sc / max) * 1000) / 1000, body(x.d).slice(0, 110) + '…']) }
      : null,
  };
}
