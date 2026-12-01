'use client';

import { money } from '@/components/kit';
import { useT } from '@/components/language-provider';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useMutation } from '@tanstack/react-query';
import { Bot, Code2, SendHorizonal, Sparkles, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export type Msg = {
  role: 'user' | 'assistant';
  text: string;
  sql?: string | null;
  table?: { columns: string[]; rows: unknown[][] } | null;
  ms?: number;
  error?: boolean;
};

export const SUGGESTIONS = [
  'Which departments are above 90% occupancy right now?',
  'Which hospitals need overflow beds in the next two weeks?',
  'Forecast Medical admissions in Istanbul Avrupa for the next 30 days',
  'Which critical supplies are out of stock and what would an order cost?',
  'How did flu season affect Pulmonology and Pediatrics admissions this year vs last year?',
  'What is the average ED wait by hospital in the last 30 days?',
];

/** Minimal, safe markdown: **bold**, bullet lists and paragraphs, rendered as React nodes (no innerHTML). */
function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
    );
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter((l) => l.trim());
        if (!lines.length) return null;
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>)}
            </ul>
          );
        }
        if (/^#{1,4}\s/.test(b)) return <p key={i} className="font-display font-semibold">{inline(b.replace(/^#{1,4}\s/, ''))}</p>;
        return <p key={i}>{lines.map((l, j) => <span key={j}>{inline(l)}{j < lines.length - 1 && <br />}</span>)}</p>;
      })}
    </div>
  );
}

function cell(v: unknown, col: string) {
  if (v == null) return '—';
  const s = String(v);
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (/REVENUE|MARGIN|COST|VALUE|RISK|SALES|PRICE/i.test(col) && !/PCT|PERCENT|RATE/i.test(col)) return money(n);
    if (/PCT|PERCENT|RATE|GROWTH/i.test(col) && Math.abs(n) <= 5) return `${(n * 100).toFixed(1)}%`;
    return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return s;
}

function Answer({ m, compact }: { m: Msg; compact?: boolean }) {
  const { t } = useT();
  const [showSql, setShowSql] = useState(false);
  return (
    <div className="space-y-3">
      <Markdown text={m.text} />
      {m.table && m.table.rows.length > 0 && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                {m.table.columns.map((c) => <TableHead key={c}>{c.replace(/_/g, ' ').toLowerCase()}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {m.table.rows.slice(0, compact ? 8 : 15).map((r, i) => (
                <TableRow key={i}>
                  {r.map((v, j) => <TableCell key={j} className="whitespace-nowrap tabular">{cell(v, m.table!.columns[j] ?? '')}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {m.sql && (
          <button onClick={() => setShowSql((s) => !s)} className="inline-flex items-center gap-1 hover:text-foreground">
            <Code2 className="h-3.5 w-3.5" /> {showSql ? t('Hide SQL') : t('Show SQL')}
          </button>
        )}
        {m.ms != null && <span>{t('Answered by HC_AGENT in {s}s', { s: (m.ms / 1000).toFixed(1) })}</span>}
      </div>
      {showSql && m.sql && <pre className="overflow-x-auto rounded-lg bg-secondary p-3 text-[11px] leading-relaxed">{m.sql}</pre>}
    </div>
  );
}

/** CoWork chat over the Cortex Agent, used by the /assistant page and the floating popup. */
export function ChatPanel({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { t, lang } = useT();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const ask = useMutation({
    mutationFn: async (history: Msg[]) => {
      const r = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lang, messages: history.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text })) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? t('The agent did not respond'));
      return j as { text: string; sql: string | null; table: Msg['table']; ms: number };
    },
    onSuccess: (r) => setMsgs((m) => [...m, { role: 'assistant', text: r.text, sql: r.sql, table: r.table, ms: r.ms }]),
    onError: (e) => setMsgs((m) => [...m, { role: 'assistant', text: (e as Error).message, error: true }]),
  });

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [msgs, ask.isPending]);

  const send = (q: string) => {
    const text = q.trim();
    if (!text || ask.isPending) return;
    const next = [...msgs, { role: 'user' as const, text }];
    setMsgs(next);
    setInput('');
    ask.mutate(next);
  };

  // Other pages can ask a question on the user's behalf: window.dispatchEvent(new CustomEvent('cowork:ask', { detail: 'text' })).
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!compact) return;
    const onAsk = (e: Event) => sendRef.current(String((e as CustomEvent).detail ?? ''));
    window.addEventListener('cowork:ask', onAsk);
    return () => window.removeEventListener('cowork:ask', onAsk);
  }, [compact]);

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div ref={scroller} className={cn('min-h-0 flex-1 overflow-y-auto', compact ? 'p-4' : 'p-4 sm:p-6')}>
        {msgs.length === 0 ? (
          <div>
            <p className="mb-3 flex items-center gap-2 text-sm font-medium"><Sparkles className="h-4 w-4 text-primary" /> {t('Try one of these')}</p>
            <div className={cn('grid gap-2', !compact && 'sm:grid-cols-2')}>
              {(compact ? SUGGESTIONS.slice(0, 4) : SUGGESTIONS).map((s) => (
                <button
                  key={s}
                  onClick={() => send(t(s))}
                  className="rounded-xl border p-3 text-left text-sm transition-colors hover:border-primary/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t(s)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {msgs.map((m, i) => (
              <div key={i} className={cn('flex gap-2.5', m.role === 'user' && 'justify-end')}>
                {m.role === 'assistant' && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Bot className="h-4 w-4" /></span>
                )}
                <div
                  className={cn(
                    'min-w-0 rounded-2xl px-4 py-3',
                    compact ? 'max-w-[88%]' : 'max-w-[85%]',
                    m.role === 'user' ? 'bg-primary text-primary-foreground' : m.error ? 'bg-risk/10 text-risk' : 'bg-secondary/60',
                  )}
                >
                  {m.role === 'user' || m.error ? <p className="text-sm">{m.text}</p> : <Answer m={m} compact={compact} />}
                </div>
                {m.role === 'user' && !compact && (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary"><User className="h-4 w-4" /></span>
                )}
              </div>
            ))}
            {ask.isPending && (
              <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground"><Bot className="h-4 w-4 animate-pulse" /></span>
                {t('Planning, writing SQL against the semantic view and analysing results…')}
              </div>
            )}
          </div>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 border-t p-3"
      >
        <label htmlFor={compact ? 'ask-popup' : 'ask'} className="sr-only">{t('Ask CoWork')}</label>
        <input
          id={compact ? 'ask-popup' : 'ask'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('e.g. Where will ICU capacity run out first this week?')}
          className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        <Button type="submit" size={compact ? 'sm' : 'default'} disabled={!input.trim() || ask.isPending}>
          <SendHorizonal className="h-4 w-4" /> {t('Ask')}
        </Button>
      </form>
    </div>
  );
}
