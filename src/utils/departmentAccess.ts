import { VerticalConfig, NavigationItem } from '../config/types'

/**
 * Per-user department visibility helpers.
 *
 * A "department" for access purposes is any Core department or Operations
 * Center item from the vertical config that is not already limited by role
 * (e.g. the admin-only Staff Onboarding / workflows item).
 *
 * The database keeps its own copy of the church list in
 * public.default_department_ids() (migration 20261125190000). Keep the two in
 * sync when departments are added to the config.
 */

export const ADMIN_ROLES = ['master_admin', 'admin', 'super_admin'] as const

export interface AccessProfile {
  role?: string | null
  is_super_admin?: boolean | null
}

/** Admins (and super admins) see every department without access rows. */
export const hasImplicitDepartmentAccess = (profile: AccessProfile | null | undefined): boolean =>
  !!profile && (profile.is_super_admin === true || ADMIN_ROLES.includes(profile.role as typeof ADMIN_ROLES[number]))

/** Config items that department access applies to. */
export const getAccessControlledNavItems = (vertical: VerticalConfig): NavigationItem[] => {
  const items = [
    ...(vertical.navigation.departmentNav || []),
    ...(vertical.navigation.additionalDepartments || []),
    ...(vertical.navigation.operationsNav || [])
  ]
  const seen = new Set<string>()
  return items.filter(item => {
    if (item.requiredRole || seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

export const getAccessControlledDepartmentIds = (vertical: VerticalConfig): Set<string> =>
  new Set(getAccessControlledNavItems(vertical).map(item => item.id))

/**
 * Finds which access-controlled department a URL belongs to, e.g.
 * /department/customer-support -> member-care, /operations/legal -> legal.
 */
export const findDepartmentIdForPath = (vertical: VerticalConfig, pathname: string): string | null => {
  const path = pathname.replace(/\/+$/, '')
  const match = getAccessControlledNavItems(vertical).find(item =>
    item.route && (path === item.route || path.startsWith(`${item.route}/`))
  )
  if (match) return match.id

  const operationsMatch = path.match(/^\/operations\/([^/]+)/)
  if (operationsMatch) return operationsMatch[1]

  const departmentMatch = path.match(/^\/department\/([^/]+)/)
  if (departmentMatch) return departmentMatch[1]

  return null
}
