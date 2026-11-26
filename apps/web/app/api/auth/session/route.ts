import { type NextRequest, NextResponse } from "next/server";
import { GATEWAY_URL, REFRESH_COOKIE, safeNext } from "@/lib/server/gateway";

/**
 * Silent refresh. The refresh cookie is scoped to /api/auth, so page requests never
 * carry it; pages with an expired access token bounce here, we rotate the refresh
 * token via the auth service, and send the browser back where it was going.
 */
export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const rt = req.cookies.get(REFRESH_COOKIE)?.value;

  if (rt) {
    const upstream = await fetch(`${GATEWAY_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { cookie: `${REFRESH_COOKIE}=${rt}`, ...(req.headers.get("x-forwarded-for") ? { "x-forwarded-for": req.headers.get("x-forwarded-for")! } : {}) },
      cache: "no-store",
    });
    // 409: another tab rotated this token a moment ago and its cookies are already set.
    if (upstream.ok || upstream.status === 409) {
      const res = NextResponse.redirect(new URL(next, req.url), 303);
      for (const c of upstream.headers.getSetCookie()) res.headers.append("set-cookie", c);
      return res;
    }
  }

  const login = new URL("/login", req.url);
  login.searchParams.set("next", next);
  return NextResponse.redirect(login, 303);
}
