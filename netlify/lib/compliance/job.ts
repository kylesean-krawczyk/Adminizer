/**
 * The Phase 4 daily reminder job (CHG-0002).
 *
 * 1. Load items with a due date, members and their department access.
 * 2. planReminders() decides what is due today (reminderRules.ts).
 * 3. Each reminder is reserved in notification_log first
 *    (claim_compliance_notification); the database refuses a second
 *    reservation of the same reminder, so nothing is ever sent twice.
 * 4. Send (email through Resend, in-app row), then mark the log row sent or
 *    failed. A failed row lets tomorrow's run try again.
 *
 * In practice mode (dry run) step 3 only writes dry_run rows and step 4 is
 * skipped: the result and the function log list what would have gone out.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  describeDays,
  planReminders,
  todayIn,
  type PlannedReminder,
  type ReminderItem,
  type ReminderMember
} from './reminderRules.ts'
import { buildAdminSummaryEmail, buildReminderEmail, sendEmail, type ReminderEmailRow } from './email.ts'
import { getAppUrl, itemPath, loadDepartmentNames } from './server.ts'

export interface JobResult {
  today: string
  dryRun: boolean
  itemsChecked: number
  planned: number
  alreadySent: number
  sent: number
  failed: number
  wouldSend: string[]
  errors: string[]
}

const ITEM_COLUMNS =
  'id, organization_id, title, department_id, expiration_date, next_due_date, does_not_expire, admin_only, owner_user_id, backup_owner_user_id'

export async function loadMembers(supabase: SupabaseClient, organizationIds: string[]): Promise<ReminderMember[]> {
  if (organizationIds.length === 0) return []
  const [{ data: profiles, error: profileError }, { data: access, error: accessError }] = await Promise.all([
    supabase.from('user_profiles')
      .select('id, organization_id, email, full_name, role, is_active, is_super_admin')
      .in('organization_id', organizationIds),
    supabase.from('user_department_access')
      .select('user_id, organization_id, department_id')
      .in('organization_id', organizationIds)
  ])
  if (profileError) throw new Error(`Loading members: ${profileError.message}`)
  if (accessError) throw new Error(`Loading department access: ${accessError.message}`)

  const departments = new Map<string, string[]>()
  for (const row of access || []) {
    const list = departments.get(row.user_id as string) || []
    list.push(row.department_id as string)
    departments.set(row.user_id as string, list)
  }
  return (profiles || []).map(p => ({ ...(p as Omit<ReminderMember, 'department_ids'>), department_ids: departments.get(p.id as string) || [] }))
}

async function claim(supabase: SupabaseClient, p: PlannedReminder, dryRun: boolean): Promise<string | null> {
  const { data, error } = await supabase.rpc('claim_compliance_notification', {
    p_organization_id: p.item.organization_id,
    p_item_id: p.item.id,
    p_item_title: p.item.title,
    p_recipient_id: p.recipient.id,
    p_recipient_email: p.recipient.email,
    p_interval_key: p.intervalKey,
    p_channel: p.channel,
    p_due_date: p.dueDate,
    p_dry_run: dryRun
  })
  if (error) throw new Error(`Reserving reminder: ${error.message}`)
  return (data as string | null) ?? null
}

async function finish(supabase: SupabaseClient, logIds: string[], error: string | null) {
  if (logIds.length === 0) return
  await supabase
    .from('notification_log')
    .update({ status: error ? 'failed' : 'sent', error: error ? error.slice(0, 2000) : null, sent_at: new Date().toISOString() })
    .in('id', logIds)
}

export async function runComplianceNotifications(options: {
  supabase: SupabaseClient
  dryRun: boolean
  now?: Date
  /** Limit to one organization ("Run now" from an admin). */
  organizationId?: string
}): Promise<JobResult> {
  const { supabase, dryRun } = options
  const today = todayIn(options.now ?? new Date())
  const result: JobResult = { today, dryRun, itemsChecked: 0, planned: 0, alreadySent: 0, sent: 0, failed: 0, wouldSend: [], errors: [] }

  // A run that crashed mid-send leaves rows in 'sending'; release them so they are retried.
  await supabase
    .from('notification_log')
    .update({ status: 'failed', error: 'Interrupted before sending finished' })
    .eq('status', 'sending')
    .lt('sent_at', new Date(Date.now() - 60 * 60 * 1000).toISOString())

  let itemQuery = supabase
    .from('compliance_items')
    .select(ITEM_COLUMNS)
    .eq('does_not_expire', false)
    .or('expiration_date.not.is.null,next_due_date.not.is.null')
  if (options.organizationId) itemQuery = itemQuery.eq('organization_id', options.organizationId)
  const { data: itemRows, error: itemError } = await itemQuery
  if (itemError) throw new Error(`Loading compliance items: ${itemError.message}`)
  const items = (itemRows || []) as ReminderItem[]
  result.itemsChecked = items.length

  const organizationIds = [...new Set(items.map(i => i.organization_id))]
  const members = await loadMembers(supabase, organizationIds)
  const memberName = new Map(members.map(m => [m.id, m.full_name || m.email]))
  const departmentName = await loadDepartmentNames(supabase, organizationIds)
  const { data: orgRows } = organizationIds.length
    ? await supabase.from('organizations').select('id, name').in('id', organizationIds)
    : { data: [] }
  const organizationName = new Map((orgRows || []).map(o => [o.id as string, o.name as string]))

  const appUrl = getAppUrl()
  const rowFor = (p: PlannedReminder): ReminderEmailRow => ({
    itemTitle: p.item.title,
    departmentName: departmentName(p.item.organization_id, p.item.department_id),
    dueDate: p.dueDate,
    daysUntilDue: p.daysUntilDue,
    ownerName: p.item.owner_user_id ? memberName.get(p.item.owner_user_id) ?? null : null,
    backupOwnerName: p.item.backup_owner_user_id ? memberName.get(p.item.backup_owner_user_id) ?? null : null,
    link: `${appUrl}${itemPath(p.item.id)}`
  })

  const planned = planReminders(items, members, today)
  result.planned = planned.length
  const summaries = new Map<string, Array<{ p: PlannedReminder; logId: string }>>()

  for (const p of planned) {
    try {
      const logId = await claim(supabase, p, dryRun)
      if (!logId) {
        result.alreadySent++
        continue
      }
      const label = `${p.channel} to ${p.recipient.email} (${p.recipientRole}): ${p.item.title}, ${p.intervalKey}, ${describeDays(p.daysUntilDue)}`

      if (p.channel === 'admin_summary') {
        const list = summaries.get(p.recipient.id) || []
        list.push({ p, logId })
        summaries.set(p.recipient.id, list)
        if (dryRun) result.wouldSend.push(label)
        continue
      }
      if (dryRun) {
        result.wouldSend.push(label)
        continue
      }

      try {
        if (p.channel === 'email') {
          await sendEmail(buildReminderEmail({
            to: p.recipient.email,
            recipientName: p.recipient.full_name,
            recipientRole: p.recipientRole === 'backup' ? 'backup' : 'owner',
            organizationName: organizationName.get(p.item.organization_id) || 'Adminizer',
            row: rowFor(p)
          }))
        } else {
          const row = rowFor(p)
          const { error } = await supabase.from('user_notifications').insert({
            organization_id: p.item.organization_id,
            recipient_id: p.recipient.id,
            item_id: p.item.id,
            kind: 'compliance_reminder',
            title: `${p.item.title}: ${describeDays(p.daysUntilDue).toLowerCase()}`,
            body: `${row.departmentName} Â· due ${row.dueDate}${p.recipientRole === 'backup' ? ' Â· you are the backup owner' : ''}`,
            link: itemPath(p.item.id)
          })
          if (error) throw new Error(error.message)
        }
        await finish(supabase, [logId], null)
        result.sent++
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await finish(supabase, [logId], message)
        result.failed++
        result.errors.push(`${label}: ${message}`)
      }
    } catch (err) {
      result.failed++
      result.errors.push(err instanceof Error ? err.message : String(err))
    }
  }

  // One summary email per admin
  if (!dryRun) {
    for (const entries of summaries.values()) {
      const recipient = entries[0].p.recipient
      const logIds = entries.map(e => e.logId)
      try {
        await sendEmail(buildAdminSummaryEmail({
          to: recipient.email,
          recipientName: recipient.full_name,
          organizationName: organizationName.get(entries[0].p.item.organization_id) || 'Adminizer',
          rows: entries.map(e => rowFor(e.p))
        }))
        await finish(supabase, logIds, null)
        result.sent += entries.length
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await finish(supabase, logIds, message)
        result.failed += entries.length
        result.errors.push(`admin summary to ${recipient.email}: ${message}`)
      }
    }
  }

  return result
}
