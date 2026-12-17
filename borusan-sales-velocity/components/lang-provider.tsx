'use client';

import { type Lang, type MsgKey, translate, VALUE_LABELS } from '@/lib/i18n';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MsgKey, vars?: Record<string, string | number>) => string;
  /** Display label for a raw data value (fuel, segment...). */
  v: (raw: string) => string;
  locale: string;
  fmtTry: (n: number | null | undefined) => string;
  fmtNum: (n: number | null | undefined, digits?: number) => string;
  fmtPct: (n: number | null | undefined, digits?: number) => string;
  fmtDate: (d: string | Date) => string;
  fmtMonth: (d: string | Date) => string;
}

const LangContext = createContext<LangContextValue | null>(null);

/** Parse Snowflake date/timestamp strings ('2026-09-01', '2026-09-01 00:00:00.000', epoch seconds) as UTC. */
export function parseDate(d: string | Date): Date {
  if (d instanceof Date) return d;
  if (/^\d+(\.\d+)?$/.test(d)) return new Date(Number(d) * 1000);
  const iso = d.length === 10 ? `${d}T00:00:00Z` : `${d.replace(' ', 'T').slice(0, 19)}Z`;
  return new Date(iso);
}

/** YYYY-MM-DD for any Snowflake date value. */
export const isoDay = (d: string | Date) => parseDate(d).toISOString().slice(0, 10);

export function useT() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useT must be used inside LangProvider');
  return ctx;
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('tr');

  useEffect(() => {
    const stored = localStorage.getItem('lang');
    if (stored === 'tr' || stored === 'en') setLangState(stored);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    localStorage.setItem('lang', next);
  }, []);

  const value = useMemo<LangContextValue>(() => {
    const locale = lang === 'tr' ? 'tr-TR' : 'en-US';
    const num = (n: number | null | undefined, digits = 0) =>
      n == null || Number.isNaN(n) ? '–' : new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
    return {
      lang,
      setLang,
      locale,
      t: (key, vars) => translate(lang, key, vars),
      v: (raw) => VALUE_LABELS[lang][raw] ?? raw,
      fmtNum: num,
      // tr: ₺2.950.000 · en: TRY 2,950,000 · negatives get a leading minus sign
      fmtTry: (n) =>
        n == null || Number.isNaN(n)
          ? '–'
          : `${n < 0 ? '−' : ''}${lang === 'tr' ? `₺${num(Math.abs(n))}` : `TRY ${num(Math.abs(n))}`}`,
      fmtPct: (n, digits = 1) =>
        n == null || Number.isNaN(n)
          ? '–'
          : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n),
      fmtDate: (d) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(parseDate(d)),
      fmtMonth: (d) => new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(parseDate(d)),
    };
  }, [lang, setLang]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function LangToggle() {
  const { lang, setLang } = useT();
  return (
    <div role="group" aria-label="Language / Dil" className="flex rounded-full border border-border p-0.5 text-xs font-semibold tracking-wide">
      {(['tr', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={`rounded-full px-3 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
            lang === l ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
