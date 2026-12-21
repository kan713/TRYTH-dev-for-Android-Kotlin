import type { LanguageCode } from '@/i18n/types';

export type LocalizedText = string | Partial<Record<LanguageCode, string>>;

/**
 * Shape of `/version.json` (canonical release version file in `html/version.json`).
 */
export interface VersionJsonResponse {
  version: string;
  name?: string;
  date?: string;
  previous_version?: string;
}

export interface LpAnnouncement {
  enabled?: boolean;
  type?: 'info' | 'warning' | string;
  date?: string;
  title?: LocalizedText;
  body?: LocalizedText;
  linkUrl?: string;
  linkLabel?: LocalizedText;
}

export interface LpRatingMeta {
  enabled?: boolean;
  score?: string;
  isPreview?: boolean;
  bars?: number[];
}

export interface LpMeta {
  provider?: LocalizedText;
  rating?: LpRatingMeta;
}

export interface LpUpdateEntry {
  version: string;
  date?: LocalizedText;
  isNew?: boolean;
  summary?: LocalizedText;
  highlights?: LocalizedText[];
}

export interface LpReviewEntry {
  title?: LocalizedText;
  dateLabel?: LocalizedText;
  rating?: number;
  author?: string;
  body?: LocalizedText;
}

/**
 * Shape of `/data/lp-updates.json` (source of truth for LP What's New, announcement,
 * rating summary, and sample reviews in `html/data/lp-updates.json`).
 */
export interface LpUpdatesFeed {
  announcement?: LpAnnouncement;
  meta?: LpMeta;
  updates?: LpUpdateEntry[];
  reviews?: LpReviewEntry[];
}

export interface HealthApiResponse {
  status?: string;
  message?: string;
  spot_count?: number | string;
}
