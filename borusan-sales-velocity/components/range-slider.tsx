'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Two-handle range slider built from two overlaid native range inputs (keyboard and screen-reader friendly).
 * `scale="log"` spreads wide ranges such as prices. The value only commits on release (pointer up / key up),
 * so the table is not re-queried on every tick. A handle at either end means "no bound" for the caller.
 */
export function RangeSlider({
  label, min, max, step = 1, value, onCommit, format, scale = 'linear',
}: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: [number, number];
  onCommit: (v: [number, number]) => void;
  format: (v: number) => string;
  scale?: 'linear' | 'log';
}) {
  // Slider positions run 0..1000; map to values linearly or logarithmically.
  const N = 1000;
  const lo = scale === 'log' ? Math.log(Math.max(min, 1)) : min;
  const hi = scale === 'log' ? Math.log(Math.max(max, 1)) : max;
  const toPos = (v: number) => Math.round(((scale === 'log' ? Math.log(Math.max(v, 1)) : v) - lo) / (hi - lo || 1) * N);
  const toVal = (p: number) => {
    const x = lo + (p / N) * (hi - lo);
    const v = scale === 'log' ? Math.exp(x) : x;
    if (p <= 0) return min;
    if (p >= N) return max;
    return Math.min(max, Math.max(min, Math.round(v / step) * step));
  };

  const [pos, setPos] = useState<[number, number]>([toPos(value[0]), toPos(value[1])]);
  useEffect(() => {
    setPos([toPos(value[0]), toPos(value[1])]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value[0], value[1], min, max]);

  const posRef = useRef(pos);
  posRef.current = pos;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = () => {
    clearTimeout(timer.current);
    const p = posRef.current;
    const next: [number, number] = [toVal(p[0]), toVal(p[1])];
    if (next[0] !== value[0] || next[1] !== value[1]) onCommit(next);
  };
  // Arrow keys: wait until the user pauses so a burst of key presses sends one query.
  const commitSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(commit, 500);
  };
  const shown: [number, number] = [toVal(pos[0]), toVal(pos[1])];
  const left = (pos[0] / N) * 100;
  const right = (pos[1] / N) * 100;
  const active = pos[0] > 0 || pos[1] < N;
  const thumb =
    'pointer-events-none absolute inset-0 h-5 w-full appearance-none bg-transparent outline-none ' +
    '[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:cursor-grab ' +
    '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 ' +
    '[&::-webkit-slider-thumb]:border-[var(--primary)] [&::-webkit-slider-thumb]:bg-[var(--background)] [&::-webkit-slider-thumb]:shadow ' +
    '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:cursor-grab ' +
    '[&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[var(--primary)] [&::-moz-range-thumb]:bg-[var(--background)] ' +
    'focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-[var(--ring)]';

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span className={`num ${active ? 'text-primary font-semibold' : 'text-muted-foreground'}`}>
          {format(shown[0])} – {format(shown[1])}{pos[1] >= N ? '+' : ''}
        </span>
      </div>
      <div className="relative h-5">
        <div className="absolute top-1/2 h-1 w-full -translate-y-1/2 rounded-full bg-muted" />
        <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${left}%`, right: `${100 - right}%` }} />
        <input type="range" min={0} max={N} value={pos[0]} aria-label={`${label} min`} aria-valuetext={format(shown[0])}
          onChange={(e) => setPos(([, b]) => [Math.min(Number(e.target.value), b), b])}
          onPointerUp={commit} onKeyUp={commitSoon} onBlur={commit} className={thumb} style={{ zIndex: pos[0] > N - 50 ? 5 : 3 }} />
        <input type="range" min={0} max={N} value={pos[1]} aria-label={`${label} max`} aria-valuetext={format(shown[1])}
          onChange={(e) => setPos(([a]) => [a, Math.max(Number(e.target.value), a)])}
          onPointerUp={commit} onKeyUp={commitSoon} onBlur={commit} className={thumb} style={{ zIndex: 4 }} />
      </div>
    </div>
  );
}
