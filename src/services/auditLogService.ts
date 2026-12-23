import { supabase } from '../lib/supabase'
import { auditActionsInGroup, auditDateRange, type AuditLogEntry } from '../utils/auditLog'

/**
 * Reads public.audit_log (CHG-0009). Database triggers write it; the app can
 * only read, and row level security limits that to admins.
 */

export const AUDIT_PAGE_SIZE = 50
/** Person filter value for lines with no signed-in person (server job, migrations). */
export const AUDIT_SYSTEM_ACTOR = 'system'

export interface AuditLogFilters {
  /** One of AUDIT_ACTION_GROUPS, or '' for every action. */
  group: string
  /** Who did it: a user id, AUDIT_SYSTEM_ACTOR, or ''. */
  actor: string
  /** Calendar dates (yyyy-MM-dd) or ''. */
  from: string
  to: string
}

export async function fetchAuditLog(filters: AuditLogFilters, page: number): Promise<{ entries: AuditLogEntry[]; total: number }> {
  let query = supabase
    .from('audit_log')
    .select('id, actor_id, actor_label, action, target_type, target_id, target_label, details, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id')
    .range(page * AUDIT_PAGE_SIZE, (page + 1) * AUDIT_PAGE_SIZE - 1)

  if (filters.group) query = query.in('action', auditActionsInGroup(filters.group))
  if (filters.actor === AUDIT_SYSTEM_ACTOR) query = query.is('actor_id', null).eq('actor_label', 'System')
  else if (filters.actor) query = query.eq('actor_id', filters.actor)
  const { start, end } = auditDateRange(filters.from, filters.to)
  if (start) query = query.gte('created_at', start)
  if (end) query = query.lt('created_at', end)

  const { data, error, count } = await query
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      throw new Error('The audit log is not set up in this database yet.')
    }
    throw new Error(error.message)
  }
  return { entries: (data || []) as AuditLogEntry[], total: count ?? 0 }
}
