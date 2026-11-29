'use client';

/**
 * SnowPort UI kit: status semantics, time formatting, glass Panel / Kpi, and a JSON fetch hook.
 * Times from the API are local airport time strings "YYYY-MM-DDTHH:MI:SS" (no zone) and are
 * formatted by slicing, never through Date, so the browser's zone cannot shift them.
 */
import { CountUp } from '@/components/count-up';
import { numberLocale, useT, type MsgKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import type React from 'react';

export function useJson<T>(key: unknown[], url: string | null, refetchMs?: number) {
  return useQuery<T>({
    queryKey: key,
    enabled: !!url,
    refetchInterval: refetchMs,
    queryFn: async () => {
      const r = await fetch(url as string);
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'Request failed');
      return body as T;
    },
  });
}

export const hhmm = (ts: string | null | undefined) => (ts ? ts.slice(11, 16) : '—');
export const toMs = (ts: string) => Date.UTC(+ts.slice(0, 4), +ts.slice(5, 7) - 1, +ts.slice(8, 10), +ts.slice(11, 13), +ts.slice(14, 16), +(ts.slice(17, 19) || 0));
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 19);
export const fmtInt = (v: number) => Math.round(v).toLocaleString(numberLocale);
export const fmt1 = (v: number) => v.toLocaleString(numberLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Percent with the locale's sign position: 46.9% (en) / %46,9 (tr). */
export const fmtPct = (v: number, digits = 1) => {
  const s = v.toLocaleString(numberLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return numberLocale === 'tr-TR' ? `%${s}` : `${s}%`;
};
export const fmt2 = (v: number) => v.toLocaleString(numberLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Flight status → semantic colour (CSS variable). Labels come from i18n `status.*`; `label` is the English fallback. */
export const STATUS_META: Record<string, { label: string; color: string }> = {
  SCHEDULED: { label: 'Scheduled', color: 'var(--muted-foreground)' },
  DELAYED: { label: 'Delayed', color: 'var(--warn)' },
  BOARDING: { label: 'Boarding', color: 'var(--brand)' },
  GATE_CLOSED: { label: 'Gate closed', color: 'var(--brand)' },
  TAXI_OUT: { label: 'Taxiing', color: 'var(--blue)' },
  TAKEOFF: { label: 'Take-off', color: 'var(--blue)' },
  DEPARTED: { label: 'Departed', color: 'var(--ok)' },
  APPROACH: { label: 'Approach', color: 'var(--violet)' },
  TAXI_IN: { label: 'Taxi-in', color: 'var(--blue)' },
  ON_BLOCK: { label: 'On block', color: 'var(--brand)' },
  ARRIVED: { label: 'Arrived', color: 'var(--ok)' },
  CANCELLED: { label: 'Cancelled', color: 'var(--risk)' },
};

/** Gate status on the map. Labels come from i18n `gate.*`. */
export const GATE_META = {
  FREE: { label: 'Free', color: 'var(--ok)' },
  OCCUPIED: { label: 'On stand', color: 'var(--blue)' },
  BOARDING: { label: 'Boarding', color: 'var(--brand)' },
  DELAYED: { label: 'Delayed', color: 'var(--warn)' },
  CONFLICT: { label: 'Conflict', color: 'var(--risk)' },
} as const;
export type GateState = keyof typeof GATE_META;

/** Renders a translated sentence, turning **value** segments into bold text. */
export function Rich({ text, boldClass = 'text-foreground' }: { text: string; boldClass?: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? <b key={i} className={boldClass}>{p.slice(2, -2)}</b> : p,
      )}
    </>
  );
}

/** Translated page header used by the server-rendered route pages. */
export function PageIntro({ eyebrow, title, intro }: { eyebrow: MsgKey; title: MsgKey; intro: MsgKey }) {
  const { t } = useT();
  return (
    <div>
      <p className="eyebrow text-brand">{t(eyebrow)}</p>
      <h1 className="mt-1 text-2xl font-semibold">{t(title)}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t(intro)}</p>
    </div>
  );
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <i className={cn('inline-block h-2 w-2 shrink-0 rounded-full', className)} style={{ background: color }} />;
}

export function Badge({ color, children, className }: { color: string; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', className)}
      style={{ background: `color-mix(in oklab, ${color} 16%, transparent)`, color }}
    >
      <Dot color={color} className="h-1.5 w-1.5" />
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string | null }) {
  const { tx } = useT();
  const m = STATUS_META[status ?? ''] ?? { label: status ?? '—', color: 'var(--muted-foreground)' };
  return <Badge color={m.color}>{tx(`status.${status}`, m.label)}</Badge>;
}

export function RiskBadge({ risk }: { risk: string }) {
  const { tx } = useT();
  const color = risk === 'HIGH' ? 'var(--risk)' : risk === 'MEDIUM' ? 'var(--warn)' : 'var(--ok)';
  return <Badge color={color}>{tx(`risk.${risk}`, risk.charAt(0) + risk.slice(1).toLowerCase())}</Badge>;
}

export function Panel({
  title,
  sub,
  chip,
  children,
  className,
  bodyClassName,
  delay = 0,
  id,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  chip?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  delay?: number;
  id?: string;
}) {
  return (
    <section id={id} className={cn('glass animate-rise min-w-0 p-5', className)} style={{ animationDelay: `${delay}ms` }}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-snug">{title}</h2>
          {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
        </div>
        {chip && (
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{chip}</span>
        )}
      </header>
      <div className={cn('min-w-0', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Kpi({
  label,
  value,
  format,
  hint,
  icon: Icon,
  accent,
  tone,
  delay = 0,
}: {
  label: string;
  value: number | null;
  format: (n: number) => string;
  hint: React.ReactNode;
  icon: LucideIcon;
  accent?: boolean;
  tone?: string;
  delay?: number;
}) {
  return (
    <div
      className={cn('glass animate-rise relative min-w-0 overflow-hidden p-5', accent && 'glow-brand')}
      style={{ animationDelay: `${delay}ms` }}
    >
      {accent && (
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full blur-2xl"
          style={{ background: 'color-mix(in oklab, var(--brand) 30%, transparent)' }}
        />
      )}
      <div className="relative flex items-center justify-between">
        <span className="label">{label}</span>
        <span
          className="flex h-9 w-9 items-center justify-center rounded-xl"
          style={
            accent
              ? { background: 'var(--brand)', color: '#06121a' }
              : { background: 'color-mix(in oklab, var(--brand) 12%, transparent)', color: 'var(--brand)' }
          }
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="num relative mt-3 text-[30px] font-semibold leading-none" style={tone ? { color: tone } : undefined}>
        {value === null ? '—' : <CountUp value={value} format={format} />}
      </div>
      <div className="relative mt-2 text-sm text-muted-foreground">{hint}</div>
    </div>
  );
}

export function LoadingBlock({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-muted/70', className)} />;
}

export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useT();
  return (
    <div className="rounded-xl border border-risk/40 bg-risk/10 px-4 py-3 text-sm text-risk">
      {error instanceof Error ? error.message : t('common.error')}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{children}</div>;
}
