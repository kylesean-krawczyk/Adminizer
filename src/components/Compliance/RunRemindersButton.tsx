import { useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { runNotificationsNow, type NotificationRunResult } from '../../services/notificationService'

/**
 * Admins: run today's reminders now for this organization (Phase 4).
 * The server respects practice mode, and the database never sends a
 * reminder twice, so running it again the same day sends nothing new.
 */
const RunRemindersButton = () => {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<NotificationRunResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      setResult(await runNotificationsNow())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The run failed.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <button onClick={run} disabled={running}
        title="Send today's expiration reminders now"
        className="flex items-center space-x-2 px-3 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-60 transition-colors">
        <BellRing className="h-4 w-4" /><span>{running ? 'Running…' : 'Run reminders now'}</span>
      </button>

      {(result || error) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="fixed inset-0 bg-black bg-opacity-50" onClick={() => { setResult(null); setError(null) }} />
          <div className="relative w-full max-w-xl rounded-lg bg-white shadow-xl p-6 max-h-[80vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Reminder run</h2>
              <button onClick={() => { setResult(null); setError(null) }} aria-label="Close"
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"><X className="h-5 w-5" /></button>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {result && (
              <div className="space-y-3 text-sm text-gray-700">
                {result.dryRun && (
                  <p className="rounded bg-yellow-50 border border-yellow-200 p-3 text-yellow-900">
                    Practice mode is on: nothing was sent. The list below is what would have gone out.
                  </p>
                )}
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div><dt className="text-xs text-gray-500">Date (Arizona)</dt><dd>{result.today}</dd></div>
                  <div><dt className="text-xs text-gray-500">Items with dates</dt><dd>{result.itemsChecked}</dd></div>
                  <div><dt className="text-xs text-gray-500">Already sent before</dt><dd>{result.alreadySent}</dd></div>
                  <div><dt className="text-xs text-gray-500">{result.dryRun ? 'Would send' : 'Sent now'}</dt><dd>{result.dryRun ? result.wouldSend.length : result.sent}</dd></div>
                  <div><dt className="text-xs text-gray-500">Failed</dt><dd className={result.failed ? 'text-red-600' : ''}>{result.failed}</dd></div>
                </dl>
                {result.wouldSend.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-xs">
                    {result.wouldSend.map(line => <li key={line}>{line}</li>)}
                  </ul>
                )}
                {result.errors.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-xs text-red-600">
                    {result.errors.map(line => <li key={line}>{line}</li>)}
                  </ul>
                )}
                {!result.dryRun && result.sent === 0 && result.failed === 0 && (
                  <p className="text-gray-500">Nothing new to send today.</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

export default RunRemindersButton
