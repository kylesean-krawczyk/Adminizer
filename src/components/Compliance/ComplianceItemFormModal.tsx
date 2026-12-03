import { useState } from 'react'
import { X, Save } from 'lucide-react'
import type { ComplianceItemInput, ComplianceItemType, ComplianceRecurrence, ComplianceItemWithStatus } from '../../types/compliance'
import { COMPLIANCE_ITEM_TYPES, COMPLIANCE_RECURRENCES } from '../../types/compliance'

interface Option {
  id: string
  label: string
}

interface ComplianceItemFormModalProps {
  /** Item to edit, or null to create. */
  item: ComplianceItemWithStatus | null
  departmentId: string
  /** Admins may change owners, department-bound settings and admin-only; owners edit content only. */
  isAdmin: boolean
  /** Members who can access this department (owners must be one of them). */
  ownerOptions: Option[]
  toolOptions: Option[]
  onClose: () => void
  onSave: (input: ComplianceItemInput) => Promise<void>
}

const inputClass =
  'w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-500'

const toInput = (item: ComplianceItemWithStatus | null, departmentId: string): ComplianceItemInput =>
  item
    ? {
        title: item.title,
        item_type: item.item_type,
        department_id: item.department_id,
        linked_tool_id: item.linked_tool_id,
        issue_date: item.issue_date,
        expiration_date: item.expiration_date,
        recurrence: item.recurrence,
        next_due_date: item.next_due_date,
        does_not_expire: item.does_not_expire,
        owner_user_id: item.owner_user_id,
        backup_owner_user_id: item.backup_owner_user_id,
        admin_only: item.admin_only,
        notes: item.notes
      }
    : {
        title: '',
        item_type: 'document',
        department_id: departmentId,
        linked_tool_id: null,
        issue_date: null,
        expiration_date: null,
        recurrence: 'none',
        next_due_date: null,
        does_not_expire: false,
        owner_user_id: null,
        backup_owner_user_id: null,
        admin_only: false,
        notes: ''
      }

/** Create or edit a compliance item. */
const ComplianceItemFormModal = ({
  item,
  departmentId,
  isAdmin,
  ownerOptions,
  toolOptions,
  onClose,
  onSave
}: ComplianceItemFormModalProps) => {
  const [form, setForm] = useState<ComplianceItemInput>(() => toInput(item, departmentId))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof ComplianceItemInput>(key: K, value: ComplianceItemInput[K]) =>
    setForm(prev => ({ ...prev, [key]: value }))

  // Owners already set on a seeded item stay selectable even if access changed.
  const ownerChoices = (current: string | null) =>
    current && !ownerOptions.some(o => o.id === current)
      ? [...ownerOptions, { id: current, label: 'Current owner (no longer has access)' }]
      : ownerOptions

  const ownersRequired = !item || !!item.owner_user_id || !!item.backup_owner_user_id

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!form.title.trim()) return setError('Enter a title.')
    if (ownersRequired && (!form.owner_user_id || !form.backup_owner_user_id)) {
      return setError('Choose an owner and a backup owner.')
    }
    if (form.owner_user_id && form.owner_user_id === form.backup_owner_user_id) {
      return setError('Owner and backup owner must be different people.')
    }
    if (form.issue_date && form.expiration_date && form.issue_date > form.expiration_date) {
      return setError('The issue date must be on or before the expiration date.')
    }
    setSaving(true)
    try {
      await onSave(form)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center px-4 py-6">
        <div className="fixed inset-0 bg-black bg-opacity-50" onClick={() => !saving && onClose()} />
        <div className="relative w-full max-w-2xl rounded-lg bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-gray-200 p-6">
            <h2 className="text-xl font-semibold text-gray-900">{item ? 'Edit Compliance Item' : 'Add Compliance Item'}</h2>
            <button onClick={onClose} disabled={saving} aria-label="Close"
              className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                <input className={inputClass} value={form.title} maxLength={200} required disabled={saving}
                  onChange={e => set('title', e.target.value)} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
                <select className={inputClass} value={form.item_type} disabled={saving}
                  onChange={e => set('item_type', e.target.value as ComplianceItemType)}>
                  {COMPLIANCE_ITEM_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
            </div>

            <fieldset className="border border-gray-200 rounded-lg p-4">
              <legend className="px-1 text-sm font-medium text-gray-700">Dates</legend>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Issue date</label>
                  <input type="date" className={inputClass} value={form.issue_date ?? ''} disabled={saving}
                    onChange={e => set('issue_date', e.target.value || null)} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Expiration date</label>
                  <input type="date" className={inputClass} value={form.expiration_date ?? ''}
                    disabled={saving || form.does_not_expire}
                    onChange={e => set('expiration_date', e.target.value || null)} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Repeats</label>
                  <select className={inputClass} value={form.recurrence} disabled={saving}
                    onChange={e => set('recurrence', e.target.value as ComplianceRecurrence)}>
                    {COMPLIANCE_RECURRENCES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Next due date</label>
                  <input type="date" className={inputClass} value={form.next_due_date ?? ''} disabled={saving}
                    onChange={e => set('next_due_date', e.target.value || null)} />
                </div>
              </div>
              <label className="flex items-center space-x-2 text-sm text-gray-700 mt-3">
                <input type="checkbox" checked={form.does_not_expire} disabled={saving}
                  onChange={e => {
                    set('does_not_expire', e.target.checked)
                    if (e.target.checked) set('expiration_date', null)
                  }}
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                <span>Does not expire</span>
              </label>
              <p className="text-xs text-gray-500 mt-2">
                Status uses whichever of the expiration and next due date comes first. Update the next due date after each cycle.
              </p>
            </fieldset>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Owner</label>
                <select className={inputClass} value={form.owner_user_id ?? ''} disabled={saving || !isAdmin}
                  onChange={e => set('owner_user_id', e.target.value || null)}>
                  <option value="">Choose…</option>
                  {ownerChoices(form.owner_user_id).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Backup owner</label>
                <select className={inputClass} value={form.backup_owner_user_id ?? ''} disabled={saving || !isAdmin}
                  onChange={e => set('backup_owner_user_id', e.target.value || null)}>
                  <option value="">Choose…</option>
                  {ownerChoices(form.backup_owner_user_id).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </div>
            </div>
            <p className="text-xs text-gray-500 -mt-3">
              {isAdmin
                ? 'Only members who can access this department are listed. Owners can edit this item and upload new versions.'
                : 'Only admins can change owners.'}
            </p>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Linked tool (optional)</label>
              <select className={inputClass} value={form.linked_tool_id ?? ''} disabled={saving}
                onChange={e => set('linked_tool_id', e.target.value || null)}>
                <option value="">None</option>
                {toolOptions.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea className={inputClass} rows={3} maxLength={4000} value={form.notes ?? ''} disabled={saving}
                onChange={e => set('notes', e.target.value)} />
            </div>

            <label className="flex items-start space-x-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.admin_only} disabled={saving || !isAdmin}
                onChange={e => set('admin_only', e.target.checked)}
                className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
              <span>
                Admin only
                <span className="block text-xs text-gray-500">
                  Hides this item and its files from everyone except admins, including its owners if they are not admins.
                </span>
              </span>
            </label>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex justify-end space-x-3 pt-2">
              <button type="button" onClick={onClose} disabled={saving}
                className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
              <button type="submit" disabled={saving}
                className="inline-flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 transition-colors">
                <Save className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

export default ComplianceItemFormModal
