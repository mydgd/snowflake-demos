'use client';

/**
 * Exploded inspection diagram (top view in the middle, right side above, left side below,
 * front on the left, rear on the right). Each of the 13 INSPECTION_JSON panels is a shape coloured by status.
 */
const STATUS_COLOR: Record<string, string> = {
  orijinal: 'var(--risk-dusuk)', lokal_boyali: 'var(--risk-orta)', boyali: 'var(--risk-yuksek)', degisen: 'var(--risk-kritik)',
};

/** Side profile (front at x≈90, wheels at the bottom); fender, doors and quarter as separate panels. */
const SIDE = {
  fender: 'M92,24 Q91,17 102,17 L150,17 L150,46 L95,46 Q90,38 92,24 Z',
  frontDoor: 'M150,17 L207,17 L207,46 L150,46 Z',
  rearDoor: 'M207,17 L262,17 L262,46 L207,46 Z',
  quarter: 'M262,17 L298,18 Q309,20 309,30 L308,46 L262,46 Z',
  glass: 'M152,17 L173,4 L248,4 L266,17',
};

export function InspectionDiagram({
  inspection, label, partName, statusName, frontLabel, rearLabel, rightLabel, leftLabel,
}: {
  inspection: Record<string, string>;
  label: string;
  partName: (part: string) => string;
  statusName: (status: string) => string;
  frontLabel: string; rearLabel: string; rightLabel: string; leftLabel: string;
}) {
  const st = (p: string) => inspection[p] ?? 'orijinal';
  const Panel = ({ part, d }: { part: string; d: string }) => {
    const s = st(part);
    return (
      <path d={d} fill={STATUS_COLOR[s]} fillOpacity={s === 'orijinal' ? 0.22 : 0.85}
        stroke="currentColor" strokeOpacity={0.55} strokeWidth={1.1} strokeLinejoin="round">
        <title>{`${partName(part)}: ${statusName(s)}`}</title>
      </path>
    );
  };
  const Wheel = ({ x }: { x: number }) => (
    <g>
      <circle cx={x} cy={46} r={12} fill="var(--background)" stroke="currentColor" strokeOpacity={0.6} strokeWidth={1.1} />
      <circle cx={x} cy={46} r={5} fill="none" stroke="currentColor" strokeOpacity={0.45} />
    </g>
  );
  const Side = ({ side }: { side: 'sag' | 'sol' }) => (
    <>
      <path d={SIDE.glass} fill="none" stroke="currentColor" strokeOpacity={0.45} strokeWidth={1.1} />
      <line x1={207} y1={4} x2={207} y2={17} stroke="currentColor" strokeOpacity={0.45} />
      <Panel part={`on_${side}_camurluk`} d={SIDE.fender} />
      <Panel part={`on_${side}_kapi`} d={SIDE.frontDoor} />
      <Panel part={`arka_${side}_kapi`} d={SIDE.rearDoor} />
      <Panel part={`arka_${side}_camurluk`} d={SIDE.quarter} />
      <Wheel x={122} />
      <Wheel x={282} />
    </>
  );
  const text = { fill: 'currentColor', fillOpacity: 0.55, fontSize: 9, letterSpacing: 1.2, fontWeight: 600 } as const;

  return (
    <svg viewBox="0 0 400 300" role="img" aria-label={label} className="w-full max-w-[420px] text-foreground">
      {/* right side (mirrored, like the reference: wheels on top) */}
      <g transform="translate(0,86) scale(1,-1)"><Side side="sag" /></g>
      <text x={200} y={12} textAnchor="middle" {...text}>{rightLabel}</text>

      {/* top view: bonnet, roof, boot lid */}
      <rect x={88} y={108} width={224} height={84} rx={24} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={1.1} />
      <Panel part="kaput" d="M94,122 Q90,150 94,178 L150,185 L150,115 Z" />
      <path d="M150,115 L168,113 L168,187 L150,185 Z" fill="none" stroke="currentColor" strokeOpacity={0.4} />
      <Panel part="tavan" d="M168,113 L250,113 Q254,150 250,187 L168,187 Q164,150 168,113 Z" />
      <path d="M250,113 L266,115 L266,185 L250,187" fill="none" stroke="currentColor" strokeOpacity={0.4} />
      <Panel part="bagaj" d="M266,115 L302,119 Q309,150 302,181 L266,185 Z" />

      {/* front view (left) and rear view (right) */}
      <rect x={36} y={114} width={34} height={72} rx={10} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={1.1} />
      <Panel part="on_tampon" d="M24,122 Q22,150 24,178 L38,182 L38,118 Z" />
      <circle cx={50} cy={126} r={5} fill="none" stroke="currentColor" strokeOpacity={0.45} />
      <circle cx={50} cy={174} r={5} fill="none" stroke="currentColor" strokeOpacity={0.45} />
      <rect x={330} y={114} width={34} height={72} rx={10} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={1.1} />
      <Panel part="arka_tampon" d="M362,118 L376,122 Q378,150 376,178 L362,182 Z" />
      <rect x={342} y={121} width={8} height={10} rx={2} fill="none" stroke="currentColor" strokeOpacity={0.45} />
      <rect x={342} y={169} width={8} height={10} rx={2} fill="none" stroke="currentColor" strokeOpacity={0.45} />
      <text {...text} transform="translate(12,150) rotate(-90)" textAnchor="middle">{frontLabel}</text>
      <text {...text} transform="translate(390,150) rotate(90)" textAnchor="middle">{rearLabel}</text>

      {/* left side */}
      <g transform="translate(0,214)"><Side side="sol" /></g>
      <text x={200} y={296} textAnchor="middle" {...text}>{leftLabel}</text>
    </svg>
  );
}
