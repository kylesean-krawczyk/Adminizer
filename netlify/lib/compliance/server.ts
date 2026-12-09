/**
 * Server-side setup shared by the Phase 4 Netlify functions.
 *
 * The service role key is a master key that skips Row Level Security. It is
 * read here, on the server only, from Netlify's environment settings. It must
 * never get a VITE_ prefix (that would put it into the browser app).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export function getServiceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY (and VITE_SUPABASE_URL) must be set in Netlify')
  }
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Practice mode is ON unless the setting is exactly "false". */
export const isDryRun = () => (process.env.COMPLIANCE_NOTIFICATIONS_DRY_RUN || '').trim().toLowerCase() !== 'false'

/** Base address of this Adminizer site, for links in emails. */
export function getAppUrl(): string {
  const raw = (process.env.APP_URL || process.env.URL || 'https://admin.redemptionflagstaff.com').trim()
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  return withProtocol.replace(/\/+$/, '')
}

export const itemPath = (itemId: string) => `/compliance/${itemId}`

/**
 * Standard department names (church vertical). Organizations' own names
 * from department_section_assignments.custom_name take priority.
 * Keep in step with src/config/verticals/church.config.ts.
 */
const DEFAULT_DEPARTMENT_NAMES: Record<string, string> = {
  // Operations Center
  hr: 'HR',
  accounting: 'Accounting',
  legal: 'Legal & Compliance',
  branding: 'Branding',
  'social-media': 'Social Media',
  communications: 'Communications',
  'volunteer-management': 'People Management',
  streaming: 'Media & Content',
  it: 'IT & Technology',
  // Core departments
  'human-resources': 'Human Resources',
  'finance-accounting': 'Finance & Accounting',
  sales: 'Donor Relations',
  operations: 'Operations',
  'member-care': 'Member Care',
  'communications-marketing': 'Communications & Marketing',
  'it-technology': 'IT & Technology',
  'legal-compliance': 'Legal & Compliance',
  procurement: 'Procurement',
  'project-management': 'Project Management',
  'research-development': 'Research & Development',
  'quality-assurance': 'Quality Assurance'
}

export async function loadDepartmentNames(
  supabase: SupabaseClient,
  organizationIds: string[]
): Promise<(organizationId: string, departmentId: string) => string> {
  const custom = new Map<string, string>()
  if (organizationIds.length > 0) {
    const { data } = await supabase
      .from('department_section_assignments')
      .select('organization_id, department_id, custom_name')
      .in('organization_id', organizationIds)
      .not('custom_name', 'is', null)
    for (const row of data || []) {
      if (row.custom_name) custom.set(`${row.organization_id}|${row.department_id}`, row.custom_name as string)
    }
  }
  return (organizationId, departmentId) =>
    custom.get(`${organizationId}|${departmentId}`) ||
    DEFAULT_DEPARTMENT_NAMES[departmentId] ||
    departmentId.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
