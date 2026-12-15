import { NextResponse, type NextRequest } from "next/server"
import { SESSION_COOKIE, sessionToken, safeEqual } from "@/lib/auth"

export async function POST(req: NextRequest) {
  const password = process.env.APP_PASSWORD
  let submitted = ""
  try {
    const body = await req.json()
    submitted = typeof body?.password === "string" ? body.password : ""
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  // No password configured → accept (dev).
  if (password && !safeEqual(submitted, password)) {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 401 })
  }

  const res = NextResponse.json({ ok: true })
  if (password) {
    res.cookies.set(SESSION_COOKIE, await sessionToken(password), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    })
  }
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(SESSION_COOKIE)
  return res
}
