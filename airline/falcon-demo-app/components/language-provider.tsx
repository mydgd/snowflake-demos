'use client';

import { type Lang, setLangGlobal, translate } from '@/lib/i18n';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (s: string, vars?: Record<string, string | number>) => string };

const LanguageContext = createContext<Ctx>({ lang: 'en', setLang: () => {}, t: (s) => s });

export function useT() {
  return useContext(LanguageContext);
}

/**
 * EN/TR switch. Choice persists in localStorage ("lang"). Children are keyed by language so every
 * component — including module-level formatters in components/kit.tsx — re-renders in the new language.
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    const stored = localStorage.getItem('lang');
    if (stored === 'tr' || stored === 'en') {
      setLangGlobal(stored);
      setLangState(stored);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangGlobal(l);
    localStorage.setItem('lang', l);
    setLangState(l);
  }, []);

  const t = useCallback((s: string, vars?: Record<string, string | number>) => translate(lang, s, vars), [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      <div key={lang} className="contents">
        {children}
      </div>
    </LanguageContext.Provider>
  );
}
