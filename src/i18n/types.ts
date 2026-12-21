export type LanguageCode = 'ja' | 'zh-CN' | 'ko' | 'en';

export type ApiLangParam = 'ja' | 'zh' | 'ko' | 'en';

export interface LanguageOption {
  readonly code: LanguageCode;
  readonly nativeLabel: string;
  readonly shortCode: string;
  readonly apiParam: ApiLangParam;
  readonly localeTag: string;
}

/**
 * Exact 4 supported languages matching Web `html/script/i18n/language.js`
 * (`supported = ["ja", "zh-CN", "ko", "en"]`) and `<select data-language>`.
 */
export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: 'ja', nativeLabel: '日本語', shortCode: 'JA', apiParam: 'ja', localeTag: 'ja-JP' },
  { code: 'zh-CN', nativeLabel: '简体中文', shortCode: 'ZH', apiParam: 'zh', localeTag: 'zh-CN' },
  { code: 'ko', nativeLabel: '한국어', shortCode: 'KO', apiParam: 'ko', localeTag: 'ko-KR' },
  { code: 'en', nativeLabel: 'English', shortCode: 'EN', apiParam: 'en', localeTag: 'en-US' },
] as const;

export const SUPPORTED_LANGUAGE_CODES: readonly LanguageCode[] = [
  'ja',
  'zh-CN',
  'ko',
  'en',
] as const;

export const DEFAULT_LANGUAGE: LanguageCode = 'ja';

/**
 * Persistence key matching Web `html/script/i18n/language.js` (`localStorage` + `Cookie`).
 */
export const LANGUAGE_STORAGE_KEY = 'kobe_language';

/**
 * Legacy web key read as fallback during migration (matches `language.js:10-11`).
 */
export const LEGACY_LANGUAGE_STORAGE_KEY = 'app_lang';

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return (
    value === 'ja' ||
    value === 'zh-CN' ||
    value === 'ko' ||
    value === 'en'
  );
}

/**
 * Normalizes raw locale/language values (from storage, legacy `app_lang`, or `users.language`)
 * into one of the 4 supported language codes.
 */
export function normalizeLanguageCode(raw: string | null | undefined): LanguageCode {
  if (!raw || typeof raw !== 'string') {
    return DEFAULT_LANGUAGE;
  }
  const trimmed = raw.trim();
  if (isSupportedLanguage(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-')) {
    return 'zh-CN';
  }
  if (lower === 'ko' || lower.startsWith('ko-')) {
    return 'ko';
  }
  if (lower === 'en' || lower.startsWith('en-')) {
    return 'en';
  }
  if (lower === 'ja' || lower.startsWith('ja-')) {
    return 'ja';
  }
  return DEFAULT_LANGUAGE;
}

export function getLanguageOption(code: LanguageCode): LanguageOption {
  return (
    SUPPORTED_LANGUAGES.find((opt) => opt.code === code) ?? SUPPORTED_LANGUAGES[0]
  );
}

export type TranslationParams = Record<string, string | number>;
