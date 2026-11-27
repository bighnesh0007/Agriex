// Every security-relevant number in one place, so a review reads one file.
export const ACCESS_TOKEN_TTL_S = 10 * 60;
export const REFRESH_TOKEN_TTL_S = 30 * 24 * 60 * 60;
/** Two tabs refreshing at once is normal; only treat reuse as theft outside this window. */
export const REFRESH_RACE_GRACE_MS = 15_000;

export const OTP_LENGTH = 6;
export const OTP_TTL_S = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_REQUESTS_PER_PHONE = { limit: 3, windowS: 10 * 60 };
export const OTP_REQUESTS_PER_IP = { limit: 20, windowS: 60 * 60 };
export const PASSWORD_LOGINS_PER_IP = { limit: 10, windowS: 15 * 60 };

export const COOKIE_ACCESS = "agx_at";
export const COOKIE_REFRESH = "agx_rt";
/** Refresh cookie is only ever sent to the auth routes, never to app APIs. */
export const REFRESH_COOKIE_PATH = "/api/auth";

/**
 * Native apps have no cookie jar, so they send this header and get the refresh
 * token in the JSON body instead (to keep in Keychain/Keystore). Browsers can
 * never use it: see nativeClient() in app.ts.
 */
export const NATIVE_CLIENT_HEADER = "x-agx-client";
