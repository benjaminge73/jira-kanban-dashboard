import type { RejectionCategory, StatusCategory } from "@/lib/status-map"

export type KanbanTicket = {
    issue_key: string
    project_key: string
    team: string // squad, from the Jira Team field, e.g. "Squad Mobile"
    issue_type: string
    is_bug: boolean // issue_type in (Bug, Defect) — the aggregate "quality defect" family
    is_defect: boolean // issue_type === Defect — a subset of is_bug, split out for its own chart
    is_epic: boolean // issue_type === Epic
    summary: string
    status: string
    status_category: StatusCategory
    created_date: string // ISO Date String
    resolution_date: string | null // ISO Date String
    story_points: number // Jira "Story Points" (customfield_10034)
    dev_mandays: number // timespent seconds / 28800 (8h day)
    sprint_ids: number[] // ids of the sprints this ticket belongs to
    epic_link: string | null // parent epic key
    priority: string | null
}

export type StatusTransition = {
    id: number // numeric identifier (sequential)
    issue_key: string
    from_status: string | null
    to_status: string
    transition_date: string // ISO Date String
    author: string | null
}

export type RejectionEvent = {
    status: string // the target status it was pushed back to
    from_status: string // the status it was rejected from
    transition_date: string // date of the rejection transition
    category: RejectionCategory // The original phase where it was rejected
}

export type GroupedRejectedTicket = {
    issue_key: string
    summary: string
    current_status: string
    rejections: RejectionEvent[]
}

export type TeamBackflowStats = {
    total_tickets: number
    rejected_tickets: number
    total_points: number
    rejected_points: number
    rejections_by_category: Record<RejectionCategory, number>
}

export type BackflowKPIs = {
    first_time_right_pct: number
    first_time_right_points_pct: number
    rejections_by_category: Record<RejectionCategory, number>
    rejections_detail_by_team: {
        [team: string]: GroupedRejectedTicket[]
    }
    teams: Record<string, TeamBackflowStats>
    total_tickets: number
    tickets_with_rejection: number
}
