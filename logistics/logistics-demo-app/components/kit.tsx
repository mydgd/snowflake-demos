'use client';

import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { DOW_EN, DOW_TR, MONTHS_EN, MONTHS_TR, getLang, tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type React from 'react';

/* ---------- formatting ---------- */

const isTr = () => getLang() === 'tr';
/** Fixed decimals with the language's decimal separator. */
const fx = (n: number, d: number) => (isTr() ? n.toFixed(d).replace('.', ',') : n.toFixed(d));
// Turkish short scales: B = bin (thousand), Mn = milyon, Mr = milyar.
const SCALE = () => (isTr() ? { k: ' B', m: ' Mn', b: ' Mr' } : { k: 'K', m: 'M', b: 'B' });

export function money(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const a = Math.abs(n);
  const s = SCALE();
  if (a >= 1e9) return `€${fx(n / 1e9, digits)}${s.b}`;
  if (a >= 1e6) return `€${fx(n / 1e6, digits)}${s.m}`;
  if (a >= 1e3) return `€${fx(n / 1e3, a >= 1e5 ? 0 : digits)}${s.k}`;
  return `€${fx(n, a < 100 ? 2 : 0)}`;
}

export function num(v: number | null | undefined, digits = 0): string {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const a = Math.abs(n);
  const s = SCALE();
  if (a >= 1e6) return `${fx(n / 1e6, 1)}${s.m}`;
  if (a >= 1e4) return `${fx(n / 1e3, 1)}${s.k}`;
  return n.toLocaleString(isTr() ? 'tr-TR' : 'en-US', { maximumFractionDigits: digits });
}

export function pct(v: number | null | undefined, digits = 1, signed = false): string {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const s = fx(Number(v) * 100, digits);
  const sign = signed && Number(v) > 0 ? '+' : '';
  return isTr() ? `${sign}%${s}` : `${sign}${s}%`;
}

/** Whole-euro amount with thousands separators, e.g. live revenue counter. */
export function euros(n: number): string {
  return `€${Math.round(n).toLocaleString(isTr() ? 'tr-TR' : 'en-US')}`;
}

export const monthNames = () => (isTr() ? MONTHS_TR : MONTHS_EN);
export const dayNames = () => (isTr() ? DOW_TR : DOW_EN);

export function shortDate(d: string): string {
  const [, m, day] = d.split('-');
  const name = monthNames()[Number(m) - 1];
  return isTr() ? `${Number(day)} ${name}` : `${name} ${Number(day)}`;
}

/* ---------- data ---------- */

export function useApi<T>(url: string, opts?: { refetchMs?: number; key?: unknown[] }) {
  return useQuery<T>({
    queryKey: [url, ...(opts?.key ?? [])],
    queryFn: async () => {
      const r = await fetch(url);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
      return j as T;
    },
    refetchInterval: opts?.refetchMs ?? false,
    placeholderData: (prev) => prev,
  });
}

/* ---------- layout ---------- */

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <main className={cn('mx-auto w-full max-w-[1400px] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8', className)}>
      {children}
    </main>
  );
}

export function Hero({
  eyebrow,
  title,
  lede,
  actions,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="rise flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {lede && <p className="max-w-3xl text-sm text-muted-foreground sm:text-base">{lede}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className,
  delay = 0,
  bodyClassName,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  delay?: number;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn('rise min-w-0 rounded-xl border bg-card text-card-foreground', className)}
      style={{ animationDelay: `${delay}ms` }}
    >
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="font-display text-base font-semibold tracking-tight">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Delta({ value, inverse = false, className }: { value: number | null | undefined; inverse?: boolean; className?: string }) {
  if (value == null || !Number.isFinite(value)) return <span className="text-muted-foreground">—</span>;
  const good = inverse ? value < 0 : value >= 0;
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-semibold tabular', good ? 'text-success' : 'text-risk', className)}>
      <Icon className="h-3.5 w-3.5" />
      {pct(Math.abs(value))}
    </span>
  );
}

export function Kpi({
  label,
  value,
  delta,
  hint,
  inverse,
}: {
  label: string;
  value: React.ReactNode;
  delta?: number | null;
  hint?: React.ReactNode;
  inverse?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="truncate font-display text-2xl font-semibold tracking-tight tabular">{value}</span>
        {delta !== undefined && <Delta value={delta} inverse={inverse} />}
      </div>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Loading({ h = 260 }: { h?: number }) {
  return <Skeleton className="w-full rounded-lg" style={{ height: h }} />;
}

export function Failed({ error }: { error: unknown }) {
  return (
    <EmptyState
      variant="error"
      title={tr("Couldn't load this data")}
      description={error instanceof Error ? error.message : tr('Check that DEMO.LOGISTICS exists and the app role can read it.')}
    />
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border bg-secondary/50 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            o.value === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="sr-only sm:not-sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-md border bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Region / segment select options, translated for display (values stay English). */
export const regionOptions = (all = true) => [
  ...(all ? [{ value: 'ALL', label: tr('All regions') }] : []),
  ...REGIONS.map((r) => ({ value: r, label: tr(r) })),
];
export const segmentOptions = (all = true) => [
  ...(all ? [{ value: 'ALL', label: tr('All segments') }] : []),
  ...SEGMENTS.map((c) => ({ value: c, label: tr(c) })),
];

export const REGIONS = ['Benelux', 'DACH', 'France', 'Italy', 'Iberia', 'CEE'];
export const SEGMENTS = ['E-commerce', 'FMCG', 'Automotive', 'Pharma'];
export const SERVICES = ['Express', 'Standard', 'Economy'];
export const CORRIDORS = ['Rhine', 'North Sea', 'Alpine', 'Pyrenees', 'East-West', 'Rhone', 'Iberia', 'Danube'];

/** Capacity status colour token. */
export const STATUS_COLOR: Record<string, string> = {
  Overloaded: 'var(--risk)',
  Critical: 'var(--chart-4)',
  Watch: 'var(--chart-2)',
  Healthy: 'var(--success)',
  Underused: 'var(--chart-5)',
};
