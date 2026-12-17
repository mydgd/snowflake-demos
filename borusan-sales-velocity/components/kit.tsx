'use client';

/**
 * Surfaces shared with the Borusan Oto "Servis Zekâsı" app (Borusan_Oto_Demo): glass KPI cards,
 * glass panels, the dark hero banner and chip filters, so both demos look like one product.
 */
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

/** Counts up from 0 to `value` once on mount (respects reduced motion). */
export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const s = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min((t - start) / 900, 1);
      setShown(s + (value - s) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}

export function Kpi({
  label, value, format, hint, icon: Icon, accent = false, className,
}: {
  label: string;
  value: number | null | undefined;
  format: (n: number) => string;
  hint?: React.ReactNode;
  icon: LucideIcon;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('glass relative min-w-0 overflow-hidden rounded-2xl p-5 animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none', accent && 'glow-brand', className)}>
      {accent && <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-primary/25 blur-2xl" />}
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', accent ? 'bg-primary text-primary-foreground' : 'bg-primary/12 text-primary')}>
          <Icon className="h-4.5 w-4.5" />
        </span>
      </div>
      <div className="num mt-3 truncate text-3xl font-semibold">
        {value == null ? <Skeleton className="h-8 w-32" /> : <AnimatedNumber value={value} format={format} />}
      </div>
      {hint && <p className="mt-1.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Panel({
  title, subtitle, action, children, className, bodyClassName,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('glass min-w-0 rounded-2xl animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none', className)}>
      <header className="flex items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Dark gradient banner with the orange glow (always dark, in both themes). */
export function Hero({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('hero-gradient relative overflow-hidden rounded-3xl border border-white/5 p-6 text-white shadow-2xl sm:p-8', className)}>
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#f26522]/30 blur-3xl" />
      <div className="relative">{children}</div>
    </section>
  );
}

export function Eyebrow({ icon: Icon, children }: { icon?: LucideIcon; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ff9a62]">
      {Icon && <Icon className="h-3.5 w-3.5" />} {children}
    </p>
  );
}

export function ChipGroup<T extends string>({
  options, value, onChange, allLabel,
}: {
  options: { value: T; label: string; color?: string }[];
  value: T | '';
  onChange: (v: T | '') => void;
  allLabel: string;
}) {
  const base = 'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring';
  const on = 'border-primary bg-primary/15 text-primary';
  const off = 'border-border text-muted-foreground hover:text-foreground';
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" aria-pressed={value === ''} onClick={() => onChange('')} className={cn(base, value === '' ? on : off)}>{allLabel}</button>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn(base, value === o.value ? on : off)}>
          {o.color && <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: o.color }} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Semi-circular gauge (same form as RiskGauge in the service app): fill = 7-day sale probability. */
export function SpeedGauge({ value, label, text, size = 200 }: { value: number; label: string; text: string; size?: number }) {
  const r = 70;
  const len = Math.PI * r;
  const k = Math.min(Math.max(value / 0.7, 0), 1);          // 0..70% fills the arc
  const color = value >= 0.4 ? 'var(--risk-dusuk)' : value >= 0.25 ? 'var(--risk-orta)' : value >= 0.15 ? 'var(--risk-yuksek)' : 'var(--risk-kritik)';
  return (
    <svg viewBox="0 0 180 104" width={size} height={(size * 104) / 180} role="img" aria-label={`${label} ${text}`}>
      <path d="M20 94a70 70 0 0 1 140 0" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="14" strokeLinecap="round" />
      <path d="M20 94a70 70 0 0 1 140 0" fill="none" stroke={color} strokeWidth="14" strokeLinecap="round"
        strokeDasharray={`${len * k} ${len}`} style={{ transition: 'stroke-dasharray 600ms cubic-bezier(.2,.8,.2,1), stroke 300ms' }} />
      <text x="90" y="80" textAnchor="middle" className="num" fontSize="34" fontWeight="700" fill="#ffffff">{text}</text>
      <text x="90" y="100" textAnchor="middle" fontSize="9" fill="rgba(255,255,255,0.65)" letterSpacing="1.5">{label}</text>
    </svg>
  );
}
