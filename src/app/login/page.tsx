"use client"

/**
 * Shared-password login page (POST /api/auth → httpOnly km_session cookie).
 * Every string goes through t() rather than being hardcoded French.
 *
 * The neon-flicker / glitch / btn-pulse keyframes already lived in globals.css —
 * they came over with the theme and simply had no page using them.
 */

import { useState, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { motion, stagger, type Variants } from "framer-motion"
import { Lock, Eye, EyeOff, ChevronRight } from "lucide-react"
import { useLanguage } from "@/lib/i18n/context"

const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { delayChildren: stagger(0.12, { startDelay: 0.2 }) } },
}
const itemVariants: Variants = {
    hidden: { opacity: 0, y: 24 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: "easeOut" } },
}

const MONO = "var(--font-geist-mono)"

function Spinner() {
    return (
        <svg style={{ width: 14, height: 14, animation: "login-spin 0.8s linear infinite" }}
            viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
    )
}

function LoginForm() {
    const router = useRouter()
    const params = useSearchParams()
    const { t } = useLanguage()
    const [password, setPassword] = useState("")
    const [showPassword, setShowPassword] = useState(false)
    const [focused, setFocused] = useState(false)
    const [error, setError] = useState(false)
    const [loading, setLoading] = useState(false)
    const [success, setSuccess] = useState(false)

    const submit = async (e: React.SubmitEvent) => {
        e.preventDefault()
        if (!password) return
        setLoading(true)
        setError(false)
        try {
            const res = await fetch("/api/auth", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            })
            if (!res.ok) {
                setError(true)
                setLoading(false)
                return
            }
            setSuccess(true)
            // Same-origin only: resolve "next" the way the browser will, then
            // compare origins ("//evil.com", "/\\evil.com", "/\t/evil.com" all leave).
            const next = new URL(params.get("next") || "/dashboard", window.location.origin)
            // Push the absolute href, not the pathname: a pathname like "//evil.com"
            // would be read again as protocol-relative.
            router.push(next.origin === window.location.origin ? next.href : "/dashboard")
            router.refresh()
        } catch {
            setError(true)
            setLoading(false)
        }
    }

    const idle = loading || !password

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-background">
            <motion.div initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.2, duration: 0.5 }}
                style={{ position: "fixed", top: 20, left: 72, fontFamily: MONO, fontSize: 10, color: "rgba(0,212,255,0.4)", letterSpacing: "0.15em", userSelect: "none" }}>
                SYS_v3.0.0 // SECURE_BOOT
            </motion.div>
            <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.4, duration: 0.5 }}
                style={{ position: "fixed", top: 20, right: 72, fontFamily: MONO, fontSize: 10, color: "rgba(0,212,255,0.4)", letterSpacing: "0.15em", userSelect: "none" }}>
                ENCRYPTED // AES-256
            </motion.div>

            <motion.div variants={containerVariants} initial="hidden" animate="visible"
                className="relative flex flex-col items-center gap-8 px-4" style={{ maxWidth: 520, width: "100%" }}>

                <motion.div variants={itemVariants} className="text-center select-none" style={{ lineHeight: 1 }}>
                    <div className="animate-glitch" style={{ fontFamily: "var(--font-geist-sans)", fontSize: "clamp(3rem, 10vw, 5.5rem)", fontWeight: 900, letterSpacing: "0.45em", color: "#e2ecf7", textTransform: "uppercase" }}>
                        KANBAN
                    </div>
                    <div className="animate-neon-flicker" style={{ fontFamily: "var(--font-geist-sans)", fontSize: "clamp(3.5rem, 12vw, 6.5rem)", fontWeight: 900, letterSpacing: "0.1em", marginTop: "-0.1em" }}>
                        mAIster
                    </div>
                </motion.div>

                <motion.div variants={itemVariants} className="text-center">
                    <p style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.35em", color: "rgba(106,144,184,0.8)", textTransform: "uppercase" }}>
                        {t("auth.tagline")}
                    </p>
                </motion.div>

                <motion.div variants={itemVariants} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg, transparent, rgba(0,212,255,0.3))" }} />
                    <div style={{ width: 4, height: 4, background: "#00d4ff", transform: "rotate(45deg)", boxShadow: "0 0 8px #00d4ff" }} />
                    <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg, rgba(0,212,255,0.3), transparent)" }} />
                </motion.div>

                <motion.div variants={itemVariants} style={{ width: "100%", background: "rgba(7,21,40,0.85)", backdropFilter: "blur(12px)", border: "1px solid rgba(0,212,255,0.2)", borderRadius: 12, padding: "32px 32px 28px", boxShadow: "0 0 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(0,212,255,0.06)", position: "relative", overflow: "hidden" }}>
                    <form onSubmit={(e) => void submit(e)}style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                            <div style={{ width: 32, height: 32, borderRadius: 8, background: "rgba(0,212,255,0.08)", border: "1px solid rgba(0,212,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 0 12px rgba(0,212,255,0.1)" }}>
                                <Lock size={14} color="#00d4ff" />
                            </div>
                            <p style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.2em", color: "rgba(0,212,255,0.7)", textTransform: "uppercase" }}>
                                {t("auth.restricted")}
                            </p>
                        </div>

                        <div style={{ position: "relative" }}>
                            <label htmlFor="password" className="sr-only">{t("auth.password")}</label>
                            <input
                                id="password"
                                type={showPassword ? "text" : "password"}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                onFocus={() => setFocused(true)}
                                onBlur={() => setFocused(false)}
                                placeholder="••••••••••••"
                                autoFocus
                                autoComplete="current-password"
                                style={{
                                    width: "100%", background: "rgba(0,212,255,0.04)",
                                    border: `1px solid ${focused ? "rgba(0,212,255,0.6)" : "rgba(0,212,255,0.18)"}`,
                                    borderRadius: 8, padding: "12px 44px 12px 16px", color: "#e2ecf7",
                                    fontFamily: MONO, fontSize: 16,
                                    letterSpacing: password && !showPassword ? "0.25em" : "0.05em",
                                    outline: "none",
                                    boxShadow: focused ? "0 0 0 1px rgba(0,212,255,0.3), 0 0 20px rgba(0,212,255,0.12)" : "none",
                                    transition: "border-color 0.2s, box-shadow 0.2s", boxSizing: "border-box",
                                }}
                            />
                            <button type="button" onClick={() => setShowPassword(!showPassword)} tabIndex={-1}
                                aria-label={t("auth.password")}
                                style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", padding: 4, cursor: "pointer", color: "rgba(0,212,255,0.45)", display: "flex", alignItems: "center" }}>
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>

                        {error && (
                            <p role="alert" style={{ fontFamily: MONO, fontSize: 12, color: "#ff4d6d", background: "rgba(255,77,109,0.08)", border: "1px solid rgba(255,77,109,0.25)", borderRadius: 6, padding: "8px 12px", letterSpacing: "0.05em" }}>
                                {t("auth.error")}
                            </p>
                        )}

                        {success ? (
                            <div style={{ width: "100%", padding: "13px 20px", background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.4)", borderRadius: 8, color: "#00ff88", fontFamily: MONO, fontSize: 13, fontWeight: 600, letterSpacing: "0.2em", textTransform: "uppercase", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, boxShadow: "0 0 20px rgba(0,255,136,0.15)" }}>
                                <Spinner />
                                {t("auth.granted")}
                            </div>
                        ) : (
                            <button type="submit" disabled={idle} className={!idle ? "animate-btn-pulse" : ""}
                                style={{
                                    width: "100%", padding: "13px 20px",
                                    background: idle ? "rgba(0,255,136,0.08)" : "rgba(0,255,136,0.12)",
                                    border: `1px solid ${idle ? "rgba(0,255,136,0.2)" : "rgba(0,255,136,0.5)"}`,
                                    borderRadius: 8, color: idle ? "rgba(0,255,136,0.4)" : "#00ff88",
                                    fontFamily: MONO, fontSize: 13, fontWeight: 600, letterSpacing: "0.25em",
                                    textTransform: "uppercase", cursor: idle ? "not-allowed" : "pointer",
                                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                                    transition: "all 0.2s",
                                }}>
                                {loading ? <><Spinner />{t("auth.authenticating")}</> : <>{t("auth.submit")}<ChevronRight size={14} /></>}
                            </button>
                        )}
                    </form>
                </motion.div>

                <motion.div variants={itemVariants} style={{ textAlign: "center", fontFamily: MONO, fontSize: 10, letterSpacing: "0.2em", color: "rgba(106,144,184,0.4)", textTransform: "uppercase", userSelect: "none" }}>
                    {t("auth.footer")}
                </motion.div>
            </motion.div>

            <style>{`@keyframes login-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
    )
}

export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <LoginForm />
        </Suspense>
    )
}
