import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Language } from '../types';
import { getShopSettings, saveShopSettings } from '../db/database';
import { translate, type TranslationKey } from './translations';

const LANGUAGE_STORAGE_KEY = 'my_kirana_bill_language';

function readStoredLanguage(): Language | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === 'en' || stored === 'ne') {
      return stored;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

function writeStoredLanguage(lang: Language): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    }
  } catch {
    // ignore storage access errors
  }
}

export interface I18nContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (key: TranslationKey | string) => string;
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => readStoredLanguage() ?? 'en');

  useEffect(() => {
    let active = true;
    const stored = readStoredLanguage();

    getShopSettings()
      .then((settings) => {
        if (!active) return;
        if (!stored && (settings.defaultLanguage === 'en' || settings.defaultLanguage === 'ne')) {
          setLanguageState(settings.defaultLanguage);
          writeStoredLanguage(settings.defaultLanguage);
        }
      })
      .catch(() => {
        // Fallback silently to default/localStorage language
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language === 'ne' ? 'ne' : 'en';
    }
  }, [language]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    writeStoredLanguage(lang);

    getShopSettings()
      .then((settings) => {
        if (settings.defaultLanguage !== lang) {
          return saveShopSettings({ ...settings, defaultLanguage: lang });
        }
        return settings;
      })
      .catch(() => {
        // Ignore DB sync errors during teardown or restricted environments
      });
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguage(language === 'en' ? 'ne' : 'en');
  }, [language, setLanguage]);

  const t = useCallback(
    (key: TranslationKey | string) => translate(language, key),
    [language],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      toggleLanguage,
      t,
    }),
    [language, setLanguage, toggleLanguage, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
