import { useCallback, useEffect, useState } from 'react'
import { Bell, X, Check, ShieldCheck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { format, formatDistanceToNow, parseISO } from 'date-fns'
import { useAuth } from '../../contexts/AuthContext'
import {
  fetchMyComplianceItems,
  fetchMyNotifications,
  markNotificationsRead,
  type UserNotification
} from '../../services/notificationService'
import type { ComplianceItemWithStatus } from '../../types/compliance'
import ComplianceStatusBadges from '../Compliance/ComplianceStatusBadges'

const REFRESH_MS = 5 * 60 * 1000

type Tab = 'items' | 'reminders'

/**
 * The bell in the top bar (Phase 4, CHG-0002): the signed-in user's
 * compliance items, most urgent first, and their reminder notifications.
 * The badge counts unread reminders.
 */
export default function NotificationCenter() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('items')
  const [notifications, setNotifications] = useState<UserNotification[]>([])
  const [items, setItems] = useState<ComplianceItemWithStatus[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user?.id) return
    try {
      const [mine, myItems] = await Promise.all([fetchMyNotifications(), fetchMyComplianceItems(user.id)])
      setNotifications(mine)
      setItems(myItems)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load notifications.')
    }
  }, [user?.id])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    if (isOpen) load()
  }, [isOpen, load])

  const unread = notifications.filter(n => !n.read_at)
  const overdueCount = items.filter(i => i.status === 'overdue').length

  const open = (link: string | null, notificationId?: string) => {
    if (notificationId) {
      markNotificationsRead([notificationId]).then(load).catch(() => undefined)
    }
    setIsOpen(false)
    if (link) navigate(link)
  }

  const markAllRead = async () => {
    try {
      await markNotificationsRead(unread.map(n => n.id))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update notifications.')
    }
  }

  const tabButton = (value: Tab, label: string) => (
    <button
      onClick={() => setTab(value)}
      className={`px-3 py-1 text-xs rounded-md transition-colors ${
        tab === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
      }`}
    >
      {label}
    </button>
  )

  return (
    <>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
        aria-label={unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'}
      >
        <Bell className="w-5 h-5" />
        {unread.length > 0 && (
          <span className={`absolute -top-1 -right-1 ${overdueCount > 0 ? 'bg-red-500' : 'bg-blue-500'} text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center`}>
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 bg-black bg-opacity-25 z-40" onClick={() => setIsOpen(false)} />

          <div className="fixed right-4 top-16 w-96 max-w-[calc(100vw-2rem)] max-h-[80vh] bg-white rounded-lg shadow-2xl z-50 flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Notifications</h3>
                <p className="text-xs text-gray-500">
                  {unread.length > 0 ? `${unread.length} unread` : 'No unread reminders'}
                  {overdueCount > 0 && ` · ${overdueCount} overdue item${overdueCount === 1 ? '' : 's'}`}
                </p>
              </div>
              <button onClick={() => setIsOpen(false)} aria-label="Close"
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between p-3 border-b border-gray-200">
              <div className="flex space-x-1 bg-gray-100 rounded-lg p-1">
                {tabButton('items', `My items${items.length ? ` (${items.length})` : ''}`)}
                {tabButton('reminders', `Reminders${unread.length ? ` (${unread.length})` : ''}`)}
              </div>
              {tab === 'reminders' && unread.length > 0 && (
                <button onClick={markAllRead} className="text-xs text-blue-600 hover:text-blue-800">Mark all read</button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {error && <p className="p-4 text-sm text-red-600">{error}</p>}

              {tab === 'items' && (
                items.length === 0 ? (
                  <div className="text-center py-10 px-4">
                    <ShieldCheck className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                    <p className="text-sm text-gray-600">You don't own any compliance items.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {items.map(item => (
                      <li key={item.id}>
                        <button onClick={() => open(`/compliance/${item.id}`)}
                          className="w-full text-left px-4 py-3 hover:bg-gray-50">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-gray-900">{item.title}</p>
                            <span className="text-xs text-gray-500 whitespace-nowrap">
                              {item.due_date ? format(parseISO(item.due_date), 'MMM d, yyyy') : ''}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2">
                            <ComplianceStatusBadges item={item} />
                            {item.backup_owner_user_id === user?.id && (
                              <span className="text-xs text-gray-500">Backup owner</span>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {tab === 'reminders' && (
                notifications.length === 0 ? (
                  <div className="text-center py-10 px-4">
                    <Check className="w-10 h-10 text-green-500 mx-auto mb-2" />
                    <p className="text-sm text-gray-600">No reminders yet.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {notifications.map(n => (
                      <li key={n.id}>
                        <button onClick={() => open(n.link, n.read_at ? undefined : n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${n.read_at ? '' : 'bg-blue-50/50'}`}>
                          <div className="flex items-start gap-2">
                            {!n.read_at && <span className="mt-1.5 w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" aria-label="Unread" />}
                            <div className="min-w-0">
                              <p className={`text-sm ${n.read_at ? 'text-gray-700' : 'font-medium text-gray-900'}`}>{n.title}</p>
                              {n.body && <p className="text-xs text-gray-500 mt-0.5">{n.body}</p>}
                              <p className="text-xs text-gray-400 mt-0.5">
                                {formatDistanceToNow(parseISO(n.created_at), { addSuffix: true })}
                              </p>
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
