import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { messages, type Lang } from './messages';

interface I18nValue {
  lang: Lang;
  locale: string;
  setLang: (lang: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const LANG_KEY = 'meterac-lang';
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'bg' || saved === 'en') return saved;
    return navigator.language.toLowerCase().startsWith('bg') ? 'bg' : 'en';
  });

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nValue>(() => {
    const dict = messages[lang];
    return {
      lang,
      locale: lang === 'bg' ? 'bg-BG' : 'en-GB',
      setLang,
      t: (key, params) => {
        let s = dict[key] ?? key;
        if (params) {
          for (const [k, v] of Object.entries(params)) {
            s = s.replaceAll(`{${k}}`, String(v));
          }
        }
        return s;
      }
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

export type { Lang };
