import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CalendarX, CheckCircle, Clock, Building, Search, HelpCircle } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import type { RegistryTool } from '../../types/departmentTools'
import type { ComplianceItemWithStatus, ExternalStatus } from '../../types/compliance'
import { EXTERNAL_STATUSES, externalStatusLabel } from '../../types/compliance'
import {
  COMPLIANCE_ITEMS_CHANGED_EVENT,
  fetchItemsLinkedToTool,
  updateExternalStatus
} from '../../services/complianceService'
import { STATUS_CARD_LABELS, summarizeStatusCard, type StatusCardState } from '../../utils/statusCard'

/** Who is looking at the card; passed down from RegistryToolsSection. */
export interface StatusCardViewer {
  isAdmin: boolean
  userId: string | null
  organizationName: string | null
  memberNames: Map<string, string>
}

interface StatusCardPanelProps {
  tool: RegistryTool
  viewer: StatusCardViewer
}

/**
 * Tools whose card also records a standing checked by hand on the agency's
 * own site, with the date it was checked. Matched by name (lower case), as
 * seeded by migration 20261217120000.
 */
const CHECKED_STANDING_TOOLS: Record<string, { heading: string; siteName: string; searchUrl: string }> = {
  'arizona corporation commission': {
    heading: 'Standing on Arizona Corporate Status',
    // The Commission's public business search (Arizona Business Center) needs no login.
    siteName: 'the Arizona Corporation Commission business search',
    searchUrl: 'https://arizonabusinesscenter.azcc.gov/businesssearch'
  }
}

const stateStyle: Record<StatusCardState, { className: string; Icon: typeof CheckCircle }> = {
  overdue: { className: 'bg-red-50 border-red-200 text-red-800', Icon: AlertTriangle },
  due_soon: { className: 'bg-yellow-50 border-yellow-200 text-yellow-800', Icon: Clock },
  needs_date: { className: 'bg-orange-50 border-orange-200 text-orange-800', Icon: CalendarX },
  current: { className: 'bg-green-50 border-green-200 text-green-800', Icon: CheckCircle },
  no_items: { className: 'bg-gray-50 border-gray-200 text-gray-700', Icon: HelpCircle }
}

const standingStyle: Record<ExternalStatus, string> = {
  active: 'bg-green-100 text-green-800',
  inactive: 'bg-gray-200 text-gray-800',
  not_in_good_standing: 'bg-red-100 text-red-800',
  unknown: 'bg-blue-100 text-blue-800'
}

const formatDate = (value: string | null) => (value ? format(parseISO(value), 'MMM d, yyyy') : '—')
const todayIso = () => format(new Date(), 'yyyy-MM-dd')

/**
 * Status worked out from the compliance items linked to this tool (worst one
 * wins), with the next due date and its owner. Reloads when an item changes
 * anywhere on the page.
 */
const StatusCardPanel = ({ tool, viewer }: StatusCardPanelProps) => {
  const [items, setItems] = useState<ComplianceItemWithStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [standing, setStanding] = useState<ExternalStatus>('active')
  const [checkedOn, setCheckedOn] = useState(todayIso())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setItems(await fetchItemsLinkedToTool(tool.id))
    } catch (err) {
      console.error('[StatusCardPanel] Failed to load linked items:', err)
      setError('Status unavailable: could not load the linked compliance items.')
    } finally {
      setLoading(false)
    }
  }, [tool.id])

  useEffect(() => {
    load()
    window.addEventListener(COMPLIANCE_ITEMS_CHANGED_EVENT, load)
    return () => window.removeEventListener(COMPLIANCE_ITEMS_CHANGED_EVENT, load)
  }, [load])

  if (loading) return <div className="h-20 bg-gray-100 rounded animate-pulse mb-3" />
  if (error) return <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2 mb-3">{error}</p>

  const { state, nextItem, missingDates } = summarizeStatusCard(items)
  const { className, Icon } = stateStyle[state]
  const ownerName = (id: string | null) => (id ? viewer.memberNames.get(id) || 'Member' : 'Not assigned')

  const standingConfig = CHECKED_STANDING_TOOLS[tool.name.trim().toLowerCase()]
  // The item that holds the standing: the one due first, else the first linked item.
  const standingItem = standingConfig ? nextItem ?? items[0] ?? null : null
  const canRecord = !!standingItem && !!viewer.userId && (
    viewer.isAdmin || [standingItem.owner_user_id, standingItem.backup_owner_user_id].includes(viewer.userId)
  )

  const saveStanding = async () => {
    if (!standingItem || !viewer.userId) return
    if (!checkedOn || checkedOn > todayIso()) {
      setSaveError('Choose the date you checked (today or earlier).')
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateExternalStatus({ itemId: standingItem.id, actorId: viewer.userId, status: standing, checkedOn })
      setRecording(false)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mb-3 space-y-3">
      <div className={`border rounded p-3 ${className}`}>
        <p className="flex items-center font-semibold">
          <Icon className="h-4 w-4 mr-2 flex-shrink-0" />
          {STATUS_CARD_LABELS[state]}
        </p>
        {state === 'no_items' ? (
          <p className="text-xs mt-1">
            No compliance items are linked to this tool yet. Link one from the item’s edit form in Compliance.
          </p>
        ) : (
          <div className="text-xs mt-1 space-y-0.5">
            {nextItem ? (
              <>
                <p>
                  <span className="opacity-75">Next due:</span> {formatDate(nextItem.due_date)} — {nextItem.title}
                </p>
                <p>
                  <span className="opacity-75">Owner:</span> {ownerName(nextItem.owner_user_id)}
                </p>
              </>
            ) : (
              <p>No due date set.</p>
            )}
            {missingDates.length > 0 && (
              <p>
                <span className="opacity-75">Needs a date:</span> {missingDates.map(i => i.title).join(', ')}
              </p>
            )}
            {items.length > 1 && (
              <p className="opacity-75">From {items.length} linked items: {items.map(i => i.title).join(', ')}</p>
            )}
          </div>
        )}
      </div>

      {standingConfig && standingItem && (
        <div className="border border-gray-200 rounded p-3 text-sm">
          <h4 className="font-medium text-gray-900 flex items-center mb-1">
            <Building className="h-4 w-4 mr-1 text-gray-500" />
            {standingConfig.heading}
          </h4>
          {viewer.organizationName && <p className="text-gray-700 mb-1">{viewer.organizationName}</p>}
          <p className="flex flex-wrap items-center gap-2">
            {standingItem.external_status ? (
              <span className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-full ${standingStyle[standingItem.external_status]}`}>
                {externalStatusLabel(standingItem.external_status)}
              </span>
            ) : (
              <span className="text-xs text-gray-500">Not checked yet</span>
            )}
            <span className="text-xs text-gray-500">
              Last checked: {formatDate(standingItem.external_status_checked_on)}
            </span>
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Checked by hand on {standingConfig.siteName}; its search has no public data feed and is protected against automated lookups.
          </p>

          <div className="flex flex-wrap gap-2 mt-2">
            <a
              href={standingConfig.searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center px-2 py-1 text-xs border border-gray-300 rounded text-gray-700 hover:bg-gray-50"
            >
              <Search className="h-3 w-3 mr-1" /> Search entity status
            </a>
            {canRecord && !recording && (
              <button
                onClick={() => {
                  setStanding(standingItem.external_status || 'active')
                  setCheckedOn(todayIso())
                  setSaveError(null)
                  setRecording(true)
                }}
                className="inline-flex items-center px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 rounded"
              >
                Record a check
              </button>
            )}
          </div>

          {recording && (
            <div className="mt-2 space-y-2 bg-gray-50 border border-gray-200 rounded p-2">
              <label className="block text-xs text-gray-600">
                Standing
                <select
                  className="mt-1 w-full px-2 py-1 border border-gray-300 rounded text-sm"
                  value={standing}
                  disabled={saving}
                  onChange={e => setStanding(e.target.value as ExternalStatus)}
                >
                  {EXTERNAL_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <label className="block text-xs text-gray-600">
                Date checked
                <input
                  type="date"
                  className="mt-1 w-full px-2 py-1 border border-gray-300 rounded text-sm"
                  value={checkedOn}
                  max={todayIso()}
                  disabled={saving}
                  onChange={e => setCheckedOn(e.target.value)}
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setRecording(false)}
                  disabled={saving}
                  className="px-2 py-1 text-xs border border-gray-300 rounded text-gray-700 hover:bg-white"
                >
                  Cancel
                </button>
                <button
                  onClick={saveStanding}
                  disabled={saving}
                  className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
              {saveError && <p className="text-xs text-red-600">{saveError}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default StatusCardPanel
