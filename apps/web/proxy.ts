import { type NextRequest, NextResponse } from "next/server";

/**
 * Cheap edge check only: no access cookie on a protected page means "go refresh".
 * Real authorisation happens in the services, which verify every token.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has("agx_at")) return NextResponse.next();
  const url = new URL("/api/auth/session", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/dashboard/:path*"] };
