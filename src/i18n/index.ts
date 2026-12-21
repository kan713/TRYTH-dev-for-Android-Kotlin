import { useCallback, useMemo } from 'react';

import {
  formatSpotBadgeName,
  localizeCategoryOrArea,
  localizeRegionName,
} from '@/i18n/catalog';
import { en } from '@/i18n/resources/en';
import { ja, type TranslationDict, type TranslationKey } from '@/i18n/resources/ja';
import { ko } from '@/i18n/resources/ko';
import { zhCN } from '@/i18n/resources/zh-CN';
import {
  getLanguageOption,
  type ApiLangParam,
  type LanguageCode,
  type TranslationParams,
} from '@/i18n/types';
import { getCurrentLanguage, useLanguageStore } from '@/stores/language-store';

export type { ApiLangParam, LanguageCode, TranslationKey, TranslationParams };
export {
  DEFAULT_LANGUAGE,
  getLanguageOption,
  isSupportedLanguage,
  LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode,
  SUPPORTED_LANGUAGE_CODES,
  SUPPORTED_LANGUAGES,
} from '@/i18n/types';

const RESOURCES: Readonly<Record<LanguageCode, TranslationDict>> = {
  ja,
  'zh-CN': zhCN,
  ko,
  en,
};

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, token: string) => {
    const val = params[token];
    return val === undefined || val === null ? '' : String(val);
  });
}

/**
 * Pure translation lookup for an explicit language code.
 */
export function translate(
  lang: LanguageCode,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = RESOURCES[lang] ?? ja;
  const template = dict[key] ?? ja[key] ?? key;
  return interpolate(template, params);
}

/**
 * Non-React translation helper reading the current Zustand language store synchronously.
 * Suitable for API/validation/auth helpers outside React components.
 */
export function tStatic(key: TranslationKey, params?: TranslationParams): string {
  return translate(getCurrentLanguage(), key, params);
}

/**
 * Picks a localized string from an API/JSON multilingual map (e.g. `lp-updates.json`),
 * matching `pickLocalized` in `html/script/lp/app-store.js` (lines 97-112).
 */
export function pickLocalizedField(
  value: string | Partial<Record<LanguageCode, string>> | null | undefined,
  lang: LanguageCode
): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';

  const exact = value[lang];
  if (typeof exact === 'string' && exact.trim() !== '') {
    return exact;
  }
  const fallbackJa = value.ja;
  if (typeof fallbackJa === 'string' && fallbackJa.trim() !== '') {
    return fallbackJa;
  }
  for (const v of Object.values(value)) {
    if (typeof v === 'string' && v.trim() !== '') {
      return v;
    }
  }
  return '';
}

export interface UseI18nResult {
  lang: LanguageCode;
  apiLang: ApiLangParam;
  localeTag: string;
  setLanguage: (next: LanguageCode) => Promise<void>;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  localizeRegion: (regionJa: string) => string;
  localizeTerm: (value: string) => string;
  formatBadgeName: (spotName: string) => string;
  pickLocalized: (
    value: string | Partial<Record<LanguageCode, string>> | null | undefined
  ) => string;
}

/**
 * Reactive i18n hook backed by Zustand `useLanguageStore`.
 * Changing language immediately re-renders all subscribed screens without restart.
 */
export function useI18n(): UseI18nResult {
  const lang = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);

  const option = useMemo(() => getLanguageOption(lang), [lang]);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(lang, key, params),
    [lang]
  );

  const localizeRegion = useCallback(
    (regionJa: string) => localizeRegionName(regionJa, lang),
    [lang]
  );

  const localizeTerm = useCallback(
    (value: string) => localizeCategoryOrArea(value, lang),
    [lang]
  );

  const formatBadgeName = useCallback(
    (spotName: string) => formatSpotBadgeName(spotName, lang),
    [lang]
  );

  const pickLocalized = useCallback(
    (value: string | Partial<Record<LanguageCode, string>> | null | undefined) =>
      pickLocalizedField(value, lang),
    [lang]
  );

  return useMemo(
    () => ({
      lang,
      apiLang: option.apiParam,
      localeTag: option.localeTag,
      setLanguage,
      t,
      localizeRegion,
      localizeTerm,
      formatBadgeName,
      pickLocalized,
    }),
    [
      formatBadgeName,
      lang,
      localizeRegion,
      localizeTerm,
      option.apiParam,
      option.localeTag,
      pickLocalized,
      setLanguage,
      t,
    ]
  );
}
