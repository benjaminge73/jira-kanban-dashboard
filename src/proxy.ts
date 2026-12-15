import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { SESSION_COOKIE, expectedToken, safeEqual } from "@/lib/auth"

const PUBLIC_PREFIXES = ["/login", "/api/auth", "/api/cron"]

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (isPublic(pathname)) return NextResponse.next()

  const expected = await expectedToken()
  // No password configured (e.g. local dev) → app is open.
  if (!expected) return NextResponse.next()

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
