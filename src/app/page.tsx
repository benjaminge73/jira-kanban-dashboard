import { redirect } from "next/navigation"

// No login (public showcase): go straight to the dashboard.
export default function RootPage() {
    redirect("/dashboard")
}
