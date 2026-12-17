/**
 * Phase 2 tool registry (public.tool_registry): the tools each department uses.
 * Not the AI assistant's registry, whose types live in ./toolRegistry.ts.
 */

export type ToolIntegrationType = 'api' | 'launch_link' | 'status_card'

export const TOOL_INTEGRATION_TYPES: Array<{ value: ToolIntegrationType; label: string; description: string }> = [
  { value: 'launch_link', label: 'Launch link', description: 'Opens the tool’s website in a new tab' },
  { value: 'api', label: 'API', description: 'Connected through an API integration' },
  { value: 'status_card', label: 'Status card', description: 'Shows a status worked out from the compliance items linked to this tool' }
]

export const integrationTypeLabel = (type: ToolIntegrationType): string =>
  TOOL_INTEGRATION_TYPES.find(t => t.value === type)?.label || type

export interface RegistryToolOwner {
  full_name: string | null
  email: string
}

export interface RegistryTool {
  id: string
  organization_id: string
  name: string
  purpose: string | null
  department_id: string
  url: string | null
  integration_type: ToolIntegrationType
  owner_user_id: string | null
  vendor_contact_name: string | null
  vendor_contact_phone: string | null
  vendor_contact_email: string | null
  /** Where the login is kept (e.g. "Bitwarden > Finance folder"). Never a credential. */
  credential_location: string | null
  notes: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  owner?: RegistryToolOwner | null
}

/** Fields an admin edits in the form. */
export type RegistryToolInput = Pick<
  RegistryTool,
  | 'name'
  | 'purpose'
  | 'department_id'
  | 'url'
  | 'integration_type'
  | 'owner_user_id'
  | 'vendor_contact_name'
  | 'vendor_contact_phone'
  | 'vendor_contact_email'
  | 'credential_location'
  | 'notes'
  | 'is_active'
>

/** Phase 5: a how-to resource for a tool (public.tool_resources). */
export interface ToolResource {
  id: string
  organization_id: string
  tool_id: string
  resource_type: 'file' | 'link'
  title: string
  url: string | null
  file_path: string | null
  file_name: string | null
  file_size: number | null
  mime_type: string | null
  created_by: string | null
  created_at: string
}

/** Must match the tool-resources bucket's limits in migration 20261217120000. */
export const TOOL_RESOURCE_MAX_FILE_BYTES = 25 * 1024 * 1024
export const TOOL_RESOURCE_ACCEPTED_FILE_TYPES = ['application/pdf']
