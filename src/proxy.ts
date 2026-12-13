import { NextRequest, NextResponse } from "next/server"
import { SESSION_COOKIE_NAME } from "@/lib/auth/session"

// Coarse, cookie-presence-only routing for the admin area - an
// "optimistic check" (see this file's own doc comment in Next.js:
// proxy "should not be used as a full session management or
// authorization solution"). Sessions themselves live in Redis (see
// session.ts's own "no Postgres fallback" comment), and a Redis round
// trip on every request is exactly what proxy is meant to avoid.
// Every protected page still does its own full getSession() lookup
// exactly as before (dashboard/page.tsx, table/[backendId]/page.tsx) -
// a stale/revoked cookie still gets caught there, just one redirect
// later than here, same as before this file existed. This proxy's
// only job is routing: send a signed-in visitor straight to the
// dashboard, an unsigned one straight to signin, carrying the page
// they actually wanted as "rd" so signin can send them there instead
// of always dropping them on the dashboard.
export function proxy(request: NextRequest) {
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value)
  const { pathname, search } = request.nextUrl

  if (pathname === "/admin" || pathname === "/admin/") {
    return NextResponse.redirect(new URL(hasSession ? "/admin/dashboard" : "/admin/auth/access-control/signin", request.url))
  }

  if (pathname.startsWith("/admin/dashboard") || pathname === "/admin/choose-role") {
    if (hasSession) {
      return NextResponse.next()
    }
    const signinUrl = new URL("/admin/auth/access-control/signin", request.url)
    signinUrl.searchParams.set("rd", pathname + search)
    return NextResponse.redirect(signinUrl)
  }

  if (pathname === "/admin/auth/access-control/signin" && hasSession) {
    return NextResponse.redirect(new URL("/admin/dashboard", request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/admin", "/admin/dashboard/:path*", "/admin/choose-role", "/admin/auth/access-control/signin"],
}
