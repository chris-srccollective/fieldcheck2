// Pure parsing of Supabase auth redirect URLs (brushline://auth-callback).
// Magic links and OAuth can return either a PKCE `code` (query) or, with the
// implicit flow, access/refresh tokens in the URL fragment. Errors can show
// up in either place too. No network here — src/lib/groups.ts acts on this.

export const AUTH_CALLBACK_URL = 'brushline://auth-callback';

export interface AuthCallback {
  /** PKCE authorization code to exchange for a session. */
  code: string | null;
  /** Implicit-flow tokens (fragment). */
  accessToken: string | null;
  refreshToken: string | null;
  /** e.g. 'magiclink', 'recovery', 'signup' when Supabase includes it. */
  type: string | null;
  error: string | null;
  errorDescription: string | null;
}

/** True for brushline://auth-callback (any query/fragment), false otherwise. */
export function isAuthCallbackUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const m = /^brushline:\/\/([^/?#]+)/i.exec(url.trim());
  return !!m && m[1].toLowerCase() === 'auth-callback';
}

function paramsOf(part: string): URLSearchParams {
  return new URLSearchParams(part.startsWith('?') || part.startsWith('#') ? part.slice(1) : part);
}

/**
 * Extracts code/tokens/error from an auth redirect URL. Query params win over
 * fragment params. Returns all-null fields for URLs with nothing useful.
 * Never throws, even on malformed input.
 */
export function parseAuthCallback(url: string): AuthCallback {
  const empty: AuthCallback = {
    code: null, accessToken: null, refreshToken: null,
    type: null, error: null, errorDescription: null,
  };
  if (!url) return empty;
  const hashAt = url.indexOf('#');
  const fragment = hashAt >= 0 ? url.slice(hashAt + 1) : '';
  const beforeHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = beforeHash.indexOf('?');
  const query = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : '';
  const q = paramsOf(query);
  const f = paramsOf(fragment);
  const pick = (key: string) => q.get(key) || f.get(key) || null;
  return {
    code: pick('code'),
    accessToken: pick('access_token'),
    refreshToken: pick('refresh_token'),
    type: pick('type'),
    error: pick('error'),
    errorDescription: pick('error_description'),
  };
}

/** User-presentable message for a failed/expired sign-in link. */
export function authCallbackErrorMessage(cb: AuthCallback): string {
  const desc = (cb.errorDescription ?? '').replace(/\+/g, ' ').trim();
  if (/expired|invalid/i.test(desc) || cb.error === 'access_denied') {
    return 'That sign-in link has expired or was already used. Request a fresh one from the Groups tab.';
  }
  return desc || 'Sign-in did not complete. Request a fresh link from the Groups tab.';
}
