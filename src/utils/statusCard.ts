/**
 * Phase 5 status cards: one overall state for a registry tool, worked out
 * from the compliance items linked to it (compliance_items.linked_tool_id).
 * Each item's own status comes from the compliance_items_with_status view;
 * nothing here re-computes dates, so the card always agrees with the item
 * badges and the Phase 4 reminders.
 *
 * Self-contained (no imports) so `npm run test:status-cards` can run it
 * directly with Node.
 */

export type StatusCardState = 'overdue' | 'due_soon' | 'needs_date' | 'current' | 'no_items'

/** The fields of a compliance_items_with_status row the card needs. */
export interface StatusCardItem {
  id: string
  title: string
  status: 'current' | 'due_soon' | 'overdue' | 'no_expiration'
  due_date: string | null
  needs_date: boolean
  owner_user_id: string | null
}

export interface StatusCardSummary<T extends StatusCardItem> {
  state: StatusCardState
  /** The dated item due first (the one that drives Current / Due Soon / Overdue), or null. */
  nextItem: T | null
  /** Linked items that still need a due date. */
  missingDates: T[]
}

export const STATUS_CARD_LABELS: Record<StatusCardState, string> = {
  overdue: 'Overdue',
  due_soon: 'Due Soon',
  needs_date: 'Needs date',
  current: 'Current',
  no_items: 'No linked items'
}

/**
 * Worst state wins: Overdue, then Due Soon, then Needs date (an item we
 * cannot judge), then Current. Items that never expire count as current.
 */
export function summarizeStatusCard<T extends StatusCardItem>(items: T[]): StatusCardSummary<T> {
  const missingDates = items.filter(i => i.needs_date)
  const dated = items
    .filter(i => i.due_date)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : a.title.localeCompare(b.title)))
  const nextItem = dated[0] ?? null

  let state: StatusCardState
  if (items.length === 0) state = 'no_items'
  else if (items.some(i => i.status === 'overdue')) state = 'overdue'
  else if (items.some(i => i.status === 'due_soon')) state = 'due_soon'
  else if (missingDates.length > 0) state = 'needs_date'
  else state = 'current'

  return { state, nextItem, missingDates }
}
