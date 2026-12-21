import { create } from 'zustand';

import { ApiError, apiFetch, apiFetchRaw } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { clearSessionToken, loadSessionToken, saveSessionToken } from '@/lib/session';
import { useLanguageStore } from '@/stores/language-store';
import type { AuthStatus, AuthUser, RetarnResponse } from '@/types/auth';

interface AuthState {
  status: AuthStatus;
  token: string | null;
  user: AuthUser | null;
  hydrate: () => Promise<void>;
  setAuthenticated: (token: string, user: AuthUser) => Promise<void>;
  updateUser: (user: AuthUser) => void;
  clearSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const RETARN_PATH = '/api/retarn.php';
const LOGOUT_PATH = '/api/auth/logout.php';

let hydratePromise: Promise<void> | null = null;

function isAuthenticatedRetarn(data: RetarnResponse): data is RetarnResponse & { user: AuthUser } {
  return Boolean((data.logged_in === true || data.isLinked === true) && data.user && data.user.id);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'unknown',
  token: null,
  user: null,

  hydrate: async () => {
    if (hydratePromise) {
      return hydratePromise;
    }

    hydratePromise = (async () => {
      const storedToken = await loadSessionToken();
      if (!storedToken) {
        set({ status: 'signedOut', token: null, user: null });
        return;
      }

      try {
        const data = await apiFetch<RetarnResponse>(RETARN_PATH, {
          method: 'GET',
          sessionToken: storedToken,
        });

        if (isAuthenticatedRetarn(data)) {
          useLanguageStore.getState().syncFromServerUserLanguage(data.user.language);
          set({ status: 'signedIn', token: storedToken, user: data.user });
          return;
        }

        // Server confirmed the session is no longer valid.
        await clearSessionToken();
        set({ status: 'signedOut', token: null, user: null });
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          await clearSessionToken();
          set({ status: 'signedOut', token: null, user: null });
          return;
        }
        // Keep the stored 30-day session token on transient network/5xx errors.
        set({ status: 'signedIn', token: storedToken, user: null });
      }
    })().finally(() => {
      hydratePromise = null;
    });

    return hydratePromise;
  },

  setAuthenticated: async (token: string, user: AuthUser) => {
    const prevUserId = get().user?.id ?? null;
    await saveSessionToken(token);
    if (prevUserId !== null && prevUserId !== user.id) {
      queryClient.clear();
    }
    useLanguageStore.getState().syncFromServerUserLanguage(user.language);
    set({
      status: 'signedIn',
      token,
      user,
    });
  },

  updateUser: (user: AuthUser) => {
    set({ user });
  },

  clearSession: async () => {
    await clearSessionToken();
    queryClient.clear();
    set({
      status: 'signedOut',
      token: null,
      user: null,
    });
  },

  logout: async () => {
    const currentToken = get().token;
    try {
      // Matches html/script/mypage/script.js (POST /api/auth/logout.php) with Accept: application/json
      // so logout.php returns JSON {"status":"ok","logged_in":false} instead of redirecting.
      await apiFetchRaw(LOGOUT_PATH, {
        method: 'POST',
        sessionToken: currentToken,
      });
    } catch {
      // Always clear local session even if the server request fails.
    } finally {
      await get().clearSession();
    }
  },
}));
