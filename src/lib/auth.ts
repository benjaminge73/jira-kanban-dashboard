// Shared-password auth, stored in
// APP_PASSWORD. Login sets an httpOnly cookie holding a token derived from the
// password; the middleware validates it. Uses Web Crypto so it also runs on edge.

export const SESSION_COOKIE = "km_session"

export async function sessionToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`kanban-maister::${password}`)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Expected cookie token for the configured password, or null if auth is disabled. */
export async function expectedToken(): Promise<string | null> {
  const pw = process.env.APP_PASSWORD
  if (!pw) return null
  return sessionToken(pw)
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}
