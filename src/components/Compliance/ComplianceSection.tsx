import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, ShieldCheck, ArrowUpDown } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useUserManagement } from '../../hooks'
import { useComplianceItems } from '../../hooks/useComplianceItems'
import { useRegistryTools } from '../../hooks/useRegistryTools'
import {
  createComplianceItem,
  fetchOrganizationMemberNames,
  updateComplianceItem
} from '../../services/complianceService'
import { fetchOrganizationDepartmentAccess } from '../../services/departmentAccessService'
import { hasImplicitDepartmentAccess } from '../../utils/departmentAccess'
import type { ComplianceItemInput, ComplianceItemWithStatus, ComplianceStatus } from '../../types/compliance'
import { COMPLIANCE_ITEM_TYPES, COMPLIANCE_STATUS_LABELS } from '../../types/compliance'
import ComplianceStatusBadges from './ComplianceStatusBadges'
import ComplianceItemFormModal from './ComplianceItemFormModal'
import ComplianceItemDetailModal from './ComplianceItemDetailModal'
import RunRemindersButton from './RunRemindersButton'

interface ComplianceSectionProps {
  /** Access-controlled department id (e.g. 'legal'); null when the page has none. */
  departmentId: string | null
}

type SortKey = 'due' | 'title'
type StatusFilter = 'all' | ComplianceStatus | 'needs_attention'

/**
 * Compliance items for one department: list with status badges, sorted by due
 * date, plus create / edit, upload and signed-URL download. Works for any
 * department; Legal & Compliance is the first to use it.
 */
const ComplianceSection = ({ departmentId }: ComplianceSectionProps) => {
  const { isAdmin, users, userProfile, organization } = useUserManagement()
  const { items, loading, error, refetch } = useComplianceItems(departmentId)
  const { tools } = useRegistryTools(departmentId)
  const [memberNames, setMemberNames] = useState<Map<string, string>>(new Map())
  const [accessByUser, setAccessByUser] = useState<Map<string, Set<string>>>(new Map())
  const [sortKey, setSortKey] = useState<SortKey>('due')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [selected, setSelected] = useState<ComplianceItemWithStatus | null>(null)
  const [editing, setEditing] = useState<ComplianceItemWithStatus | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    fetchOrganizationMemberNames().then(setMemberNames)
  }, [])

  // Direct links (reminder emails, the bell) arrive as ?item=<id>: open that item once loaded.
  const [searchParams, setSearchParams] = useSearchParams()
  const linkedItemId = searchParams.get('item')
  useEffect(() => {
    if (!linkedItemId || loading) return
    const match = items.find(i => i.id === linkedItemId)
    if (match) setSelected(match)
    const next = new URLSearchParams(searchParams)
    next.delete('item')
    setSearchParams(next, { replace: true })
  }, [linkedItemId, loading, items, searchParams, setSearchParams])

  // Owner pickers list only members who can access this department (admins only edit owners).
  useEffect(() => {
    if (!isAdmin || !organization?.id) return
    fetchOrganizationDepartmentAccess(organization.id).then(setAccessByUser).catch(() => setAccessByUser(new Map()))
  }, [isAdmin, organization?.id])

  const ownerOptions = useMemo(
    () =>
      users
        .filter(u => u.is_active && departmentId &&
          (hasImplicitDepartmentAccess(u) || accessByUser.get(u.id)?.has(departmentId)))
        .map(u => ({ id: u.id, label: u.full_name || u.email })),
    [users, accessByUser, departmentId]
  )
  const toolOptions = useMemo(() => tools.map(t => ({ id: t.id, label: t.name })), [tools])
  const toolName = (id: string | null) => (id ? tools.find(t => t.id === id)?.name ?? null : null)

  const canEdit = (item: ComplianceItemWithStatus) =>
    isAdmin || (!!userProfile && !item.admin_only &&
      (item.owner_user_id === userProfile.id || item.backup_owner_user_id === userProfile.id))

  const visibleItems = useMemo(() => {
    const filtered = items.filter(item => {
      if (statusFilter === 'all') return true
      if (statusFilter === 'needs_attention') return item.needs_date || item.needs_owner
      return item.status === statusFilter && !(item.needs_date && item.status === 'no_expiration')
    })
    if (sortKey === 'title') return [...filtered].sort((a, b) => a.title.localeCompare(b.title))
    return filtered // already soonest-due first from the database
  }, [items, statusFilter, sortKey])

  const counts = useMemo(() => ({
    overdue: items.filter(i => i.status === 'overdue').length,
    due_soon: items.filter(i => i.status === 'due_soon').length,
    needs_attention: items.filter(i => i.needs_date || i.needs_owner).length
  }), [items])

  if (!departmentId) return null
  // Non-admins with nothing to see get no empty section, but do see a loading error.
  if (!isAdmin && !loading && !error && items.length === 0) return null

  const handleSave = async (input: ComplianceItemInput) => {
    if (!userProfile || !organization) throw new Error('Your profile is still loading. Try again.')
    if (editing) {
      await updateComplianceItem({ id: editing.id, actorId: userProfile.id, input })
    } else {
      await createComplianceItem({ organizationId: organization.id, actorId: userProfile.id, input })
    }
    await refetch()
    setSelected(null)
  }

  const filterButton = (value: StatusFilter, label: string, count?: number) => (
    <button
      key={value}
      onClick={() => setStatusFilter(value)}
      className={`px-3 py-1 text-xs rounded-full border transition-colors ${
        statusFilter === value ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
      }`}
    >
      {label}{count ? ` (${count})` : ''}
    </button>
  )

  return (
    <div className="bg-white rounded-lg shadow p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 flex items-center">
            <ShieldCheck className="h-5 w-5 mr-2 text-gray-500" />
            Compliance Items
          </h2>
          <p className="text-sm text-gray-600 mt-1">Documents, filings and standards with their due dates and owners</p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <RunRemindersButton />
            <button onClick={() => setCreating(true)}
              className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">
              <Plus className="h-4 w-4" /><span>Add Item</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {filterButton('all', 'All')}
        {filterButton('overdue', COMPLIANCE_STATUS_LABELS.overdue, counts.overdue)}
        {filterButton('due_soon', COMPLIANCE_STATUS_LABELS.due_soon, counts.due_soon)}
        {filterButton('current', COMPLIANCE_STATUS_LABELS.current)}
        {filterButton('no_expiration', COMPLIANCE_STATUS_LABELS.no_expiration)}
        {filterButton('needs_attention', 'Needs date or owner', counts.needs_attention)}
        <button onClick={() => setSortKey(sortKey === 'due' ? 'title' : 'due')}
          className="ml-auto inline-flex items-center text-xs text-gray-600 hover:text-gray-900">
          <ArrowUpDown className="h-3.5 w-3.5 mr-1" />
          Sorted by {sortKey === 'due' ? 'due date' : 'title'}
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading compliance items…</p>
      ) : error ? (
        <p className="text-sm text-red-600">Could not load compliance items: {error}</p>
      ) : visibleItems.length === 0 ? (
        <p className="text-sm text-gray-500">{items.length === 0 ? 'No compliance items yet.' : 'No items match this filter.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="text-left py-2 px-3 text-sm font-semibold text-gray-900">Item</th>
                <th className="text-left py-2 px-3 text-sm font-semibold text-gray-900">Status</th>
                <th className="text-left py-2 px-3 text-sm font-semibold text-gray-900">Due</th>
                <th className="text-left py-2 px-3 text-sm font-semibold text-gray-900">Owner</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map(item => (
                <tr key={item.id} onClick={() => setSelected(item)}
                  className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer align-top">
                  <td className="py-3 px-3">
                    <p className="font-medium text-gray-900">{item.title}</p>
                    <p className="text-xs text-gray-500">
                      {COMPLIANCE_ITEM_TYPES.find(t => t.value === item.item_type)?.label}
                      {item.recurrence !== 'none' && ` · ${item.recurrence}`}
                    </p>
                  </td>
                  <td className="py-3 px-3"><ComplianceStatusBadges item={item} /></td>
                  <td className="py-3 px-3 text-sm text-gray-700 whitespace-nowrap">
                    {item.due_date ? format(parseISO(item.due_date), 'MMM d, yyyy') : <span className="text-gray-400">—</span>}
                  </td>
                  <td className="py-3 px-3 text-sm text-gray-700">
                    {item.owner_user_id ? memberNames.get(item.owner_user_id) || 'Member' : <span className="text-gray-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && !editing && organization && userProfile && (
        <ComplianceItemDetailModal
          item={selected}
          canEdit={canEdit(selected)}
          organizationId={organization.id}
          actorId={userProfile.id}
          memberNames={memberNames}
          isAdmin={isAdmin}
          recipientOptions={ownerOptions}
          toolName={toolName(selected.linked_tool_id)}
          onEdit={() => setEditing(selected)}
          onClose={() => setSelected(null)}
          onChanged={refetch}
        />
      )}

      {(creating || editing) && (
        <ComplianceItemFormModal
          item={editing}
          departmentId={departmentId}
          isAdmin={isAdmin}
          ownerOptions={ownerOptions}
          toolOptions={toolOptions}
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

export default ComplianceSection
