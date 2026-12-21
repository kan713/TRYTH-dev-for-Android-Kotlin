export type AuthStatus = 'unknown' | 'signedOut' | 'signedIn';

export type AuthProvider = 'google' | 'apple';

/**
 * User payload returned by:
 * - POST /api/auth/google/exchange_token.php
 * - POST /api/auth/google/poll_exchange.php
 * - GET /api/retarn.php
 */
export interface AuthUser {
  id: number;
  name: string;
  email: string;
  language: string;
  picture: string;
}

export interface ExchangeSessionSuccessResponse {
  status: 'ok';
  session_token: string;
  user: AuthUser;
}

export interface ExchangeSessionPendingResponse {
  status: 'pending';
}

export interface ExchangeSessionErrorResponse {
  status: 'error';
  message?: string;
}

export interface RetarnResponse {
  status: 'ok' | 'error';
  isLinked: boolean;
  logged_in: boolean;
  user_id?: number;
  user: AuthUser | null;
}

export type AuthFlowPhase = 'idle' | 'browser' | 'exchanging' | 'polling';

export type AuthResult =
  | {
      ok: true;
      sessionToken: string;
      user: AuthUser;
    }
  | {
      ok: false;
      reason: 'cancelled';
    }
  | {
      ok: false;
      reason: 'timeout';
      message: string;
    }
  | {
      ok: false;
      reason: 'error';
      message: string;
    };
