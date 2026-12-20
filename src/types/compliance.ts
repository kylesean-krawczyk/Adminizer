/** Phase 3: compliance items (public.compliance_items / compliance_items_with_status) and their documents. */

export type ComplianceItemType = 'document' | 'standard' | 'filing' | 'license' | 'certification'
export type ComplianceRecurrence = 'none' | 'annual' | 'quarterly' | 'monthly'
export type ComplianceStatus = 'current' | 'due_soon' | 'overdue' | 'no_expiration'

export const COMPLIANCE_ITEM_TYPES: Array<{ value: ComplianceItemType; label: string }> = [
  { value: 'document', label: 'Document' },
  { value: 'standard', label: 'Standard' },
  { value: 'filing', label: 'Filing' },
  { value: 'license', label: 'License' },
  { value: 'certification', label: 'Certification' }
]

export const COMPLIANCE_RECURRENCES: Array<{ value: ComplianceRecurrence; label: string }> = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'annual', label: 'Annual' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'monthly', label: 'Monthly' }
]

export const COMPLIANCE_STATUS_LABELS: Record<ComplianceStatus, string> = {
  overdue: 'Overdue',
  due_soon: 'Due soon',
  current: 'Current',
  no_expiration: 'No expiration'
}

/** Phase 5: standing checked by hand on an outside site. Must match compliance_items_external_status_value. */
export type ExternalStatus = 'active' | 'inactive' | 'not_in_good_standing' | 'unknown'

export const EXTERNAL_STATUSES: Array<{ value: ExternalStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'not_in_good_standing', label: 'Not in good standing' },
  { value: 'unknown', label: 'Unknown' }
]

export const externalStatusLabel = (value: ExternalStatus | null): string =>
  EXTERNAL_STATUSES.find(s => s.value === value)?.label || 'Not checked yet'

/** Database fields of compliance_items. */
export interface ComplianceItem {
  id: string
  organization_id: string
  title: string
  item_type: ComplianceItemType
  department_id: string
  linked_tool_id: string | null
  issue_date: string | null
  expiration_date: string | null
  recurrence: ComplianceRecurrence
  next_due_date: string | null
  does_not_expire: boolean
  owner_user_id: string | null
  backup_owner_user_id: string | null
  admin_only: boolean
  notes: string | null
  /** Phase 5: status checked by hand on an outside site (e.g. standing on Arizona eCorp). */
  external_status: ExternalStatus | null
  /** Date external_status was last checked. */
  external_status_checked_on: string | null
  created_at: string
  updated_at: string
}

/** A row of compliance_items_with_status: the item plus values derived from its dates. */
export interface ComplianceItemWithStatus extends ComplianceItem {
  due_date: string | null
  days_until_due: number | null
  status: ComplianceStatus
  needs_owner: boolean
  needs_date: boolean
}

/** Fields edited in the item form. */
export type ComplianceItemInput = Pick<
  ComplianceItem,
  | 'title'
  | 'item_type'
  | 'department_id'
  | 'linked_tool_id'
  | 'issue_date'
  | 'expiration_date'
  | 'recurrence'
  | 'next_due_date'
  | 'does_not_expire'
  | 'owner_user_id'
  | 'backup_owner_user_id'
  | 'admin_only'
  | 'notes'
>

export interface ComplianceDocument {
  id: string
  organization_id: string
  item_id: string
  file_path: string
  file_name: string
  file_size: number | null
  mime_type: string | null
  version_note: string | null
  uploaded_by: string | null
  uploaded_at: string
}

/** Must match the bucket's limits in migration 20261203180000. */
export const COMPLIANCE_MAX_FILE_BYTES = 25 * 1024 * 1024
export const COMPLIANCE_ACCEPTED_FILE_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain'
]
export const COMPLIANCE_ACCEPT_ATTRIBUTE = '.pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv,.txt'
