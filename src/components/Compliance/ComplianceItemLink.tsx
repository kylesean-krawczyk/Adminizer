import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useVertical } from '../../contexts/VerticalContext'
import { getAccessControlledNavItems } from '../../utils/departmentAccess'

/**
 * /compliance/:itemId, the direct link used in reminder emails and the bell
 * (Phase 4). Finds the item's department page and opens the item there.
 * Row level security decides whether the user may see the item at all.
 */
const ComplianceItemLink = () => {
  const { itemId } = useParams<{ itemId: string }>()
  const navigate = useNavigate()
  const { vertical } = useVertical()
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!itemId) return
    let cancelled = false
    supabase
      .from('compliance_items')
      .select('id, department_id')
      .eq('id', itemId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        if (!data) {
          setProblem('This item does not exist, or you do not have access to it.')
          return
        }
        const route = getAccessControlledNavItems(vertical).find(nav => nav.id === data.department_id)?.route
          ?? `/operations/${data.department_id}`
        navigate(`${route}?item=${encodeURIComponent(data.id)}`, { replace: true })
      })
    return () => {
      cancelled = true
    }
  }, [itemId, vertical, navigate])

  return (
    <div className="bg-white rounded-lg shadow p-8 text-center">
      {problem ? (
        <>
          <p className="text-gray-800">{problem}</p>
          <Link to="/" className="inline-block mt-4 text-blue-600 hover:text-blue-800">Return to Dashboard</Link>
        </>
      ) : (
        <p className="text-gray-500">Opening item…</p>
      )}
    </div>
  )
}

export default ComplianceItemLink
