import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { tStatic } from '@/i18n';
import { ApiError, apiFetchRaw, buildApiUrl } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';
import type {
  AuthFlowPhase,
  AuthProvider,
  AuthResult,
  AuthUser,
  ExchangeSessionErrorResponse,
  ExchangeSessionPendingResponse,
  ExchangeSessionSuccessResponse,
} from '@/types/auth';

/**
 * Server contract (verified from html/api/auth/ and ios/Kankore/Auth/AuthManager.swift):
 * - Google login:   GET  /api/auth/google/login.php?client=<ios|android>&attempt_id=...&attempt_secret_hash=...
 * - Apple login:    GET  /api/auth/apple/login.php?client=<ios|android>&attempt_id=...&attempt_secret_hash=...
 * - Redirect URI:   mapriddle://auth?code=<one-time-code>
 * - Code exchange:  POST /api/auth/google/exchange_token.php  { code }
 * - Poll fallback:  POST /api/auth/google/poll_exchange.php   { attempt_id, attempt_secret }
 *   (Shared endpoints for both Google and Apple — backed by `app_login_codes` table.)
 */
const LOGIN_PATHS: Record<AuthProvider, string> = {
  google: '/api/auth/google/login.php',
  apple: '/api/auth/apple/login.php',
};

const EXCHANGE_TOKEN_PATH = '/api/auth/google/exchange_token.php';
const POLL_EXCHANGE_PATH = '/api/auth/google/poll_exchange.php';

export const AUTH_REDIRECT_URL = 'mapriddle://auth';

// Mirrors ios/Kankore/Auth/AuthManager.swift: 2s interval, max 150 attempts (~5 minutes, matching 300s code TTL).
const POLL_INTERVAL_MS = 2_000;
const POLL_MAX_ATTEMPTS = 150;

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

let authInFlight = false;

export interface SignInOptions {
  signal?: AbortSignal;
  onPhaseChange?: (phase: AuthFlowPhase) => void;
}

/**
 * Encodes raw bytes to unpadded URL-safe Base64 (`[A-Za-z0-9_-]`),
 * matching server regexes for `attempt_id` (16-64 chars) and `attempt_secret` (32-128 chars).
 */
function encodeBase64Url(bytes: Uint8Array): string {
  let output = '';
  let i = 0;

  while (i < bytes.length) {
    const b0 = bytes[i++] ?? 0;
    const hasB1 = i < bytes.length;
    const b1 = hasB1 ? (bytes[i++] ?? 0) : 0;
    const hasB2 = i < bytes.length;
    const b2 = hasB2 ? (bytes[i++] ?? 0) : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    output += BASE64URL_ALPHABET[(triple >> 18) & 0x3f];
    output += BASE64URL_ALPHABET[(triple >> 12) & 0x3f];
    if (hasB1) {
      output += BASE64URL_ALPHABET[(triple >> 6) & 0x3f];
    }
    if (hasB2) {
      output += BASE64URL_ALPHABET[triple & 0x3f];
    }
  }

  return output;
}

async function generateRandomBase64Url(byteCount: number): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(byteCount);
  return encodeBase64Url(bytes);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input);
  return digest.toLowerCase();
}

function getClientPlatform(): 'ios' | 'android' | null {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return null;
}

function extractCodeFromRedirectUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const code = parsed.searchParams.get('code');
    if (code && code.trim().length > 0) {
      return code.trim();
    }
  } catch {
    // Fall back to expo-linking parser below.
  }

  const parsedLinking = Linking.parse(url);
  const rawCode = parsedLinking.queryParams?.code;
  if (typeof rawCode === 'string' && rawCode.trim().length > 0) {
    return rawCode.trim();
  }
  return null;
}

function isValidSessionPayload(
  data: unknown
): data is ExchangeSessionSuccessResponse & { user: AuthUser } {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const record = data as Partial<ExchangeSessionSuccessResponse>;
  return (
    record.status === 'ok' &&
    typeof record.session_token === 'string' &&
    record.session_token.trim().length > 0 &&
    record.user !== undefined &&
    record.user !== null &&
    typeof record.user === 'object' &&
    typeof record.user.id === 'number'
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

type ExchangePayload =
  | ExchangeSessionSuccessResponse
  | ExchangeSessionPendingResponse
  | ExchangeSessionErrorResponse;

async function exchangeLoginCode(
  code: string,
  signal?: AbortSignal
): Promise<{ sessionToken: string; user: AuthUser } | null> {
  try {
    const res = await apiFetchRaw<ExchangePayload>(EXCHANGE_TOKEN_PATH, {
      method: 'POST',
      json: { code },
      skipAuth: true,
      signal,
    });

    if (res.status === 200 && isValidSessionPayload(res.data)) {
      return {
        sessionToken: res.data.session_token,
        user: res.data.user,
      };
    }
    return null;
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'aborted') {
      throw error;
    }
    return null;
  }
}

async function pollForSession(
  attemptId: string,
  attemptSecret: string,
  signal?: AbortSignal
): Promise<AuthResult> {
  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      const completed = await sleep(POLL_INTERVAL_MS, signal);
      if (!completed) {
        return { ok: false, reason: 'cancelled' };
      }
    }

    if (signal?.aborted) {
      return { ok: false, reason: 'cancelled' };
    }

    try {
      const res = await apiFetchRaw<ExchangePayload>(POLL_EXCHANGE_PATH, {
        method: 'POST',
        json: {
          attempt_id: attemptId,
          attempt_secret: attemptSecret,
        },
        skipAuth: true,
        signal,
      });

      if (res.status === 200) {
        if (isValidSessionPayload(res.data)) {
          await useAuthStore.getState().setAuthenticated(res.data.session_token, res.data.user);
          return {
            ok: true,
            sessionToken: res.data.session_token,
            user: res.data.user,
          };
        }
        return {
          ok: false,
          reason: 'error',
          message: tStatic('auth.loginFailed'),
        };
      }

      if (res.status === 202) {
        continue;
      }

      return {
        ok: false,
        reason: 'error',
        message: tStatic('auth.loginFailed'),
      };
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'aborted') {
        return { ok: false, reason: 'cancelled' };
      }
      if (error instanceof ApiError && error.kind === 'network') {
        // Transient network errors keep polling, matching iOS AuthManager.swift.
        continue;
      }
      return {
        ok: false,
        reason: 'error',
        message: tStatic('auth.loginFailed'),
      };
    }
  }

  return {
    ok: false,
    reason: 'timeout',
    message: tStatic('auth.loginTimeout'),
  };
}

/**
 * Executes phase-1 OAuth web handoff for Google or Apple:
 * 1. Generates `attempt_id` (18 bytes -> 24 base64url chars) and `attempt_secret` (32 bytes -> 43 base64url chars)
 * 2. Opens `/api/auth/{provider}/login.php` with `client`, `attempt_id`, `attempt_secret_hash` via `openAuthSessionAsync`
 * 3. Exchanges the returned `mapriddle://auth?code=...` via `/api/auth/google/exchange_token.php`
 * 4. Falls back to polling `/api/auth/google/poll_exchange.php` if redirect did not carry a code or exchange failed
 * 5. Persists `session_token` via SecureStore + Zustand auth store on success
 */
export async function signInWithProvider(
  provider: AuthProvider,
  options: SignInOptions = {}
): Promise<AuthResult> {
  const { signal, onPhaseChange } = options;

  if (authInFlight) {
    return {
      ok: false,
      reason: 'error',
      message: tStatic('auth.inProgress'),
    };
  }

  const client = getClientPlatform();
  if (!client) {
    return {
      ok: false,
      reason: 'error',
      message: tStatic('auth.platformUnsupported'),
    };
  }

  authInFlight = true;

  try {
    const attemptId = await generateRandomBase64Url(18); // 24 chars
    const attemptSecret = await generateRandomBase64Url(32); // 43 chars
    const attemptSecretHash = await sha256Hex(attemptSecret); // 64 lowercase hex chars

    const loginUrl = buildApiUrl(LOGIN_PATHS[provider], {
      client,
      attempt_id: attemptId,
      attempt_secret_hash: attemptSecretHash,
    });

    onPhaseChange?.('browser');
    const browserResult = await WebBrowser.openAuthSessionAsync(loginUrl, AUTH_REDIRECT_URL, {
      preferEphemeralSession: false,
    });

    if (signal?.aborted) {
      return { ok: false, reason: 'cancelled' };
    }

    if (browserResult.type === 'success' && browserResult.url) {
      const code = extractCodeFromRedirectUrl(browserResult.url);
      if (code) {
        onPhaseChange?.('exchanging');
        const exchanged = await exchangeLoginCode(code, signal);
        if (exchanged) {
          await useAuthStore.getState().setAuthenticated(exchanged.sessionToken, exchanged.user);
          return {
            ok: true,
            sessionToken: exchanged.sessionToken,
            user: exchanged.user,
          };
        }
      }

      if (signal?.aborted) {
        return { ok: false, reason: 'cancelled' };
      }

      // Exchange failed or code missing: fall back to polling.
      onPhaseChange?.('polling');
      return await pollForSession(attemptId, attemptSecret, signal);
    }

    if (browserResult.type === WebBrowser.WebBrowserResultType.CANCEL) {
      return { ok: false, reason: 'cancelled' };
    }

    // Deep link did not return (e.g. Android Custom Tabs closed or unexpected dismissal):
    // attempt polling fallback as in iOS AuthManager.swift.
    onPhaseChange?.('polling');
    return await pollForSession(attemptId, attemptSecret, signal);
  } catch (error) {
    if (signal?.aborted || (error instanceof ApiError && error.kind === 'aborted')) {
      return { ok: false, reason: 'cancelled' };
    }
    const message =
      error instanceof ApiError && error.kind === 'config'
        ? tStatic('auth.apiConfigMissing')
        : tStatic('auth.loginStartFailed');
    return {
      ok: false,
      reason: 'error',
      message,
    };
  } finally {
    authInFlight = false;
    onPhaseChange?.('idle');
  }
}

export function signInWithGoogle(options?: SignInOptions): Promise<AuthResult> {
  return signInWithProvider('google', options);
}

export function signInWithApple(options?: SignInOptions): Promise<AuthResult> {
  return signInWithProvider('apple', options);
}
