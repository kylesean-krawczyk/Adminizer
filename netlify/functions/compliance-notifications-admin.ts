/**
 * Phase 4 (CHG-0002): admin tools for expiration reminders.
 *
 * POST /.netlify/functions/compliance-notifications-admin
 * Authorization: Bearer <the signed-in user's Supabase access token>
 *
 *   { "action": "test", "itemId": "...", "recipientId": "..." }
 *       Sends a real, clearly marked test email and in-app notification for
 *       one item to one member, even in practice mode, so delivery can be
 *       checked. Logged as status "test"; never blocks real reminders.
 *   { "action": "run" }
 *       Runs today's reminders now for the caller's organization only.
 *       Respects practice mode.
 *
 * Only active admins may call it, and only for their own organization.
 */
import { runComplianceNotifications } from '../lib/compliance/job.ts'
import { buildReminderEmail, sendEmail } from '../lib/compliance/email.ts'
import { daysBetween, describeDays, isAdminMember, itemDueDate, todayIn } from '../lib/compliance/reminderRules.ts'
import { getAppUrl, getServiceClient, isDryRun, itemPath, json, loadDepartmentNames } from '../lib/compliance/server.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' })

  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Sign in first.' })

  let supabase
  try {
    supabase = getServiceClient()
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : 'Server not configured' })
  }

  // Who is calling? (verifies the token with Supabase)
  const { data: userData, error: userError } = await supabase.auth.getUser(token)
  if (userError || !userData?.user) return json(401, { error: 'Your session has expired. Sign in again.' })

  const { data: caller } = await supabase
    .from('user_profiles')
    .select('id, organization_id, role, is_active')
    .eq('id', userData.user.id)
    .maybeSingle()
  if (!caller?.organization_id || !caller.is_active || !isAdminMember(caller)) {
    return json(403, { error: 'Only admins can do this.' })
  }

  let body: { action?: string; itemId?: string; recipientId?: string }
  try {
    body = await request.json()
  } catch {
    return json(400, { error: 'Invalid request' })
  }

  if (body.action === 'run') {
    try {
      const result = await runComplianceNotifications({ supabase, dryRun: isDryRun(), organizationId: caller.organization_id })
      console.log('[compliance-notifications-admin] run by', caller.id, JSON.stringify(result))
      return json(200, result)
    } catch (err) {
      return json(500, { error: err instanceof Error ? err.message : 'The run failed' })
    }
  }

  if (body.action !== 'test') return json(400, { error: 'Unknown action' })
  if (!body.itemId || !UUID.test(body.itemId) || !body.recipientId || !UUID.test(body.recipientId)) {
    return json(400, { error: 'Choose an item and a recipient.' })
  }

  const { data: item } = await supabase
    .from('compliance_items')
    .select('id, organization_id, title, department_id, expiration_date, next_due_date, owner_user_id, backup_owner_user_id')
    .eq('id', body.itemId)
    .eq('organization_id', caller.organization_id)
    .maybeSingle()
  if (!item) return json(404, { error: 'Item not found in your organization.' })

  const { data: people } = await supabase
    .from('user_profiles')
    .select('id, email, full_name, is_active')
    .eq('organization_id', caller.organization_id)
    .in('id', [body.recipientId, item.owner_user_id, item.backup_owner_user_id].filter(Boolean) as string[])
  const recipient = (people || []).find(p => p.id === body.recipientId)
  if (!recipient || !recipient.is_active) return json(404, { error: 'Recipient not found or not active in your organization.' })
  const nameOf = (id: string | null) => {
    const p = (people || []).find(x => x.id === id)
    return p ? (p.full_name as string) || (p.email as string) : null
  }

  const { data: org } = await supabase.from('organizations').select('name').eq('id', caller.organization_id).maybeSingle()
  const departmentName = await loadDepartmentNames(supabase, [caller.organization_id])
  const today = todayIn(new Date())
  const dueDate = itemDueDate(item) ?? today
  const daysUntilDue = daysBetween(today, dueDate)
  const row = {
    itemTitle: item.title as string,
    departmentName: departmentName(caller.organization_id, item.department_id as string),
    dueDate,
    daysUntilDue,
    ownerName: nameOf(item.owner_user_id),
    backupOwnerName: nameOf(item.backup_owner_user_id),
    link: `${getAppUrl()}${itemPath(item.id)}`
  }

  const log = (channel: 'email' | 'in_app', error: string | null) =>
    supabase.from('notification_log').insert({
      organization_id: caller.organization_id,
      item_id: item.id,
      item_title: item.title,
      recipient_id: recipient.id,
      recipient_email: recipient.email,
      interval_key: 'test',
      channel,
      due_date: itemDueDate(item),
      status: 'test',
      error: error ? error.slice(0, 2000) : null
    })

  const outcome: { email: string; inApp: string } = { email: 'sent', inApp: 'created' }

  try {
    await sendEmail(buildReminderEmail({
      to: recipient.email as string,
      recipientName: recipient.full_name as string | null,
      recipientRole: recipient.id === item.backup_owner_user_id ? 'backup' : 'owner',
      organizationName: (org?.name as string) || 'Adminizer',
      row,
      test: true
    }))
    await log('email', null)
  } catch (err) {
    outcome.email = err instanceof Error ? err.message : 'failed'
    await log('email', outcome.email)
  }

  const { error: inAppError } = await supabase.from('user_notifications').insert({
    organization_id: caller.organization_id,
    recipient_id: recipient.id,
    item_id: item.id,
    kind: 'compliance_test',
    title: `[Test] ${item.title}: ${describeDays(daysUntilDue).toLowerCase()}`,
    body: 'Test notification sent by an admin. No action needed.',
    link: itemPath(item.id)
  })
  if (inAppError) outcome.inApp = inAppError.message
  await log('in_app', inAppError ? inAppError.message : null)

  console.log('[compliance-notifications-admin] test by', caller.id, 'for item', item.id, 'to', recipient.id, JSON.stringify(outcome))
  const ok = outcome.email === 'sent' && outcome.inApp === 'created'
  return json(ok ? 200 : 502, { ...outcome, to: recipient.email })
}
