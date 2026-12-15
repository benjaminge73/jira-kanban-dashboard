"use client"

import { useEffect, useState } from "react"

/**
 * True under the md breakpoint (768px). Post-mount, like the sidebar: SSR and the
 * first client paint stay identical.
 */
export function useNarrow(): boolean {
    const [narrow, setNarrow] = useState(false)
    useEffect(() => {
        const mq = window.matchMedia("(max-width: 767px)")
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setNarrow(mq.matches)
        const on = (e: MediaQueryListEvent) => setNarrow(e.matches)
        mq.addEventListener("change", on)
        return () => mq.removeEventListener("change", on)
    }, [])
    return narrow
}
