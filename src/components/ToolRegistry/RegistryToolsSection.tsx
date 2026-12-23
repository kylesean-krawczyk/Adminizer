import { useEffect, useMemo, useState } from 'react'
import { Plus, Wrench } from 'lucide-react'
import { useUserManagement } from '../../hooks'
import { useRegistryTools } from '../../hooks/useRegistryTools'
import { useDepartmentOptions } from '../../hooks/useDepartmentOptions'
import { createTool, updateTool } from '../../services/toolRegistryDataService'
import { fetchOrganizationMemberNames } from '../../services/complianceService'
import type { RegistryTool, RegistryToolInput } from '../../types/departmentTools'
import RegistryToolCard from './RegistryToolCard'
import RegistryToolFormModal from './RegistryToolFormModal'

interface RegistryToolsSectionProps {
  /** Access-controlled department id (e.g. 'legal'); null when the page has none. */
  departmentId: string | null
  color?: string
}

/**
 * Registry tools for one department, shown on Operations Center and Core
 * department pages next to the existing built-in cards. Admins can add and
 * edit; everyone else only sees what row level security returns.
 */
const RegistryToolsSection = ({ departmentId, color = 'gray' }: RegistryToolsSectionProps) => {
  const { isAdmin, users, userProfile, organization } = useUserManagement()
  const { tools, loading, error, refetch } = useRegistryTools(departmentId)
  const departmentOptions = useDepartmentOptions()
  const [editing, setEditing] = useState<RegistryTool | null>(null)
  const [creating, setCreating] = useState(false)
  const [memberNames, setMemberNames] = useState<Map<string, string>>(new Map())
  const hasStatusCard = tools.some(t => t.integration_type === 'status_card')

  // Owner names for status cards (non-admins do not get the full users list).
  useEffect(() => {
    if (hasStatusCard) fetchOrganizationMemberNames().then(setMemberNames)
  }, [hasStatusCard])

  const viewer = useMemo(() => ({
    isAdmin,
    userId: userProfile?.id ?? null,
    organizationId: organization?.id ?? null,
    organizationName: organization?.name ?? null,
    memberNames
  }), [isAdmin, userProfile?.id, organization?.id, organization?.name, memberNames])

  const ownerOptions = useMemo(
    () => users.filter(u => u.is_active).map(u => ({ id: u.id, label: u.full_name || u.email })),
    [users]
  )

  if (!departmentId) return null
  // Non-admins with nothing to see get no empty section.
  if (!isAdmin && !loading && !error && tools.length === 0) return null

  const handleSave = async (input: RegistryToolInput) => {
    if (!userProfile || !organization) throw new Error('Your profile is still loading. Try again.')
    if (editing) {
      await updateTool({ id: editing.id, actorId: userProfile.id, input })
    } else {
      await createTool({ organizationId: organization.id, actorId: userProfile.id, input })
    }
    await refetch()
  }

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 flex items-center">
            <Wrench className="h-5 w-5 mr-2 text-gray-500" />
            Department Tools
          </h2>
          <p className="text-sm text-gray-600 mt-1">Tools registered for this area, with owners and vendor contacts</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setCreating(true)}
            className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>Add Tool</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="animate-pulse grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2].map(i => <div key={i} className="h-40 bg-gray-100 rounded-lg" />)}
        </div>
      ) : error ? (
        <p className="text-sm text-red-600">Could not load tools: {error}</p>
      ) : tools.length === 0 ? (
        <p className="text-sm text-gray-500">No tools registered for this area yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {tools.map(tool => (
            <RegistryToolCard
              key={tool.id}
              tool={tool}
              color={color}
              onEdit={isAdmin ? setEditing : undefined}
              viewer={viewer}
            />
          ))}
        </div>
      )}

      {(creating || editing) && (
        <RegistryToolFormModal
          tool={editing}
          defaultDepartmentId={departmentId}
          departmentOptions={departmentOptions}
          ownerOptions={ownerOptions}
          onClose={() => {
            setCreating(false)
            setEditing(null)
          }}
          onSave={handleSave}
        />
      )}
    </div>
  )
}

export default RegistryToolsSection
