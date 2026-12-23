import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, isValidSessionToken } from "@/lib/auth";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/login") ||
    pathname.startsWith("/api/ping") ||
    // The phone app's API: no session cookie, each route checks its own
    // bearer token (withDevice in src/lib/device-auth.ts) or, for pairing,
    // the passcode.
    pathname === "/api/device" ||
    pathname.startsWith("/api/device/") ||
    pathname.startsWith("/api/activity/") ||
    pathname === "/api/activity" ||
    pathname.startsWith("/api/sync/") ||
    pathname.startsWith("/api/bes/") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon")
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!(await isValidSessionToken(token))) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
