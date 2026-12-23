import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, ScrollText, Shield } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useUserManagement } from '../../hooks'
import { useDepartmentOptions } from '../../hooks/useDepartmentOptions'
import { AUDIT_PAGE_SIZE, AUDIT_SYSTEM_ACTOR, fetchAuditLog, type AuditLogFilters } from '../../services/auditLogService'
import { AUDIT_ACTION_GROUPS, auditActionLabel, auditDetailLines, type AuditLogEntry } from '../../utils/auditLog'

const NO_FILTERS: AuditLogFilters = { group: '', actor: '', from: '', to: '' }
const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm'

/** Admins: who did what to documents, owners, tools, people and access. Read-only. */
const AuditLogPage = () => {
  const navigate = useNavigate()
  const { isAdmin, users, loading: profileLoading } = useUserManagement()
  const departmentOptions = useDepartmentOptions()
  const [filters, setFilters] = useState<AuditLogFilters>(NO_FILTERS)
  const [page, setPage] = useState(0)
  const [entries, setEntries] = useState<AuditLogEntry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const departmentName = useMemo(() => {
    const names = new Map(departmentOptions.map(o => [o.id, o.group === 'operations' ? `${o.name} (Operations Center)` : o.name]))
    return (id: string) => names.get(id) || id
  }, [departmentOptions])

  useEffect(() => {
    if (!isAdmin) return
    let current = true // ignore answers to filters that have since changed
    setLoading(true)
    setError(null)
    fetchAuditLog(filters, page)
      .then(result => {
        if (!current) return
        setEntries(result.entries)
        setTotal(result.total)
      })
      .catch(err => {
        if (!current) return
        setEntries([])
        setTotal(0)
        setError(err instanceof Error ? err.message : 'Something went wrong.')
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [isAdmin, filters, page])

  if (profileLoading) return <p className="p-6 text-sm text-gray-500">Loading…</p>

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-lg shadow p-6">
        <div className="text-center py-8">
          <Shield className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Access Restricted</h3>
          <p className="text-gray-600">Only administrators can see the audit log.</p>
        </div>
      </div>
    )
  }

  const changeFilter = (change: Partial<AuditLogFilters>) => {
    setFilters(prev => ({ ...prev, ...change }))
    setPage(0)
  }
  const filtered = Object.values(filters).some(value => value !== '')
  const lastPage = Math.max(0, Math.ceil(total / AUDIT_PAGE_SIZE) - 1)

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4">
        <button onClick={() => navigate('/')} aria-label="Back to dashboard"
          className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center">
            <ScrollText className="h-7 w-7 mr-3 text-gray-500 flex-shrink-0" />
            Audit Log
          </h1>
          <p className="text-gray-600 mt-1">Changes to documents, compliance items, tools, people and department access. Nobody can edit or delete these lines here.</p>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <label className="block text-xs font-medium text-gray-600">
          <span className="block mb-1">What</span>
          <select value={filters.group} onChange={e => changeFilter({ group: e.target.value })} className={inputClass}>
            <option value="">Everything</option>
            {AUDIT_ACTION_GROUPS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          <span className="block mb-1">Who did it</span>
          <select value={filters.actor} onChange={e => changeFilter({ actor: e.target.value })} className={inputClass}>
            <option value="">Anyone</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
            <option value={AUDIT_SYSTEM_ACTOR}>System (no signed-in person)</option>
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          <span className="block mb-1">From</span>
          <input type="date" value={filters.from} max={filters.to || undefined}
            onChange={e => changeFilter({ from: e.target.value })} className={inputClass} />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          <span className="block mb-1">To</span>
          <input type="date" value={filters.to} min={filters.from || undefined}
            onChange={e => changeFilter({ to: e.target.value })} className={inputClass} />
        </label>
      </div>

      <div className="bg-white rounded-lg shadow">
        {loading ? (
          <p className="p-6 text-sm text-gray-500">Loading the audit log…</p>
        ) : error ? (
          <p role="alert" className="p-6 text-sm text-red-600">Could not load the audit log: {error}</p>
        ) : entries.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">
            {filtered ? 'Nothing matches these filters.' : 'Nothing recorded yet. New changes will show up here.'}
            {filtered && (
              <button onClick={() => changeFilter(NO_FILTERS)} className="ml-2 text-blue-600 hover:text-blue-700">Clear filters</button>
            )}
          </div>
        ) : (
          <>
            {/* A stacked list on phones; columns from the md size up. */}
            <ul className="divide-y divide-gray-100">
              {entries.map(entry => (
                <li key={entry.id} className="p-4 md:grid md:grid-cols-12 md:gap-4 text-sm">
                  <div className="md:col-span-3 text-gray-500 text-xs md:text-sm">
                    <p>{format(parseISO(entry.created_at), 'MMM d, yyyy h:mm a')}</p>
                    <p className="text-gray-900 break-words">{entry.actor_label || 'Unknown user'}</p>
                  </div>
                  <div className="md:col-span-4 mt-1 md:mt-0 min-w-0">
                    <p className="font-medium text-gray-900">{auditActionLabel(entry.action)}</p>
                    <p className="text-gray-700 break-words">{entry.target_label}</p>
                  </div>
                  <ul className="md:col-span-5 mt-1 md:mt-0 text-xs text-gray-600 space-y-0.5 min-w-0">
                    {auditDetailLines(entry, departmentName).map(line => <li key={line} className="break-words">{line}</li>)}
                  </ul>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-sm text-gray-600">
              <span>{page * AUDIT_PAGE_SIZE + 1}–{page * AUDIT_PAGE_SIZE + entries.length} of {total}</span>
              <div className="flex gap-2">
                <button onClick={() => setPage(page - 1)} disabled={page === 0} aria-label="Newer"
                  className="p-2 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                <button onClick={() => setPage(page + 1)} disabled={page >= lastPage} aria-label="Older"
                  className="p-2 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default AuditLogPage
