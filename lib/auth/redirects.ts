const REDIRECT_KEY = "qw_post_login_redirect";
const DEFAULT_REDIRECT = "/dashboard";

export type RedirectStorage = Pick<Storage, "getItem" | "removeItem" | "setItem">;

export function normalizePostLoginRedirect(value: string | null | undefined, fallback = DEFAULT_REDIRECT): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }

  try {
    const parsed = new URL(value, "https://quizworld.local");
    if (parsed.origin !== "https://quizworld.local" || parsed.pathname === "/login") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function rememberPostLoginRedirect(storage: RedirectStorage | null, next: string): string {
  const normalized = normalizePostLoginRedirect(next);
  try {
    storage?.setItem(REDIRECT_KEY, normalized);
  } catch {
    // Storage may be unavailable or restricted; callers still carry `next` in the URL.
  }
  return normalized;
}

export function consumePostLoginRedirect(storage: RedirectStorage, requested?: string | null): string {
  let stored: string | null = null;
  try {
    stored = storage.getItem(REDIRECT_KEY);
    storage.removeItem(REDIRECT_KEY);
  } catch {
    // Ignore storage access denials and fall back to the URL parameter/default.
  }
  return normalizePostLoginRedirect(requested || stored);
}

/**
 * Single reader for the login page's return-path URL parameter. `next` is the
 * one supported convention (also used by /auth/callback and buildLoginHref);
 * the legacy `redirect` alias emitted by older middleware is still read so an
 * operator's stale bookmark returns to Admin instead of the default page.
 * Whatever is returned must still pass normalizePostLoginRedirect before use.
 */
export function resolveLoginReturnParam(search: string): string | null {
  const params = new URLSearchParams(search);
  return params.get("next") ?? params.get("redirect");
}

export function peekPostLoginRedirect(storage: Pick<RedirectStorage, "getItem">, requested?: string | null): string {
  let stored: string | null = null;
  try {
    stored = storage.getItem(REDIRECT_KEY);
  } catch {
    // Ignore storage access denials and fall back to the URL parameter/default.
  }
  return normalizePostLoginRedirect(requested || stored);
}

export function prepareHostLogin(
  storage: RedirectStorage | null,
  quizId: string | null,
  mode?: string | null,
): string {
  const params = new URLSearchParams();
  if (quizId) params.set("quiz", quizId);
  const normalizedMode = mode?.trim().toLowerCase();
  if (normalizedMode === "classic" || normalizedMode === "survival" || normalizedMode === "team") {
    params.set("mode", normalizedMode);
  }
  const query = params.toString();
  const next = query ? `/host?${query}` : "/host";
  return buildLoginHref(rememberPostLoginRedirect(storage, next));
}

export function buildLoginHref(next: string): string {
  return `/login?next=${encodeURIComponent(normalizePostLoginRedirect(next))}`;
}

export function validateNewPassword(password: string, confirmation: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password !== confirmation) return "Passwords do not match.";
  return null;
}
