'use client';

import { useT } from '@/components/lang-provider';
import { getJson } from '@/components/states';
import type { MsgKey } from '@/lib/i18n';
import { ChevronDown, Loader2, Send, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Table = { columns: string[]; rows: unknown[][] };
type Reply = { answer: string; sql: string[]; tables: Table[]; via?: string };
type Msg = { role: 'user' | 'assistant'; text: string; reply?: Reply; error?: boolean };

const STARTERS: MsgKey[] = ['adv.q1', 'adv.q2', 'adv.q3', 'adv.q4'];

/** Tiny, safe markdown: **bold**, bullets, pipe tables, paragraphs. No HTML injection. */
function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
    );
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter(Boolean);
        if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|'))) {
          const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
          const body = lines.filter((l) => !/^\|?\s*:?-{2,}/.test(l.trim()));
          const [head, ...rows] = body.map(cells);
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr>{head.map((h, j) => <th key={j} className="border-b px-2 py-1.5 text-left font-medium text-muted-foreground">{inline(h)}</th>)}</tr></thead>
                <tbody>{rows.map((r, k) => <tr key={k} className="border-b border-border/50">{r.map((c, j) => <td key={j} className="px-2 py-1.5 tabular-nums">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        const isBullet = (l: string) => /^\s*([-*•]|\d+\.)\s/.test(l);
        // group consecutive bullet lines into lists; other lines stay paragraphs
        const groups: { list: boolean; lines: string[] }[] = [];
        for (const l of lines) {
          const list = isBullet(l);
          const last = groups.at(-1);
          if (last && last.list === list) last.lines.push(l);
          else groups.push({ list, lines: [l] });
        }
        return (
          <div key={i} className="space-y-2">
            {groups.map((g, k) =>
              g.list ? (
                <ul key={k} className="list-disc space-y-1 pl-5">
                  {g.lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s/, ''))}</li>)}
                </ul>
              ) : (
                <p key={k}>{g.lines.map((l, j) => <span key={j}>{inline(l)}{j < g.lines.length - 1 && <br />}</span>)}</p>
              ),
            )}
          </div>
        );
      })}
    </div>
  );
}

function Details({ reply }: { reply: Reply }) {
  const { t } = useT();
  if (!reply.sql.length && !reply.tables.length) return null;
  return (
    <details className="group mt-3 rounded-xl border border-border/70 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1 px-3 py-2 text-muted-foreground">
        <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
        {t('adv.sql')} · {t('adv.result')}
      </summary>
      <div className="space-y-3 border-t p-3">
        {reply.sql.map((s, i) => (
          <pre key={i} className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-2 font-mono text-[11px]">{s}</pre>
        ))}
        {reply.tables.map((tb, i) => (
          <div key={i} className="max-h-64 overflow-auto">
            <table className="w-full">
              <thead><tr>{tb.columns.map((c) => <th key={c} className="sticky top-0 border-b bg-card px-2 py-1 text-left font-medium">{c}</th>)}</tr></thead>
              <tbody>{tb.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="border-b border-border/40 px-2 py-1 tabular-nums">{String(c ?? '')}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ))}
      </div>
    </details>
  );
}

export function AdvisorView() {
  const { t, lang } = useT();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.reply?.answer ?? m.text }));
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    try {
      const reply = await getJson<Reply>('/api/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, lang, history }),
      });
      setMsgs((m) => [...m, { role: 'assistant', text: reply.answer, reply }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: `${t('adv.error')} ${(e as Error).message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="animate-rise flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-[#f26522]/30"><Sparkles className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{t('adv.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('adv.sub')}</p>
        </div>
      </div>

      {msgs.length === 0 && (
        <div className="animate-rise grid gap-2 sm:grid-cols-2" style={{ animationDelay: '100ms' }}>
          {STARTERS.map((k) => (
            <button key={k} type="button" onClick={() => ask(t(k))}
              className="glass rounded-2xl p-4 text-left text-sm transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring">
              {t(k)}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-5" aria-live="polite">
        {msgs.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-lg shadow-[#f26522]/20">{m.text}</div>
          ) : (
            <div key={i} className={`glass max-w-full rounded-2xl rounded-bl-md p-4 ${m.error ? 'border-destructive/50 text-destructive' : ''}`}>
              <Markdown text={m.text || '—'} />
              {m.reply && <Details reply={m.reply} />}
            </div>
          ),
        )}
        {busy && (
          <div className="glass flex w-fit items-center gap-2 rounded-2xl px-4 py-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t('adv.thinking')}
          </div>
        )}
        <div ref={end} />
      </div>

      <form className="glass sticky bottom-4 flex gap-2 rounded-full p-1.5 pl-3" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <label htmlFor="adv-input" className="sr-only">{t('adv.placeholder')}</label>
        <input id="adv-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('adv.placeholder')}
          className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" disabled={busy} />
        <button type="submit" disabled={busy || !input.trim()} aria-label={t('adv.send')}
          className="flex h-10 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50">
          <Send className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">{t('adv.send')}</span>
        </button>
      </form>
    </div>
  );
}
