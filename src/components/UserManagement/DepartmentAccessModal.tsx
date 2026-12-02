import { useState } from 'react'
import { X, Save } from 'lucide-react'
import type { UserProfile } from '../../types/user'
import { DepartmentOption } from '../../hooks/useDepartmentOptions'
import DepartmentAccessPicker from './DepartmentAccessPicker'

interface DepartmentAccessModalProps {
  user: UserProfile
  options: DepartmentOption[]
  initialSelection: Set<string>
  onClose: () => void
  onSave: (departmentIds: string[]) => Promise<void>
}

/** Lets an admin change which departments a User-role member can see. */
const DepartmentAccessModal = ({ user, options, initialSelection, onClose, onSave }: DepartmentAccessModalProps) => {
  // Departments this user had that are no longer offered (e.g. hidden by the
  // organization) are kept, so saving never silently removes them.
  const offeredIds = new Set(options.map(o => o.id))
  const keptUnlisted = [...initialSelection].filter(id => !offeredIds.has(id))

  const [selected, setSelected] = useState<Set<string>>(
    new Set([...initialSelection].filter(id => offeredIds.has(id)))
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    if (selected.size === 0) {
      setError('Choose at least one department. To remove all access, deactivate the user instead.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave([...selected, ...keptUnlisted])
      onClose()
    } catch (err) {
      setError('Could not save: ' + (err instanceof Error ? err.message : 'Unknown error'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center px-4 py-6">
        <div className="fixed inset-0 bg-black bg-opacity-50" onClick={() => !saving && onClose()} />
        <div className="relative w-full max-w-lg rounded-lg bg-white shadow-xl">
          <div className="flex items-start justify-between border-b border-gray-200 p-6">
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Department access</h3>
              <p className="mt-1 text-sm text-gray-600">
                {user.full_name || 'No name set'} · {user.email}
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={saving}
              className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-6">
            <DepartmentAccessPicker
              options={options}
              selected={selected}
              onChange={(next) => {
                setSelected(next)
                if (next.size > 0) setError(null)
              }}
              disabled={saving}
              error={error}
            />
            <p className="mt-3 text-xs text-gray-500">
              Changes apply the next time this user loads the app.
            </p>
          </div>

          <div className="flex justify-end space-x-3 border-t border-gray-200 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center space-x-2 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default DepartmentAccessModal
