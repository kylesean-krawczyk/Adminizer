import { useCallback, useEffect, useState } from 'react'
import type { ComplianceItemWithStatus } from '../types/compliance'
import { fetchComplianceItems } from '../services/complianceService'

/** Compliance items for one department (already limited by RLS), soonest due first. */
export function useComplianceItems(departmentId: string | null) {
  const [items, setItems] = useState<ComplianceItemWithStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!departmentId) {
      setItems([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      setItems(await fetchComplianceItems(departmentId))
    } catch (err) {
      console.error('[useComplianceItems] Failed to load items:', err)
      setError(err instanceof Error ? err.message : 'Failed to load compliance items')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [departmentId])

  useEffect(() => {
    load()
  }, [load])

  return { items, loading, error, refetch: load }
}
