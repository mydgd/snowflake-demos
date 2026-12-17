'use client';

import { useT } from '@/components/lang-provider';
import { AlertTriangle, Loader2 } from 'lucide-react';

export function Loading({ label, className = 'h-48' }: { label?: string; className?: string }) {
  const { t } = useT();
  return (
    <div className={`flex items-center justify-center gap-2 text-sm text-muted-foreground ${className}`} role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label ?? t('common.loading')}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  const { t } = useT();
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-destructive/40 p-6 text-sm" role="alert">
      <div className="flex items-center gap-2 text-destructive">
        <AlertTriangle className="h-4 w-4" aria-hidden />
        {t('common.error')}
      </div>
      {message && <p className="text-muted-foreground">{message}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="rounded-md border px-3 py-1 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
          {t('common.retry')}
        </button>
      )}
    </div>
  );
}

export function Empty() {
  const { t } = useT();
  return <p className="py-10 text-center text-sm text-muted-foreground">{t('common.empty')}</p>;
}

/** fetch + JSON with a readable error when the route fails. */
export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Request failed (${r.status})`);
  return body as T;
}
