'use client';

/**
 * Ops Copilot — global chat panel for DEMO.AIRPORT.AIRPORT_OPS_AGENT (via /api/agent).
 * Any page can open it with a question: const { ask } = useCopilot(); ask("Why was OTP low?")
 */
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AGENT_FQN } from '@/lib/constants';
import { useT, type MsgKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { Bot, Loader2, MessageSquare, SendHorizontal, Sparkles, Wrench } from 'lucide-react';
import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

type Msg = { role: 'user' | 'assistant'; text: string; tools?: string[]; error?: boolean };

/** Sample question keys; render with t(key) so they follow the selected language. */
export const SAMPLE_QUESTIONS: MsgKey[] = ['q.1', 'q.2', 'q.3', 'q.4'];

const CopilotContext = createContext<{ open: boolean; setOpen: (v: boolean) => void; ask: (q: string) => void }>({
  open: false,
  setOpen: () => {},
  ask: () => {},
});

export const useCopilot = () => useContext(CopilotContext);

export function CopilotProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const pending = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { t, lang } = useT();

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || busy) return;
      const history: Msg[] = [...messages.filter((m) => !m.error), { role: 'user', text: question }];
      setMessages((m) => [...m, { role: 'user', text: question }]);
      setDraft('');
      setBusy(true);
      try {
        const r = await fetch('/api/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: history.slice(-12).map((m) => ({ role: m.role, content: [{ type: 'text', text: m.text }] })),
            lang,
          }),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? t('cp.failed'));
        setMessages((m) => [...m, { role: 'assistant', text: body.answer, tools: body.tools }]);
        // A write-back tool changes data the pages show: refresh them.
        if ((body.tools as string[]).some((t) => t === 'reassign_gate' || t === 'rebook_bag')) {
          queryClient.invalidateQueries();
        }
      } catch (e) {
        setMessages((m) => [
          ...m,
          { role: 'assistant', text: e instanceof Error ? e.message : t('cp.failed'), error: true },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [busy, messages, queryClient, lang, t],
  );

  const ask = useCallback((q: string) => {
    pending.current = q;
    setOpen(true);
  }, []);

  useEffect(() => {
    if (open && pending.current) {
      const q = pending.current;
      pending.current = null;
      void send(q);
    }
  }, [open, send]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  return (
    <CopilotContext.Provider value={{ open, setOpen, ask }}>
      {children}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="glow-brand fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-brand px-4 py-3 text-sm font-semibold text-[#06121a] shadow-lg transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label={t('cp.open')}
      >
        <Sparkles className="h-4 w-4" /> {t('cp.button')}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 border-l p-0 sm:max-w-[480px]">
          <SheetHeader className="border-b px-5 py-4 text-left">
            <SheetTitle className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-[#06121a]">
                <Bot className="h-4 w-4" />
              </span>
              {t('cp.title')}
            </SheetTitle>
            <SheetDescription className="truncate text-xs">{AGENT_FQN} · Cortex Agent</SheetDescription>
          </SheetHeader>
          <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {t('cp.intro')}
                </p>
                {SAMPLE_QUESTIONS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => void send(t(k))}
                    className="flex w-full items-start gap-2 rounded-xl border bg-muted/60 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    {t(k)}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div
                  className={cn(
                    'max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                    m.role === 'user' ? 'bg-brand text-[#06121a]' : 'bg-muted',
                    m.error && 'border border-risk/40 bg-risk/10 text-risk',
                  )}
                >
                  {m.role === 'assistant' && !m.error ? <Markdown text={m.text} /> : m.text}
                  {m.tools && m.tools.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
                      {[...new Set(m.tools)].map((t) => (
                        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-background/60 px-2 py-0.5 text-[11px] text-muted-foreground">
                          <Wrench className="h-3 w-3" /> {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> {t('cp.thinking')}
              </div>
            )}
          </div>
          <form
            className="flex items-end gap-2 border-t px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <label htmlFor="copilot-input" className="sr-only">
              {t('cp.inputLabel')}
            </label>
            <textarea
              id="copilot-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
              rows={2}
              placeholder={t('cp.placeholder')}
              className="min-h-[44px] flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              aria-label={t('cp.send')}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-[#06121a] disabled:opacity-40"
            >
              <SendHorizontal className="h-4 w-4" />
            </button>
          </form>
        </SheetContent>
      </Sheet>
    </CopilotContext.Provider>
  );
}

/** Minimal markdown: paragraphs, bullet lists, pipe tables, **bold** and `code`. */
function inline(text: string, key: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>
    ) : part.startsWith('`') && part.endsWith('`') ? (
      <code key={`${key}-${i}`} className="rounded bg-background/60 px-1 text-[12px]">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      out.push(
        <div key={`t${i}`} className="my-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>{rows[0]?.map((c, j) => <th key={j} className="border-b px-1.5 py-1 text-left font-semibold">{inline(c, `h${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.slice(1).map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j} className="num border-b border-border/50 px-1.5 py-1">{inline(c, `c${k}${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i++;
      }
      out.push(
        <ul key={`u${i}`} className="my-1.5 list-disc space-y-1 pl-4">
          {items.map((it, j) => <li key={j}>{inline(it, `l${i}${j}`)}</li>)}
        </ul>,
      );
      continue;
    }
    if (line.trim()) {
      const heading = line.match(/^#{1,4}\s+(.*)/);
      out.push(
        <p key={`p${i}`} className={cn('my-1.5', heading && 'font-semibold')}>
          {inline(heading ? heading[1] : line, `p${i}`)}
        </p>,
      );
    }
    i++;
  }
  return <div>{out}</div>;
}
