import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { SESSION_COOKIE, expectedToken, safeEqual } from "@/lib/auth"
import { isJiraConfigured } from "@/lib/jira/config"

const PUBLIC_PREFIXES = ["/login", "/api/auth", "/api/cron"]

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (isPublic(pathname)) return NextResponse.next()

  const expected = await expectedToken()
  if (!expected) {
    // No password: open in demo mode and in local dev. A production server with
    // live Jira data and no password fails CLOSED — an env var forgotten on a
    // deployment must not publish the tickets to anyone with the URL.
    if (isJiraConfigured() && process.env.NODE_ENV === "production") {
      return new NextResponse("APP_PASSWORD is required in live mode", { status: 503 })
    }
    return NextResponse.next()
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (token && safeEqual(token, expected)) return NextResponse.next()

  const url = request.nextUrl.clone()
  url.pathname = "/login"
  url.searchParams.set("next", pathname)
  return NextResponse.redirect(url)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
}
