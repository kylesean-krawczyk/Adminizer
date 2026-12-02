import { supabase } from '../lib/supabase'
import type { RegistryTool, RegistryToolInput } from '../types/departmentTools'

/**
 * Reads and writes public.tool_registry (Phase 2).
 * Row level security decides what each user can see (department access) and
 * that only admins can change tools; these calls never bypass it.
 *
 * Named "data" service to keep it apart from toolRegistryService.ts, which
 * serves the AI assistant's ai_tool_registry.
 */

const SELECT_WITH_OWNER = '*, owner:user_profiles!tool_registry_owner_user_id_fkey(full_name, email)'

// Table missing (migration not applied yet): Postgres 42P01 / PostgREST PGRST205.
const isMissingTableError = (error: { code?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205')

/** Trims text fields and turns empty strings into null. */
const clean = (input: RegistryToolInput): RegistryToolInput => {
  const text = (value: string | null) => {
    const trimmed = (value ?? '').trim()
    return trimmed === '' ? null : trimmed
  }
  return {
    ...input,
    name: input.name.trim(),
    purpose: text(input.purpose),
    url: text(input.url),
    owner_user_id: input.owner_user_id || null,
    vendor_contact_name: text(input.vendor_contact_name),
    vendor_contact_phone: text(input.vendor_contact_phone),
    vendor_contact_email: text(input.vendor_contact_email),
    credential_location: text(input.credential_location),
    notes: text(input.notes)
  }
}

/** Tools for one department, in name order. Inactive tools come back for admins only (RLS). */
export async function fetchDepartmentTools(departmentId: string): Promise<RegistryTool[]> {
  const { data, error } = await supabase
    .from('tool_registry')
    .select(SELECT_WITH_OWNER)
    .eq('department_id', departmentId)
    .order('name')

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as RegistryTool[]
}

/** Every tool the signed-in user can see (all departments for admins). */
export async function fetchAllTools(): Promise<RegistryTool[]> {
  const { data, error } = await supabase
    .from('tool_registry')
    .select(SELECT_WITH_OWNER)
    .order('department_id')
    .order('name')

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as RegistryTool[]
}

export async function createTool(params: {
  organizationId: string
  actorId: string
  input: RegistryToolInput
}): Promise<RegistryTool> {
  const { data, error } = await supabase
    .from('tool_registry')
    .insert({
      ...clean(params.input),
      organization_id: params.organizationId,
      created_by: params.actorId,
      updated_by: params.actorId
    })
    .select(SELECT_WITH_OWNER)
    .single()

  if (error) throw friendlyError(error)
  return data as RegistryTool
}

export async function updateTool(params: {
  id: string
  actorId: string
  input: RegistryToolInput
}): Promise<RegistryTool> {
  const { data, error } = await supabase
    .from('tool_registry')
    .update({ ...clean(params.input), updated_by: params.actorId })
    .eq('id', params.id)
    .select(SELECT_WITH_OWNER)
    .single()

  if (error) throw friendlyError(error)
  return data as RegistryTool
}

export async function setToolActive(params: { id: string; actorId: string; isActive: boolean }): Promise<void> {
  const { error } = await supabase
    .from('tool_registry')
    .update({ is_active: params.isActive, updated_by: params.actorId })
    .eq('id', params.id)

  if (error) throw friendlyError(error)
}

/** Turns database constraint errors into messages an admin can act on. */
function friendlyError(error: { code?: string; message: string }): Error {
  const message = error.message || ''
  if (error.code === '23505') return new Error('A tool with this name already exists in that department.')
  if (message.includes('tool_registry_launch_link_needs_url')) return new Error('A launch link needs a URL.')
  if (message.includes('tool_registry_url_format')) return new Error('The URL must start with http:// or https://.')
  if (message.includes('tool_registry_vendor_email_format')) return new Error('The vendor email address is not valid.')
  if (message.includes('tool_registry_credential_location_length')) {
    return new Error('Credential location must be a short note of where the login is kept (200 characters max).')
  }
  if (error.code === '42501') return new Error('Only admins can change tools.')
  return new Error(message || 'Could not save the tool.')
}
