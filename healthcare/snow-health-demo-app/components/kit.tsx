'use client';

import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { DOW_EN, DOW_TR, MONTHS_EN, MONTHS_TR, getLang, tr } from '@/lib/i18n';
import { DEPT_LIST, REGION_LIST } from '@/lib/lists';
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
  if (a >= 1e9) return `₺${fx(n / 1e9, digits)}${s.b}`;
  if (a >= 1e6) return `₺${fx(n / 1e6, digits)}${s.m}`;
  if (a >= 1e3) return `₺${fx(n / 1e3, a >= 1e5 ? 0 : digits)}${s.k}`;
  return `₺${fx(n, a < 100 ? 2 : 0)}`;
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

/** Whole-lira amount with thousands separators, e.g. live revenue counter. */
export function dollars(n: number): string {
  return `₺${Math.round(n).toLocaleString(isTr() ? 'tr-TR' : 'en-US')}`;
}

export const monthNames = () => (isTr() ? MONTHS_TR : MONTHS_EN);
export const dayNames = () => (isTr() ? DOW_TR : DOW_EN);

export function shortDate(d: string | null | undefined): string {
  if (!d) return '—';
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
    <div className="rise hero-gradient flex flex-col gap-4 overflow-hidden rounded-2xl border border-white/10 px-6 py-6 sm:px-8 sm:py-7 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-highlight">{eyebrow}</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h1>
        {lede && <p className="max-w-3xl text-sm text-zinc-300 sm:text-base">{lede}</p>}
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
      className={cn('rise glass min-w-0 rounded-xl text-card-foreground', className)}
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
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="whitespace-nowrap font-display text-2xl font-semibold tracking-tight tabular">{value}</span>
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
      description={error instanceof Error ? error.message : tr('Check that DEMO.HEALTHCARE exists and the app role can read it.')}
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

/** Region / department / service-line options, translated for display (values stay as stored in Snowflake). */
export const regionOptions = () => [
  { value: 'ALL', label: tr('All regions') },
  ...REGION_LIST.map((r) => ({ value: r, label: tr(r) })),
];
export const deptOptions = () => [
  { value: 'ALL', label: tr('All departments') },
  ...DEPT_LIST.map((d) => ({ value: d, label: tr(d) })),
];
export const LINE_COLORS: Record<string, string> = {
  Acute: '#e11d48',
  Critical: '#8b5cf6',
  Medical: '#29b5e8',
  Surgical: '#eab308',
  Women: '#10b981',
};
export const lineColor = (l: string) => LINE_COLORS[l] ?? 'var(--chart-5)';
export const DEPT_COLORS: Record<string, string> = {
  Emergency: '#e11d48', ICU: '#8b5cf6', 'Internal Medicine': '#29b5e8', Pulmonology: '#0ea5e9', Cardiology: '#f43f5e', Neurology: '#6366f1',
  Oncology: '#a855f7', 'General Surgery': '#eab308', Orthopedics: '#f59e0b', Pediatrics: '#10b981', Maternity: '#14b8a6', Geriatrics: '#64748b',
};
export const deptColor = (d: string) => DEPT_COLORS[d] ?? 'var(--chart-5)';
/** Occupancy colour: green below 85%, amber to 95%, rose above. */
export const occColor = (o: number | null | undefined) => ((o ?? 0) >= 0.95 ? 'var(--risk)' : (o ?? 0) >= 0.85 ? 'var(--warning)' : 'var(--success)');
