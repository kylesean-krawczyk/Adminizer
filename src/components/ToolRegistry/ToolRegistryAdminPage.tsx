import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, Shield, ExternalLink, Wrench } from 'lucide-react'
import { useUserManagement } from '../../hooks'
import { useRegistryTools } from '../../hooks/useRegistryTools'
import { useDepartmentOptions } from '../../hooks/useDepartmentOptions'
import { createTool, setToolActive, updateTool } from '../../services/toolRegistryDataService'
import type { RegistryTool, RegistryToolInput, ToolIntegrationType } from '../../types/departmentTools'
import { TOOL_INTEGRATION_TYPES, integrationTypeLabel } from '../../types/departmentTools'
import RegistryToolFormModal from './RegistryToolFormModal'

/** Admin view of every registry tool across departments, with filters. */
const ToolRegistryAdminPage = () => {
  const navigate = useNavigate()
  const { isAdmin, users, userProfile, organization, loading: profileLoading } = useUserManagement()
  const { tools, loading, error, refetch } = useRegistryTools(undefined)
  const departmentOptions = useDepartmentOptions()
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | ToolIntegrationType>('')
  const [showInactive, setShowInactive] = useState(true)
  const [editing, setEditing] = useState<RegistryTool | null>(null)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const departmentName = useMemo(() => {
    const names = new Map(departmentOptions.map(o => [o.id, o.group === 'operations' ? `${o.name} (Operations Center)` : o.name]))
    return (id: string) => names.get(id) || id
  }, [departmentOptions])

  const ownerOptions = useMemo(
    () => users.filter(u => u.is_active).map(u => ({ id: u.id, label: u.full_name || u.email })),
    [users]
  )

  // Departments that actually have tools, plus every department option, for the filter
  const filterDepartments = useMemo(() => {
    const ids = new Set([...departmentOptions.map(o => o.id), ...tools.map(t => t.department_id)])
    return [...ids].sort((a, b) => departmentName(a).localeCompare(departmentName(b)))
  }, [departmentOptions, tools, departmentName])

  const visibleTools = tools.filter(tool =>
    (!departmentFilter || tool.department_id === departmentFilter) &&
    (!typeFilter || tool.integration_type === typeFilter) &&
    (showInactive || tool.is_active)
  )

  if (profileLoading) return null

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-lg shadow p-6">
        <div className="text-center py-8">
          <Shield className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Access Restricted</h3>
          <p className="text-gray-600">Only administrators can manage the tool registry.</p>
        </div>
      </div>
    )
  }

  const handleSave = async (input: RegistryToolInput) => {
    if (!userProfile || !organization) throw new Error('Your profile is still loading. Try again.')
    if (editing) {
      await updateTool({ id: editing.id, actorId: userProfile.id, input })
    } else {
      await createTool({ organizationId: organization.id, actorId: userProfile.id, input })
    }
    await refetch()
  }

  const toggleActive = async (tool: RegistryTool) => {
    if (!userProfile) return
    if (tool.is_active && !window.confirm(`Deactivate ${tool.name}? It will be hidden from non-admins.`)) return
    setBusyId(tool.id)
    try {
      await setToolActive({ id: tool.id, actorId: userProfile.id, isActive: !tool.is_active })
      await refetch()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update the tool.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-4">
          <button
            onClick={() => navigate('/')}
            className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-3xl font-bold text-gray-900 flex items-center">
              <Wrench className="h-7 w-7 mr-3 text-gray-500" />
              Tool Registry
            </h1>
            <p className="text-gray-600 mt-1">Every department's tools, owners and where their logins are kept</p>
          </div>
        </div>
        <button
          onClick={() => setCreating(true)}
          className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus className="h-4 w-4" />
          <span>Add Tool</span>
        </button>
      </div>

      <div className="bg-white rounded-lg shadow p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Department</label>
          <select value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="">All departments</option>
            {filterDepartments.map(id => <option key={id} value={id}>{departmentName(id)}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Integration type</label>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value as '' | ToolIntegrationType)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="">All types</option>
            {TOOL_INTEGRATION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <label className="flex items-center space-x-2 text-sm text-gray-700 pb-2">
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)}
            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
          <span>Show inactive</span>
        </label>
        <p className="text-sm text-gray-500 pb-2 ml-auto">{visibleTools.length} of {tools.length} tools</p>
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        {loading ? (
          <p className="p-6 text-sm text-gray-500">Loading tools…</p>
        ) : error ? (
          <p className="p-6 text-sm text-red-600">Could not load tools: {error}</p>
        ) : visibleTools.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">No tools match these filters.</p>
        ) : (
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Tool</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Department</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Type</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Owner</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Login stored in</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Status</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-900 text-sm">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleTools.map(tool => (
                <tr key={tool.id} className="border-b border-gray-100 hover:bg-gray-50 align-top">
                  <td className="py-3 px-4">
                    <p className="font-medium text-gray-900">{tool.name}</p>
                    {tool.purpose && <p className="text-xs text-gray-600 max-w-xs">{tool.purpose}</p>}
                  </td>
                  <td className="py-3 px-4 text-sm text-gray-700">{departmentName(tool.department_id)}</td>
                  <td className="py-3 px-4 text-sm text-gray-700">{integrationTypeLabel(tool.integration_type)}</td>
                  <td className="py-3 px-4 text-sm text-gray-700">
                    {tool.owner ? tool.owner.full_name || tool.owner.email : <span className="text-gray-400">Not assigned</span>}
                  </td>
                  <td className="py-3 px-4 text-sm text-gray-700">
                    {tool.credential_location || <span className="text-gray-400">—</span>}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-1 text-xs rounded-full ${tool.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-200 text-gray-700'}`}>
                      {tool.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center space-x-3 text-sm">
                      <button onClick={() => setEditing(tool)} className="text-blue-600 hover:text-blue-700">Edit</button>
                      <button
                        onClick={() => toggleActive(tool)}
                        disabled={busyId === tool.id}
                        className={tool.is_active ? 'text-red-600 hover:text-red-700' : 'text-green-600 hover:text-green-700'}
                      >
                        {tool.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      {tool.url && /^https?:\/\//i.test(tool.url) && tool.integration_type !== 'status_card' && (
                        <a href={tool.url} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center text-gray-600 hover:text-gray-900" aria-label={`Open ${tool.name}`}>
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {(creating || editing) && (
        <RegistryToolFormModal
          tool={editing}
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

export default ToolRegistryAdminPage
