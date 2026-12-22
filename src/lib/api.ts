import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { LANGUAGE_STORAGE_KEY } from '@/i18n/types';
import { recordApiError } from '@/lib/api-error-log';
import { getCachedSessionToken } from '@/lib/session';
import { getCurrentLanguage } from '@/stores/language-store';

export type ApiErrorKind = 'config' | 'network' | 'http' | 'parse' | 'aborted';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly body?: unknown;
  readonly serverMessage?: string;

  constructor(
    message: string,
    options: {
      kind: ApiErrorKind;
      status?: number;
      body?: unknown;
      serverMessage?: string;
      cause?: unknown;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = options.kind;
    this.status = options.status;
    this.body = options.body;
    this.serverMessage = options.serverMessage;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

interface ExtraConfig {
  apiBaseUrl?: unknown;
}

/**
 * Resolves the API base URL from Expo environment configuration:
 * 1. `EXPO_PUBLIC_API_BASE_URL` (injected via eas.json profiles or local .env)
 * 2. `app.json` -> `expo.extra.apiBaseUrl` (fallback for local dev without .env)
 */
export function getApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/+$/, '');
  }

  const extra = Constants.expoConfig?.extra as ExtraConfig | undefined;
  const fromConfig = typeof extra?.apiBaseUrl === 'string' ? extra.apiBaseUrl.trim() : '';
  if (fromConfig) {
    return fromConfig.replace(/\/+$/, '');
  }

  throw new ApiError('EXPO_PUBLIC_API_BASE_URL is not configured.', {
    kind: 'config',
  });
}

/**
 * Builds an absolute API URL from a server path and optional query parameters.
 */
export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const baseUrl = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${baseUrl}${normalizedPath}`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url.toString();
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  json?: unknown;
  body?: BodyInit | null;
  signal?: AbortSignal;
  /**
   * Override the session token attached as `Cookie: PHPSESSID=<token>`.
   */
  sessionToken?: string | null;
  /**
   * Set true for unauthenticated endpoints (e.g. token exchange) so no session Cookie is sent.
   */
  skipAuth?: boolean;
}

export interface ApiRawResponse<T> {
  status: number;
  ok: boolean;
  data: T | null;
  headers: Headers;
}

function extractServerMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return record.message.trim();
    }
    if (typeof record.error === 'string' && record.error.trim().length > 0) {
      return record.error.trim();
    }
  }
  return undefined;
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.toLowerCase().includes('aborted'))
  );
}

/**
 * Low-level fetch wrapper that attaches the PHPSESSID Cookie header and parses JSON
 * without throwing on non-2xx responses (useful when callers inspect status codes like 202).
 */
export async function apiFetchRaw<T = unknown>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiRawResponse<T>> {
  const url = buildApiUrl(path, options.query);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  let body: BodyInit | null | undefined = options.body;
  if (options.json !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
    body = JSON.stringify(options.json);
  }

  const token =
    options.skipAuth === true
      ? null
      : options.sessionToken !== undefined
        ? options.sessionToken
        : getCachedSessionToken();

  if (Platform.OS !== 'web') {
    const cookieParts: string[] = [];
    if (token) {
      cookieParts.push(`PHPSESSID=${token}`);
    }
    const lang = getCurrentLanguage();
    if (lang) {
      cookieParts.push(`${LANGUAGE_STORAGE_KEY}=${lang}`);
    }
    if (cookieParts.length > 0) {
      headers.Cookie = cookieParts.join('; ');
    }
  }

  function logError(kind: ApiErrorKind, status: number | null, message: string) {
    recordApiError({ at: Date.now(), method: options.method ?? 'GET', path, status, kind, message });
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: body ?? undefined,
      signal: options.signal,
      credentials: Platform.OS === 'web' ? 'include' : 'omit',
      cache: 'no-store',
    });
  } catch (error) {
    if (options.signal?.aborted || isAbortError(error)) {
      throw new ApiError('Request was aborted.', { kind: 'aborted', cause: error });
    }
    logError('network', null, 'Network request failed.');
    throw new ApiError('Network request failed.', { kind: 'network', cause: error });
  }

  const rawText = await response.text();
  if (rawText.trim().length === 0) {
    if (!response.ok) logError('http', response.status, `HTTP ${response.status}`);
    return {
      status: response.status,
      ok: response.ok,
      data: null,
      headers: response.headers,
    };
  }

  let parsed: T;
  try {
    parsed = JSON.parse(rawText) as T;
  } catch (error) {
    if (!response.ok) {
      logError('http', response.status, `HTTP ${response.status}`);
      throw new ApiError(`HTTP ${response.status}`, {
        kind: 'http',
        status: response.status,
        body: rawText,
        cause: error,
      });
    }
    logError('parse', response.status, 'Failed to parse JSON response.');
    throw new ApiError('Failed to parse JSON response.', {
      kind: 'parse',
      status: response.status,
      body: rawText,
      cause: error,
    });
  }

  if (!response.ok) {
    logError('http', response.status, extractServerMessage(parsed) ?? `HTTP ${response.status}`);
  }

  return {
    status: response.status,
    ok: response.ok,
    data: parsed,
    headers: response.headers,
  };
}

/**
 * Typed JSON API client.
 * Attaches `Cookie: PHPSESSID=<token>` when signed in and throws `ApiError` on failure.
 */
export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const result = await apiFetchRaw<T>(path, options);

  if (!result.ok) {
    const serverMessage = extractServerMessage(result.data);
    throw new ApiError(serverMessage ?? `HTTP ${result.status}`, {
      kind: 'http',
      status: result.status,
      body: result.data,
      serverMessage,
    });
  }

  if (result.data === null) {
    recordApiError({
      at: Date.now(),
      method: options.method ?? 'GET',
      path,
      status: result.status,
      kind: 'parse',
      message: 'Empty JSON response.',
    });
    throw new ApiError('Empty JSON response.', {
      kind: 'parse',
      status: result.status,
    });
  }

  return result.data;
}
