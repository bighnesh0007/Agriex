import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, GATEWAY_URL } from "./gateway";

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

/**
 * Server-side call to the gateway as the signed-in user. On 401 it sends the
 * browser through the silent-refresh route and back to `returnTo`.
 */
export async function api<T>(path: string, returnTo: string, init?: RequestInit): Promise<T> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token) redirect(`/api/auth/session?next=${encodeURIComponent(returnTo)}`);

  const forwardedFor = h.get("x-forwarded-for");
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    ...init,
    headers: { ...init?.headers, authorization: `Bearer ${token}`, ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}) },
    cache: "no-store",
  });
  if (res.status === 401) redirect(`/api/auth/session?next=${encodeURIComponent(returnTo)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? "request_failed");
  }
  return res.json() as Promise<T>;
}
