/**
 * Phase 4 (CHG-0002) reminder rules: who gets which expiration reminder today.
 *
 * Pure functions with no imports, so the daily job, the admin function and
 * the automated tests (reminderRules.test.ts) all use exactly the same rules.
 *
 *   before the due date  d90, d60, d30, d14, d7: the latest step reached
 *                        (an item added 45 days out gets d60 that day)
 *   on the due date      due
 *   after the due date   overdue_1 (the day after), overdue_8, overdue_15, ...
 *
 * Owners get every step. Once overdue, the backup owner gets it too, and
 * admins get a summary. The database (notification_log) makes sure each step
 * goes to each person once per due date.
 */

export const REMINDER_DAYS = [90, 60, 30, 14, 7] as const
export const OVERDUE_REPEAT_DAYS = 7
export const COMPLIANCE_TIME_ZONE = 'America/Phoenix'

const ADMIN_ROLES = ['master_admin', 'admin']

export type ReminderChannel = 'email' | 'in_app' | 'admin_summary'
export type RecipientRole = 'owner' | 'backup' | 'admin'

export interface ReminderItem {
  id: string
  organization_id: string
  title: string
  department_id: string
  expiration_date: string | null
  next_due_date: string | null
  does_not_expire: boolean
  admin_only: boolean
  owner_user_id: string | null
  backup_owner_user_id: string | null
}

export interface ReminderMember {
  id: string
  organization_id: string | null
  email: string
  full_name: string | null
  role: string
  is_active: boolean | null
  is_super_admin: boolean | null
  /** Departments granted in user_department_access (admins need none). */
  department_ids: string[]
}

export interface PlannedReminder {
  item: ReminderItem
  recipient: ReminderMember
  recipientRole: RecipientRole
  intervalKey: string
  channel: ReminderChannel
  dueDate: string
  daysUntilDue: number
}

/** "Today" as YYYY-MM-DD in the compliance time zone. */
export function todayIn(now: Date, timeZone: string = COMPLIANCE_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** Same rule as the Phase 3 status view: the earlier of the two dates. */
export function itemDueDate(item: Pick<ReminderItem, 'expiration_date' | 'next_due_date'>): string | null {
  const dates = [item.expiration_date, item.next_due_date].filter((d): d is string => !!d)
  if (dates.length === 0) return null
  return dates.sort()[0]
}

/** The reminder step for an item due in `daysUntilDue` days, or null if none yet. */
export function reminderInterval(daysUntilDue: number): string | null {
  if (daysUntilDue > REMINDER_DAYS[0]) return null
  if (daysUntilDue > 0) {
    // Smallest step that has been reached, e.g. 45 days left -> d60, 7 -> d7, 3 -> d7
    const reached = REMINDER_DAYS.filter(step => daysUntilDue <= step)
    return `d${reached[reached.length - 1]}`
  }
  if (daysUntilDue === 0) return 'due'
  const daysOverdue = -daysUntilDue
  const week = Math.floor((daysOverdue - 1) / OVERDUE_REPEAT_DAYS)
  return `overdue_${1 + week * OVERDUE_REPEAT_DAYS}`
}

export const isOverdueInterval = (intervalKey: string) => intervalKey.startsWith('overdue_')

export const isAdminMember = (member: Pick<ReminderMember, 'role'>) => ADMIN_ROLES.includes(member.role)

/** Mirrors public.user_can_access_department() plus the admin-only rule. */
export function canReceiveFor(member: ReminderMember, item: ReminderItem): boolean {
  if (!member.is_active || member.organization_id !== item.organization_id) return false
  const admin = isAdminMember(member) || member.is_super_admin === true
  if (item.admin_only && !isAdminMember(member)) return false
  return admin || member.department_ids.includes(item.department_id)
}

/**
 * Everything that should go out today, before the "already sent" check.
 * Owners and backup owners get an email and an in-app notification; admins
 * get one admin_summary entry per overdue item (grouped into one email).
 */
export function planReminders(items: ReminderItem[], members: ReminderMember[], today: string): PlannedReminder[] {
  const byId = new Map(members.map(m => [m.id, m]))
  const planned: PlannedReminder[] = []

  for (const item of items) {
    if (item.does_not_expire) continue
    const dueDate = itemDueDate(item)
    if (!dueDate) continue
    const daysUntilDue = daysBetween(today, dueDate)
    const intervalKey = reminderInterval(daysUntilDue)
    if (!intervalKey) continue
    const overdue = isOverdueInterval(intervalKey)

    const personal: Array<[string | null, RecipientRole]> = [[item.owner_user_id, 'owner']]
    if (overdue) personal.push([item.backup_owner_user_id, 'backup'])

    const notified = new Set<string>()
    for (const [userId, recipientRole] of personal) {
      const recipient = userId ? byId.get(userId) : undefined
      if (!recipient || !canReceiveFor(recipient, item)) continue
      notified.add(recipient.id)
      for (const channel of ['email', 'in_app'] as const) {
        planned.push({ item, recipient, recipientRole, intervalKey, channel, dueDate, daysUntilDue })
      }
    }

    if (overdue) {
      for (const admin of members) {
        if (!isAdminMember(admin) || notified.has(admin.id) || !canReceiveFor(admin, item)) continue
        planned.push({ item, recipient: admin, recipientRole: 'admin', intervalKey, channel: 'admin_summary', dueDate, daysUntilDue })
      }
    }
  }

  return planned
}

/** "30 days remaining", "Due today", "8 days overdue". */
export function describeDays(daysUntilDue: number): string {
  if (daysUntilDue === 0) return 'Due today'
  if (daysUntilDue > 0) return `${daysUntilDue} day${daysUntilDue === 1 ? '' : 's'} remaining`
  const late = -daysUntilDue
  return `${late} day${late === 1 ? '' : 's'} overdue`
}
