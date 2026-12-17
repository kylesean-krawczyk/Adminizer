import { ExternalLink, Settings, User, KeyRound, Phone, Mail, Activity, Plug, Link2 } from 'lucide-react'
import type { RegistryTool } from '../../types/departmentTools'
import { integrationTypeLabel } from '../../types/departmentTools'
import StatusCardPanel, { type StatusCardViewer } from './StatusCardPanel'
import ToolResourcesList from './ToolResourcesList'

interface RegistryToolCardProps {
  tool: RegistryTool
  /** Tailwind color name used by the page (e.g. 'gray', 'blue'). */
  color?: string
  /** Shown to admins only. */
  onEdit?: (tool: RegistryTool) => void
  /** Needed for status cards (Phase 5); without it a status card shows no status. */
  viewer?: StatusCardViewer & { organizationId: string | null }
}

const typeIcon = {
  launch_link: Link2,
  api: Plug,
  status_card: Activity
} as const

const isSafeUrl = (url: string | null): url is string => !!url && /^https?:\/\//i.test(url)

/** A registry tool card. Owner and integration type are always shown. */
const RegistryToolCard = ({ tool, color = 'gray', onEdit, viewer }: RegistryToolCardProps) => {
  const TypeIcon = typeIcon[tool.integration_type] || Link2
  const ownerName = tool.owner ? tool.owner.full_name || tool.owner.email : null
  const hasVendor = tool.vendor_contact_name || tool.vendor_contact_phone || tool.vendor_contact_email
  const isStatusCard = tool.integration_type === 'status_card'
  const canOpen = isSafeUrl(tool.url)

  return (
    <div className={`border rounded-lg p-6 hover:shadow-md transition-shadow flex flex-col ${
      tool.is_active ? 'border-gray-200' : 'border-dashed border-gray-300 bg-gray-50'
    }`}>
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h3 className="text-lg font-semibold text-gray-900">{tool.name}</h3>
            <span className={`inline-flex items-center px-2 py-1 text-xs rounded-full bg-${color}-100 text-${color}-800`}>
              <TypeIcon className="h-3 w-3 mr-1" />
              {integrationTypeLabel(tool.integration_type)}
            </span>
            {!tool.is_active && (
              <span className="inline-flex px-2 py-1 text-xs rounded-full bg-gray-200 text-gray-700">Inactive</span>
            )}
            {onEdit && (
              <button
                onClick={() => onEdit(tool)}
                className="p-1 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                title="Edit tool"
                aria-label={`Edit ${tool.name}`}
              >
                <Settings className="h-3 w-3" />
              </button>
            )}
          </div>
          {tool.purpose && <p className="text-gray-600 text-sm mb-3">{tool.purpose}</p>}
        </div>
        {canOpen && <ExternalLink className="h-5 w-5 text-gray-400 flex-shrink-0" />}
      </div>

      <div className="space-y-1 text-sm text-gray-700 mb-3">
        <p className="flex items-center">
          <User className="h-4 w-4 mr-2 text-gray-400 flex-shrink-0" />
          <span className="text-gray-500 mr-1">Owner:</span>
          <span>{ownerName || 'Not assigned'}</span>
        </p>
        {tool.credential_location && (
          <p className="flex items-center">
            <KeyRound className="h-4 w-4 mr-2 text-gray-400 flex-shrink-0" />
            <span className="text-gray-500 mr-1">Login stored in:</span>
            <span className="truncate">{tool.credential_location}</span>
          </p>
        )}
      </div>

      {isStatusCard && viewer && <StatusCardPanel tool={tool} viewer={viewer} />}

      {tool.notes && (
        <p className="text-xs text-blue-600 bg-blue-50 p-2 rounded mb-3">{tool.notes}</p>
      )}

      {hasVendor && (
        <div className="border-t border-gray-200 pt-3 mb-3 text-sm">
          <h4 className="font-medium text-gray-900 mb-1">Vendor Contact</h4>
          {tool.vendor_contact_name && <p className="text-gray-700">{tool.vendor_contact_name}</p>}
          {tool.vendor_contact_phone && (
            <p className="flex items-center text-gray-600">
              <Phone className="h-3 w-3 mr-1" />
              <a href={`tel:${tool.vendor_contact_phone}`} className="hover:underline">{tool.vendor_contact_phone}</a>
            </p>
          )}
          {tool.vendor_contact_email && (
            <p className="flex items-center text-gray-600">
              <Mail className="h-3 w-3 mr-1" />
              <a href={`mailto:${tool.vendor_contact_email}`} className="hover:underline">{tool.vendor_contact_email}</a>
            </p>
          )}
        </div>
      )}

      {isStatusCard && viewer && (
        <ToolResourcesList
          toolId={tool.id}
          organizationId={viewer.organizationId}
          actorId={viewer.userId}
          canManage={viewer.isAdmin}
        />
      )}

      <div className="mt-auto pt-2">
        {canOpen ? (
          <a
            href={tool.url!}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center w-full px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors"
          >
            Open {tool.name}
            <ExternalLink className="h-4 w-4 ml-2" />
          </a>
        ) : (
          <p className="text-xs text-gray-500">
            {isStatusCard ? 'No website link set yet. An admin can add it with the edit button.' : 'No link set.'}
          </p>
        )}
      </div>
    </div>
  )
}

export default RegistryToolCard
