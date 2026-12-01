import { useMemo } from 'react'
import { useVertical } from '../contexts/VerticalContext'
import { getAccessControlledNavItems } from '../utils/departmentAccess'

export interface DepartmentOption {
  id: string
  name: string
  group: 'departments' | 'operations'
}

/**
 * Departments an admin can grant, with the organization's own names
 * (e.g. Redemption's "Elder Board"), grouped the way the sidebar shows them.
 * Hidden departments are left out because nobody sees them anyway.
 */
export function useDepartmentOptions(): DepartmentOption[] {
  const { vertical, departmentStructure } = useVertical()

  return useMemo(() => {
    const controlledIds = new Set(getAccessControlledNavItems(vertical).map(item => item.id))

    if (departmentStructure) {
      const fromSection = (
        items: typeof departmentStructure.departments,
        group: DepartmentOption['group']
      ): DepartmentOption[] =>
        items
          .filter(item => !item.requiredRole && controlledIds.has(item.id))
          .map(item => ({ id: item.id, name: item.customName || item.name, group }))

      return [
        ...fromSection(departmentStructure.departments, 'departments'),
        ...fromSection(departmentStructure.operations, 'operations')
      ]
    }

    const operationsIds = new Set((vertical.navigation.operationsNav || []).map(item => item.id))
    return getAccessControlledNavItems(vertical).map(item => ({
      id: item.id,
      name: item.name,
      group: operationsIds.has(item.id) ? 'operations' : 'departments'
    }))
  }, [vertical, departmentStructure])
}
