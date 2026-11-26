import "server-only";

export const GATEWAY_URL = process.env.GATEWAY_URL ?? "http://127.0.0.1:4000";
export const ACCESS_COOKIE = "agx_at";
export const REFRESH_COOKIE = "agx_rt";

/** Only same-site relative paths; anything else could turn a redirect into a phishing hop. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
}
