import { AlertTriangle, CheckCircle, Clock, Infinity as InfinityIcon, UserX, CalendarX, Lock } from 'lucide-react'
import type { ComplianceItemWithStatus, ComplianceStatus } from '../../types/compliance'
import { COMPLIANCE_STATUS_LABELS } from '../../types/compliance'

const statusStyle: Record<ComplianceStatus, { className: string; Icon: typeof CheckCircle }> = {
  overdue: { className: 'bg-red-100 text-red-800', Icon: AlertTriangle },
  due_soon: { className: 'bg-yellow-100 text-yellow-800', Icon: Clock },
  current: { className: 'bg-green-100 text-green-800', Icon: CheckCircle },
  no_expiration: { className: 'bg-gray-100 text-gray-700', Icon: InfinityIcon }
}

const pill = 'inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap'

/** Status from the database view, plus "Needs date" / "Needs owner" / "Admin only" flags. */
const ComplianceStatusBadges = ({ item }: { item: ComplianceItemWithStatus }) => {
  // An item without a date that is expected to have one shows "Needs date" instead of "No expiration".
  const showStatus = !(item.needs_date && item.status === 'no_expiration')
  const { className, Icon } = statusStyle[item.status]

  return (
    <div className="flex flex-wrap gap-1">
      {showStatus && (
        <span className={`${pill} ${className}`}>
          <Icon className="h-3 w-3 mr-1" />
          {COMPLIANCE_STATUS_LABELS[item.status]}
        </span>
      )}
      {item.needs_date && (
        <span className={`${pill} bg-orange-100 text-orange-800`}>
          <CalendarX className="h-3 w-3 mr-1" />
          Needs date
        </span>
      )}
      {item.needs_owner && (
        <span className={`${pill} bg-purple-100 text-purple-800`}>
          <UserX className="h-3 w-3 mr-1" />
          Needs owner
        </span>
      )}
      {item.admin_only && (
        <span className={`${pill} bg-slate-200 text-slate-800`}>
          <Lock className="h-3 w-3 mr-1" />
          Admin only
        </span>
      )}
    </div>
  )
}

export default ComplianceStatusBadges
