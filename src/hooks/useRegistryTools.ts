import { useCallback, useEffect, useState } from 'react'
import type { RegistryTool } from '../types/departmentTools'
import { fetchAllTools, fetchDepartmentTools } from '../services/toolRegistryDataService'

/**
 * Loads registry tools for one department, or every visible tool when
 * departmentId is undefined. What comes back is already limited by RLS.
 */
export function useRegistryTools(departmentId?: string | null) {
  const [tools, setTools] = useState<RegistryTool[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (departmentId === null) {
      setTools([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      setTools(departmentId ? await fetchDepartmentTools(departmentId) : await fetchAllTools())
    } catch (err) {
      console.error('[useRegistryTools] Failed to load tools:', err)
      setError(err instanceof Error ? err.message : 'Failed to load tools')
      setTools([])
    } finally {
      setLoading(false)
    }
  }, [departmentId])

  useEffect(() => {
    load()
  }, [load])

  return { tools, loading, error, refetch: load }
}
