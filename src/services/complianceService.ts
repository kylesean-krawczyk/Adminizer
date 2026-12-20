import { supabase } from '../lib/supabase'
import type {
  ComplianceDocument,
  ExternalStatus,
  ComplianceItemInput,
  ComplianceItemWithStatus
} from '../types/compliance'
import { COMPLIANCE_ACCEPTED_FILE_TYPES, COMPLIANCE_MAX_FILE_BYTES } from '../types/compliance'

/**
 * Phase 3 compliance items and documents.
 * Row level security and storage policies decide what each user can see and
 * change (department access, admin-only items, owners); nothing here bypasses
 * them. Status always comes from the compliance_items_with_status view.
 */

export const COMPLIANCE_BUCKET = 'compliance-documents'
/** Signed download links expire after this many seconds. */
export const SIGNED_URL_SECONDS = 300

// Table missing (migration not applied yet): Postgres 42P01 / PostgREST PGRST205.
const isMissingTableError = (error: { code?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205')

/**
 * Fired on window after an item is created or changed in the app, so other
 * parts of the page (Phase 5 status cards) can reload without a refresh.
 */
export const COMPLIANCE_ITEMS_CHANGED_EVENT = 'compliance-items-changed'
const announceItemsChanged = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(COMPLIANCE_ITEMS_CHANGED_EVENT))
}

const emptyToNull = (value: string | null | undefined) => {
  const trimmed = (value ?? '').trim()
  return trimmed === '' ? null : trimmed
}

const clean = (input: ComplianceItemInput): ComplianceItemInput => ({
  ...input,
  title: input.title.trim(),
  linked_tool_id: input.linked_tool_id || null,
  issue_date: emptyToNull(input.issue_date),
  expiration_date: input.does_not_expire ? null : emptyToNull(input.expiration_date),
  next_due_date: emptyToNull(input.next_due_date),
  owner_user_id: input.owner_user_id || null,
  backup_owner_user_id: input.backup_owner_user_id || null,
  notes: emptyToNull(input.notes)
})

/** Items for one department, soonest due first (items without a date last). */
export async function fetchComplianceItems(departmentId: string): Promise<ComplianceItemWithStatus[]> {
  const { data, error } = await supabase
    .from('compliance_items_with_status')
    .select('*')
    .eq('department_id', departmentId)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('title')

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as ComplianceItemWithStatus[]
}

export async function createComplianceItem(params: {
  organizationId: string
  actorId: string
  input: ComplianceItemInput
}): Promise<void> {
  const { error } = await supabase.from('compliance_items').insert({
    ...clean(params.input),
    organization_id: params.organizationId,
    created_by: params.actorId,
    updated_by: params.actorId
  })
  if (error) throw friendlyError(error)
  announceItemsChanged()
}

export async function updateComplianceItem(params: {
  id: string
  actorId: string
  input: ComplianceItemInput
}): Promise<void> {
  const { data, error } = await supabase
    .from('compliance_items')
    .update({ ...clean(params.input), updated_by: params.actorId })
    .eq('id', params.id)
    .select('id')

  if (error) throw friendlyError(error)
  if (!data || data.length === 0) throw new Error('You can only edit items you own (or any item as an admin).')
  announceItemsChanged()
}

/** Items linked to one registry tool (Phase 5 status cards), soonest due first. RLS applies. */
export async function fetchItemsLinkedToTool(toolId: string): Promise<ComplianceItemWithStatus[]> {
  const { data, error } = await supabase
    .from('compliance_items_with_status')
    .select('*')
    .eq('linked_tool_id', toolId)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('title')

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as ComplianceItemWithStatus[]
}

/**
 * Records a status checked by hand on an outside site (e.g. standing on
 * Arizona eCorp) and the date it was checked. Admins and the item's owners
 * may do this, as for any other item detail (RLS).
 */
export async function updateExternalStatus(params: {
  itemId: string
  actorId: string
  status: ExternalStatus
  checkedOn: string
}): Promise<void> {
  const { data, error } = await supabase
    .from('compliance_items')
    .update({
      external_status: params.status,
      external_status_checked_on: params.checkedOn,
      updated_by: params.actorId
    })
    .eq('id', params.itemId)
    .select('id')

  if (error) throw friendlyError(error)
  if (!data || data.length === 0) throw new Error('Only admins and this item’s owner or backup owner can record the status.')
  announceItemsChanged()
}

/** Every uploaded version of an item's document, newest first. */
export async function fetchComplianceDocuments(itemId: string): Promise<ComplianceDocument[]> {
  const { data, error } = await supabase
    .from('compliance_documents')
    .select('*')
    .eq('item_id', itemId)
    .order('uploaded_at', { ascending: false })

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as ComplianceDocument[]
}

export function validateComplianceFile(file: File): string | null {
  if (file.size > COMPLIANCE_MAX_FILE_BYTES) return 'Files can be at most 25 MB.'
  if (file.type && !COMPLIANCE_ACCEPTED_FILE_TYPES.includes(file.type)) {
    return 'Upload a PDF, image (PNG/JPG), Word, Excel, CSV or text file.'
  }
  return null
}

/**
 * Uploads a new version. The previous versions stay; nothing is overwritten.
 * Path: <organization>/<item>/<random>-<file name>, which the storage policies check.
 */
export async function uploadComplianceDocument(params: {
  organizationId: string
  itemId: string
  actorId: string
  file: File
  versionNote?: string
}): Promise<void> {
  const { organizationId, itemId, actorId, file } = params
  const problem = validateComplianceFile(file)
  if (problem) throw new Error(problem)

  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'document'
  const filePath = `${organizationId}/${itemId}/${crypto.randomUUID()}-${safeName}`

  const { error: uploadError } = await supabase.storage
    .from(COMPLIANCE_BUCKET)
    .upload(filePath, file, { upsert: false, contentType: file.type || undefined })
  if (uploadError) {
    throw new Error(
      /row-level security|unauthorized|403/i.test(uploadError.message)
        ? 'Only admins and this item’s owners can upload documents.'
        : `Upload failed: ${uploadError.message}`
    )
  }

  const { error: insertError } = await supabase.from('compliance_documents').insert({
    organization_id: organizationId,
    item_id: itemId,
    file_path: filePath,
    file_name: file.name.slice(0, 255),
    file_size: file.size,
    mime_type: file.type || null,
    version_note: emptyToNull(params.versionNote),
    uploaded_by: actorId
  })
  if (insertError) {
    // Best effort: remove the orphaned file (only admins may delete; otherwise it stays private and unlisted).
    await supabase.storage.from(COMPLIANCE_BUCKET).remove([filePath])
    throw friendlyError(insertError)
  }
}

/** A short-lived link to view or download one version. Supabase only issues it if the user may read the file. */
export async function getComplianceDocumentUrl(document: ComplianceDocument, download: boolean): Promise<string> {
  const { data, error } = await supabase.storage
    .from(COMPLIANCE_BUCKET)
    .createSignedUrl(document.file_path, SIGNED_URL_SECONDS, download ? { download: document.file_name } : undefined)
  if (error || !data?.signedUrl) throw new Error('You do not have access to this file, or it no longer exists.')
  return data.signedUrl
}

/** Names for owner ids; RLS returns members of the user's own organization. */
export async function fetchOrganizationMemberNames(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from('user_profiles').select('id, full_name, email')
  if (error) return new Map()
  return new Map((data || []).map(p => [p.id as string, (p.full_name as string) || (p.email as string)]))
}

function friendlyError(error: { code?: string; message: string }): Error {
  const message = error.message || ''
  if (error.code === '23505') return new Error('An item with this title already exists in this department.')
  if (message.includes('compliance_items_owner_differs')) return new Error('Owner and backup owner must be different people.')
  if (message.includes('compliance_items_issue_before_expiration')) return new Error('The issue date must be on or before the expiration date.')
  if (message.includes('compliance_items_no_expiry_without_date')) return new Error('Clear the expiration date for an item that does not expire.')
  if (error.code === '42501' && !message.includes('row-level security')) return new Error(message)
  if (error.code === '42501') return new Error('You do not have permission to make this change.')
  return new Error(message || 'Could not save.')
}
