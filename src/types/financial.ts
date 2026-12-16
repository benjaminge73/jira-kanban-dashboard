/**
 * Budget data (billed man-days vs planned budget), per squad.
 * Demo mode generates it (lib/mock/financial.ts); live mode has none: Jira
 * carries no financial data and the app has no store.
 */

export interface BilledDayEntry {
    id: number
    period_type: "week" | "month"
    /** "S51 2026" for a week, "Dec 2026" for a month. */
    period_label: string
    team: string
    /** Man-days billed over [start_date, end_date]. */
    billed_days: number
    year: number
    week_number: number | null
    month_number: number
    /** yyyy-MM-dd, inclusive. */
    start_date: string
    /** yyyy-MM-dd, inclusive. The running period stops at today. */
    end_date: string
}

/** Planned budget of one squad, in man-days for the whole month it covers. */
export interface PlannedRate {
    id: number
    team: string
    daily_rate: number
    effective_from: string
    effective_to: string | null
}

export interface BudgetChartPoint {
    period: string
    order: number
    period_start?: string
    period_end?: string
    [key: string]: number | string | undefined
}

export interface DateRange {
    from?: string  // yyyy-MM-dd
    to?: string    // yyyy-MM-dd
}
