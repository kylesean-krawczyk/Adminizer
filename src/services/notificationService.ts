import { supabase } from '../lib/supabase'
import type { ComplianceItemWithStatus } from '../types/compliance'

/**
 * Phase 4 (CHG-0002) expiration notifications, browser side.
 * Row level security limits users to their own in-app notifications and
 * admins to their organization's log. Sending happens only on the server
 * (Netlify functions); the browser never holds the service key.
 */

export interface UserNotification {
  id: string
  item_id: string | null
  kind: 'compliance_reminder' | 'compliance_test'
  title: string
  body: string | null
  link: string | null
  created_at: string
  read_at: string | null
}

export interface NotificationLogEntry {
  id: string
  recipient_id: string | null
  recipient_email: string | null
  interval_key: string
  channel: 'email' | 'in_app' | 'admin_summary'
  due_date: string | null
  status: 'sending' | 'sent' | 'failed' | 'dry_run' | 'test'
  error: string | null
  sent_at: string
}

export interface NotificationRunResult {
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

const isMissingTableError = (error: { code?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205')

const ADMIN_FUNCTION = '/.netlify/functions/compliance-notifications-admin'

export async function fetchMyNotifications(limit = 30): Promise<UserNotification[]> {
  const { data, error } = await supabase
    .from('user_notifications')
    .select('id, item_id, kind, title, body, link, created_at, read_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as UserNotification[]
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const { error } = await supabase
    .from('user_notifications')
    .update({ read_at: new Date().toISOString() })
    .in('id', ids)
    .is('read_at', null)
  if (error) throw error
}

/** Items the user owns or backs up, most urgent first (overdue, then soonest due, then undated). */
export async function fetchMyComplianceItems(userId: string): Promise<ComplianceItemWithStatus[]> {
  const { data, error } = await supabase
    .from('compliance_items_with_status')
    .select('*')
    .or(`owner_user_id.eq.${userId},backup_owner_user_id.eq.${userId}`)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('title')
  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as ComplianceItemWithStatus[]
}

/** Admins: every reminder logged for one item, newest first. */
export async function fetchItemNotificationLog(itemId: string): Promise<NotificationLogEntry[]> {
  const { data, error } = await supabase
    .from('notification_log')
    .select('id, recipient_id, recipient_email, interval_key, channel, due_date, status, error, sent_at')
    .eq('item_id', itemId)
    .order('sent_at', { ascending: false })
    .limit(50)
  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as NotificationLogEntry[]
}

async function callAdminFunction<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Sign in again.')

  let response: Response
  try {
    response = await fetch(ADMIN_FUNCTION, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  } catch {
    throw new Error('Could not reach the notification service.')
  }
  const result = await response.json().catch(() => null)
  if (response.status === 404 && !result) {
    throw new Error('The notification service runs on the Netlify site, not on a local copy of Adminizer.')
  }
  if (!response.ok) {
    const message = (result && (result.error || result.email || result.inApp)) || `Request failed (${response.status})`
    throw new Error(String(message))
  }
  return result as T
}

export const sendTestNotification = (itemId: string, recipientId: string) =>
  callAdminFunction<{ email: string; inApp: string; to: string }>({ action: 'test', itemId, recipientId })

export const runNotificationsNow = () => callAdminFunction<NotificationRunResult>({ action: 'run' })

export const INTERVAL_LABELS: Record<string, string> = {
  d90: '90 days before',
  d60: '60 days before',
  d30: '30 days before',
  d14: '14 days before',
  d7: '7 days before',
  due: 'Due date',
  test: 'Test'
}

export const intervalLabel = (key: string) =>
  INTERVAL_LABELS[key] ?? (key.startsWith('overdue_') ? `Overdue (day ${key.slice(8)})` : key)
