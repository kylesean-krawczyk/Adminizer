import { supabase } from '../lib/supabase'

/**
 * Reads and writes public.user_department_access.
 * Row level security enforces who may read or change which rows; these calls
 * never bypass it.
 */

// Table missing (migration not applied yet): Postgres 42P01 / PostgREST PGRST205.
const isMissingTableError = (error: { code?: string } | null) =>
  !!error && (error.code === '42P01' || error.code === 'PGRST205')

/**
 * Department ids the signed-in user may see.
 * Returns null when department access is not set up in this database
 * (pre-Phase-1 behavior: no restrictions). Any other error returns an empty
 * set so a failed lookup never reveals departments.
 */
export async function fetchMyDepartmentIds(userId: string): Promise<Set<string> | null> {
  const { data, error } = await supabase
    .from('user_department_access')
    .select('department_id')
    .eq('user_id', userId)

  if (error) {
    if (isMissingTableError(error)) {
      console.warn('[departmentAccess] user_department_access not found; department access is not restricted')
      return null
    }
    console.error('[departmentAccess] Could not load department access:', error)
    return new Set()
  }

  return new Set((data || []).map(row => row.department_id as string))
}

/** All access rows for an organization, grouped by user (admins only, via RLS). */
export async function fetchOrganizationDepartmentAccess(
  organizationId: string
): Promise<Map<string, Set<string>>> {
  const { data, error } = await supabase
    .from('user_department_access')
    .select('user_id, department_id')
    .eq('organization_id', organizationId)

  if (error) {
    if (isMissingTableError(error)) return new Map()
    throw error
  }

  const byUser = new Map<string, Set<string>>()
  for (const row of data || []) {
    const userId = row.user_id as string
    if (!byUser.has(userId)) byUser.set(userId, new Set())
    byUser.get(userId)!.add(row.department_id as string)
  }
  return byUser
}

/**
 * Replaces a user's department access with exactly `departmentIds`.
 * Adds new rows first, then removes the ones no longer selected, so a failure
 * part-way never leaves the user with less access than either the old or the
 * new selection.
 */
export async function setUserDepartmentIds(params: {
  userId: string
  organizationId: string
  departmentIds: string[]
  actorId: string
}): Promise<void> {
  const { userId, organizationId, departmentIds, actorId } = params
  const wanted = new Set(departmentIds)

  const { data: currentRows, error: readError } = await supabase
    .from('user_department_access')
    .select('department_id')
    .eq('user_id', userId)
    .eq('organization_id', organizationId)

  if (readError) throw readError

  const current = new Set((currentRows || []).map(row => row.department_id as string))
  const toAdd = [...wanted].filter(id => !current.has(id))
  const toRemove = [...current].filter(id => !wanted.has(id))

  if (toAdd.length > 0) {
    const { error } = await supabase
      .from('user_department_access')
      .insert(toAdd.map(departmentId => ({
        organization_id: organizationId,
        user_id: userId,
        department_id: departmentId,
        created_by: actorId
      })))
    if (error) throw error
  }

  if (toRemove.length > 0) {
    const { error } = await supabase
      .from('user_department_access')
      .delete()
      .eq('user_id', userId)
      .eq('organization_id', organizationId)
      .in('department_id', toRemove)
    if (error) throw error
  }
}
