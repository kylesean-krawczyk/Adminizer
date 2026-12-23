import { useCallback, useEffect, useState } from 'react'
import { Send } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import {
  fetchItemNotificationLog,
  intervalLabel,
  sendTestNotification,
  type NotificationLogEntry
} from '../../services/notificationService'
import type { ComplianceItemWithStatus } from '../../types/compliance'

const STATUS_STYLE: Record<NotificationLogEntry['status'], string> = {
  sent: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800',
  sending: 'bg-gray-100 text-gray-700',
  dry_run: 'bg-yellow-100 text-yellow-800',
  test: 'bg-blue-100 text-blue-800'
}
const STATUS_LABEL: Record<NotificationLogEntry['status'], string> = {
  sent: 'Sent', failed: 'Failed', sending: 'Sending', dry_run: 'Practice', test: 'Test'
}
const CHANNEL_LABEL: Record<NotificationLogEntry['channel'], string> = {
  email: 'Email', in_app: 'In-app', admin_summary: 'Admin summary'
}

/** Admins: send a test notification for this item, and see every reminder logged for it (Phase 4). */
const ComplianceNotificationsPanel = ({
  item,
  recipientOptions
}: {
  item: ComplianceItemWithStatus
  recipientOptions: Array<{ id: string; label: string }>
}) => {
  const [log, setLog] = useState<NotificationLogEntry[]>([])
  const [logFailed, setLogFailed] = useState(false)
  const [recipientId, setRecipientId] = useState(item.owner_user_id || '')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null)

  const loadLog = useCallback(() => {
    fetchItemNotificationLog(item.id)
      .then(entries => {
        setLog(entries)
        setLogFailed(false)
      })
      .catch(() => {
        setLog([])
        setLogFailed(true)
      })
  }, [item.id])

  useEffect(() => {
    loadLog()
  }, [loadLog])

  const sendTest = async () => {
    if (!recipientId) return
    setSending(true)
    setMessage(null)
    try {
      const result = await sendTestNotification(item.id, recipientId)
      setMessage({ kind: 'ok', text: `Test email sent to ${result.to} and an in-app notification created.` })
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'The test could not be sent.' })
    } finally {
      setSending(false)
      loadLog()
    }
  }

  return (
    <div className="border-t border-gray-200 pt-4 space-y-3">
      <h3 className="text-sm font-semibold text-gray-900">Notifications</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select value={recipientId} onChange={e => setRecipientId(e.target.value)} disabled={sending}
          aria-label="Test recipient"
          className="flex-1 min-w-[12rem] px-3 py-2 border border-gray-300 rounded-lg text-sm">
          <option value="">Choose who receives the test…</option>
          {recipientOptions.map(o => (
            <option key={o.id} value={o.id}>
              {o.label}{o.id === item.owner_user_id ? ' (owner)' : o.id === item.backup_owner_user_id ? ' (backup owner)' : ''}
            </option>
          ))}
        </select>
        <button onClick={sendTest} disabled={!recipientId || sending}
          className="inline-flex items-center space-x-2 px-4 py-2 border border-gray-300 text-sm rounded-lg text-gray-700 hover:bg-gray-50 disabled:opacity-60">
          <Send className="h-4 w-4" /><span>{sending ? 'Sending…' : 'Send test notification'}</span>
        </button>
      </div>
      <p className="text-xs text-gray-500">Sends a real email marked [Test] and an in-app notification now, even in practice mode. It does not affect the scheduled reminders.</p>
      {message && <p className={`text-sm ${message.kind === 'error' ? 'text-red-600' : 'text-green-700'}`}>{message.text}</p>}

      {logFailed ? (
        <p role="alert" className="text-sm text-red-600">Could not load the list of reminders already sent.</p>
      ) : log.length === 0 ? (
        <p className="text-sm text-gray-500">No reminders sent for this item yet.</p>
      ) : (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="text-left px-3 py-2 font-medium">When</th>
                <th className="text-left px-3 py-2 font-medium">Reminder</th>
                <th className="text-left px-3 py-2 font-medium">To</th>
                <th className="text-left px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {log.map(entry => (
                <tr key={entry.id} className="align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-gray-700">{format(parseISO(entry.sent_at), 'MMM d, yyyy h:mm a')}</td>
                  <td className="px-3 py-2 text-gray-700">
                    {intervalLabel(entry.interval_key)} · {CHANNEL_LABEL[entry.channel]}
                    {entry.due_date && <span className="block text-gray-400">for due date {format(parseISO(entry.due_date), 'MMM d, yyyy')}</span>}
                  </td>
                  <td className="px-3 py-2 text-gray-700 break-all">{entry.recipient_email || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`inline-block px-2 py-0.5 rounded-full ${STATUS_STYLE[entry.status]}`}>{STATUS_LABEL[entry.status]}</span>
                    {entry.error && <span className="block text-red-600 mt-0.5">{entry.error}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default ComplianceNotificationsPanel
