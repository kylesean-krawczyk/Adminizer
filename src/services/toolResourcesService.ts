import { supabase } from '../lib/supabase'
import type { ToolResource } from '../types/departmentTools'
import { TOOL_RESOURCE_ACCEPTED_FILE_TYPES, TOOL_RESOURCE_MAX_FILE_BYTES } from '../types/departmentTools'

/**
 * Phase 5 how-to resources for a registry tool (public.tool_resources and the
 * private `tool-resources` bucket). Everyone who can see the tool can read
 * them; only admins add or remove them. Row level security and the storage
 * policies enforce this; nothing here bypasses them.
 */

export const TOOL_RESOURCES_BUCKET = 'tool-resources'
/** Signed links expire after this many seconds. */
const SIGNED_URL_SECONDS = 300

// Table missing (migration not applied yet): Postgres 42P01 / PostgREST PGRST205.
const isMissingTableError = (error: { code?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205')

const friendlyError = (error: { code?: string; message: string }): Error => {
  if (error.code === '42501' || /row-level security/i.test(error.message)) {
    return new Error('Only admins can add or remove resources.')
  }
  if (error.message.includes('tool_resources_link_shape')) return new Error('Enter a web address starting with http:// or https://')
  if (error.message.includes('tool_resources_title_length')) return new Error('Give the resource a title (up to 200 characters).')
  return new Error(error.message || 'Could not save.')
}

/** Resources for one tool, oldest first. */
export async function fetchToolResources(toolId: string): Promise<ToolResource[]> {
  const { data, error } = await supabase
    .from('tool_resources')
    .select('*')
    .eq('tool_id', toolId)
    .order('created_at')

  if (error) {
    if (isMissingTableError(error)) return []
    throw error
  }
  return (data || []) as ToolResource[]
}

export async function addToolResourceLink(params: {
  organizationId: string
  toolId: string
  actorId: string
  title: string
  url: string
}): Promise<void> {
  const url = params.url.trim()
  if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('Enter a web address starting with http:// or https://')

  const { error } = await supabase.from('tool_resources').insert({
    organization_id: params.organizationId,
    tool_id: params.toolId,
    resource_type: 'link',
    title: params.title.trim() || url,
    url,
    created_by: params.actorId
  })
  if (error) throw friendlyError(error)
}

export function validateToolResourceFile(file: File): string | null {
  if (file.size > TOOL_RESOURCE_MAX_FILE_BYTES) return 'Files can be at most 25 MB.'
  if (!TOOL_RESOURCE_ACCEPTED_FILE_TYPES.includes(file.type)) return 'Upload a PDF file.'
  return null
}

/** Uploads a PDF to <organization>/<tool>/<random>-<file name> (the storage policies check this path). */
export async function uploadToolResourceFile(params: {
  organizationId: string
  toolId: string
  actorId: string
  title: string
  file: File
}): Promise<void> {
  const { organizationId, toolId, actorId, file } = params
  const problem = validateToolResourceFile(file)
  if (problem) throw new Error(problem)

  const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'document.pdf'
  const filePath = `${organizationId}/${toolId}/${crypto.randomUUID()}-${safeName}`

  const { error: uploadError } = await supabase.storage
    .from(TOOL_RESOURCES_BUCKET)
    .upload(filePath, file, { upsert: false, contentType: file.type })
  if (uploadError) {
    throw new Error(
      /row-level security|unauthorized|403/i.test(uploadError.message)
        ? 'Only admins can upload resources.'
        : `Upload failed: ${uploadError.message}`
    )
  }

  const { error: insertError } = await supabase.from('tool_resources').insert({
    organization_id: organizationId,
    tool_id: toolId,
    resource_type: 'file',
    title: params.title.trim() || file.name.slice(0, 200),
    file_path: filePath,
    file_name: file.name.slice(0, 255),
    file_size: file.size,
    mime_type: file.type,
    created_by: actorId
  })
  if (insertError) {
    // Remove the file again so no unlisted file is left behind.
    await supabase.storage.from(TOOL_RESOURCES_BUCKET).remove([filePath])
    throw friendlyError(insertError)
  }
}

/** Removes the record and, for an uploaded file, the file itself. */
export async function removeToolResource(resource: ToolResource): Promise<void> {
  const { data, error } = await supabase.from('tool_resources').delete().eq('id', resource.id).select('id')
  if (error) throw friendlyError(error)
  if (!data || data.length === 0) throw new Error('Only admins can remove resources.')

  if (resource.file_path) {
    const { data: removed, error: storageError } = await supabase.storage.from(TOOL_RESOURCES_BUCKET).remove([resource.file_path])
    // Storage reports a file it did not delete as an empty list, not as an error.
    if (storageError || !removed || removed.length === 0) {
      console.error('[toolResourcesService] Record removed but file was not:', storageError?.message ?? 'not found or not allowed')
    }
  }
}

/** A short-lived link to an uploaded file. Supabase only issues it if the user may read the file. */
export async function getToolResourceFileUrl(resource: ToolResource): Promise<string> {
  if (!resource.file_path) throw new Error('This resource has no file.')
  const { data, error } = await supabase.storage
    .from(TOOL_RESOURCES_BUCKET)
    .createSignedUrl(resource.file_path, SIGNED_URL_SECONDS)
  if (error || !data?.signedUrl) throw new Error('You do not have access to this file, or it no longer exists.')
  return data.signedUrl
}
