/** Readable text for audit_log rows (CHG-0009). Pure, so it can be tested. */

export interface AuditLogEntry {
  id: string
  actor_id: string | null
  actor_label: string | null
  action: string
  target_type: string
  target_id: string | null
  target_label: string | null
  details: Record<string, unknown>
  created_at: string
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'compliance_document.uploaded': 'Compliance document uploaded',
  'compliance_document.replaced': 'New version of compliance document',
  'compliance_document.deleted': 'Compliance document deleted',
  'document.uploaded': 'Document uploaded',
  'document.replaced': 'Document replaced',
  'document.deleted': 'Document deleted',
  'tool_resource.added': 'How-to resource added',
  'tool_resource.removed': 'How-to resource removed',
  'compliance_item.created': 'Compliance item created',
  'compliance_item.deleted': 'Compliance item deleted',
  'compliance_item.owners_changed': 'Compliance item owners changed',
  'compliance_item.admin_only_changed': 'Admin-only setting changed',
  'compliance_item.dates_changed': 'Compliance item dates changed',
  'tool.added': 'Tool added',
  'tool.removed': 'Tool removed',
  'tool.owner_changed': 'Tool owner changed',
  'department_access.granted': 'Department access given',
  'department_access.removed': 'Department access removed',
  'user.role_changed': 'Role changed',
  'user.deactivated': 'Person deactivated',
  'user.reactivated': 'Person reactivated',
  'user.removed': 'Person removed'
}

export const auditActionLabel = (action: string): string => AUDIT_ACTION_LABELS[action] ?? action

/** Groups for the page's action filter. */
export const AUDIT_ACTION_GROUPS: Array<{ value: string; label: string; prefixes: string[] }> = [
  { value: 'documents', label: 'Documents and resources', prefixes: ['document.', 'compliance_document.', 'tool_resource.'] },
  { value: 'items', label: 'Compliance items', prefixes: ['compliance_item.'] },
  { value: 'tools', label: 'Tools', prefixes: ['tool.'] },
  { value: 'people', label: 'People and access', prefixes: ['department_access.', 'user.'] }
]

export const auditActionsInGroup = (group: string): string[] => {
  const prefixes = AUDIT_ACTION_GROUPS.find(g => g.value === group)?.prefixes ?? []
  return Object.keys(AUDIT_ACTION_LABELS).filter(action => prefixes.some(p => action.startsWith(p)))
}

const ROLE_NAMES: Record<string, string> = { master_admin: 'Master admin', admin: 'Admin', user: 'User', super_admin: 'Super admin' }

const show = (value: unknown, none = 'none'): string =>
  value === null || value === undefined || value === '' ? none : value === true ? 'yes' : value === false ? 'no' : String(value)

/** What changed, as short lines such as "Owner: Pat → Sam". */
export function auditDetailLines(entry: Pick<AuditLogEntry, 'action' | 'details'>, departmentName: (id: string) => string): string[] {
  const d = entry.details ?? {}
  const lines: string[] = []
  const change = (label: string, before: string, after: string, map: (value: unknown) => string = show) => {
    if (d[before] !== d[after]) lines.push(`${label}: ${map(d[before])} → ${map(d[after])}`)
  }

  change('Owner', 'old_owner', 'new_owner')
  change('Backup owner', 'old_backup_owner', 'new_backup_owner')
  change('Expiration date', 'old_expiration_date', 'new_expiration_date')
  change('Next due date', 'old_next_due_date', 'new_next_due_date')
  change('Does not expire', 'old_does_not_expire', 'new_does_not_expire')
  change('Role', 'old_role', 'new_role', value => ROLE_NAMES[String(value)] ?? show(value))
  if (entry.action === 'compliance_item.admin_only_changed') lines.push(`Admin-only: ${show(d.admin_only)}`)
  if (entry.action === 'compliance_item.created') {
    lines.push(`Owner: ${show(d.owner)}`, `Backup owner: ${show(d.backup_owner)}`)
  }
  if (typeof d.version_note === 'string' && d.version_note) lines.push(`Note: ${d.version_note}`)
  if (typeof d.department_id === 'string') lines.push(`Department: ${departmentName(d.department_id)}`)
  return lines
}

/**
 * Start (inclusive) and end (exclusive) of a range of calendar days in the
 * viewer's own time zone. Either date may be ''.
 */
export function auditDateRange(from: string, to: string): { start: string | null; end: string | null } {
  const midnight = (date: string, addDays: number): string | null => {
    const [year, month, day] = date.split('-').map(Number)
    if (!year || !month || !day) return null
    return new Date(year, month - 1, day + addDays).toISOString()
  }
  return { start: midnight(from, 0), end: midnight(to, 1) }
}
