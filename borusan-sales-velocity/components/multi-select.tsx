'use client';

import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * Multi-select dropdown with search: a button that opens a checkbox list.
 * Closes on outside click or Esc; the selection applies immediately.
 */
export function MultiSelect({
  label, options, value, onChange, allLabel, searchLabel, clearLabel, selectedLabel,
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  allLabel: string;          // button text when nothing is selected
  searchLabel: string;
  clearLabel: string;
  selectedLabel: (n: number) => string;   // e.g. "3 brands"
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    root.current?.addEventListener('keydown', onKey);
    const el = root.current;
    return () => {
      document.removeEventListener('mousedown', onDown);
      el?.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const shown = useMemo(() => {
    // Match under both Turkish and standard casing: "mini" must find MINI (Turkish lower-cases I to ı).
    const s = q.trim();
    if (!s) return options;
    const tr = s.toLocaleLowerCase('tr'), en = s.toLowerCase();
    return options.filter((o) => o.toLocaleLowerCase('tr').includes(tr) || o.toLowerCase().includes(en));
  }, [options, q]);
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const text = value.length === 0 ? allLabel : value.length <= 2 ? value.join(', ') : selectedLabel(value.length);

  return (
    <div ref={root} className="relative space-y-1.5 text-xs">
      <span className="font-medium">{label}</span>
      <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open} aria-controls={listId} aria-haspopup="listbox"
        className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border bg-background px-2 text-left focus-visible:outline-2 focus-visible:outline-ring ${value.length ? 'border-primary text-primary' : 'border-border'}`}>
        <span className="truncate">{text}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="glass absolute left-0 right-0 top-full z-40 mt-1 rounded-xl border border-border p-2 shadow-xl">
          <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-border bg-background px-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchLabel} aria-label={searchLabel}
              className="h-7 w-full bg-transparent text-xs outline-none" />
          </div>
          <ul id={listId} role="listbox" aria-multiselectable="true" aria-label={label} className="max-h-60 overflow-y-auto">
            {shown.map((o) => {
              const on = value.includes(o);
              return (
                <li key={o} role="option" aria-selected={on}>
                  <button type="button" onClick={() => toggle(o)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>
                      {on && <Check className="h-2.5 w-2.5" />}
                    </span>
                    {o}
                  </button>
                </li>
              );
            })}
          </ul>
          {value.length > 0 && (
            <button type="button" onClick={() => onChange([])}
              className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md border border-border py-1 text-muted-foreground hover:text-foreground">
              <X className="h-3 w-3" />{clearLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
