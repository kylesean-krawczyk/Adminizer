import { useMemo, useState } from 'react'
import { X, Save, ShieldAlert } from 'lucide-react'
import type { RegistryTool, RegistryToolInput, ToolIntegrationType } from '../../types/departmentTools'
import { TOOL_INTEGRATION_TYPES } from '../../types/departmentTools'
import type { DepartmentOption } from '../../hooks/useDepartmentOptions'

interface OwnerOption {
  id: string
  label: string
}

interface RegistryToolFormModalProps {
  /** Existing tool to edit, or null to create. */
  tool: RegistryTool | null
  /** Department pre-selected for a new tool. */
  defaultDepartmentId?: string
  departmentOptions: DepartmentOption[]
  ownerOptions: OwnerOption[]
  onClose: () => void
  onSave: (input: RegistryToolInput) => Promise<void>
}

// A credential location is a place ("Bitwarden > Finance folder"), so it
// normally has spaces or separators. One long unbroken token looks more like a
// pasted password or key.
const looksLikeSecret = (value: string) => {
  const v = value.trim()
  return v.length >= 12 && !/[\s>/\\]/.test(v)
}

const emptyInput = (departmentId: string): RegistryToolInput => ({
  name: '',
  purpose: '',
  department_id: departmentId,
  url: '',
  integration_type: 'launch_link',
  owner_user_id: null,
  vendor_contact_name: '',
  vendor_contact_phone: '',
  vendor_contact_email: '',
  credential_location: '',
  notes: '',
  is_active: true
})

const inputClass =
  'w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent'

/** Admin form to create or edit a registry tool. */
const RegistryToolFormModal = ({
  tool,
  defaultDepartmentId,
  departmentOptions,
  ownerOptions,
  onClose,
  onSave
}: RegistryToolFormModalProps) => {
  const [form, setForm] = useState<RegistryToolInput>(() =>
    tool
      ? {
          name: tool.name,
          purpose: tool.purpose ?? '',
          department_id: tool.department_id,
          url: tool.url ?? '',
          integration_type: tool.integration_type,
          owner_user_id: tool.owner_user_id,
          vendor_contact_name: tool.vendor_contact_name ?? '',
          vendor_contact_phone: tool.vendor_contact_phone ?? '',
          vendor_contact_email: tool.vendor_contact_email ?? '',
          credential_location: tool.credential_location ?? '',
          notes: tool.notes ?? '',
          is_active: tool.is_active
        }
      : emptyInput(defaultDepartmentId || departmentOptions[0]?.id || '')
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep the current department selectable even if it is hidden from the sidebar.
  const departments = useMemo(() => {
    if (!form.department_id || departmentOptions.some(o => o.id === form.department_id)) return departmentOptions
    return [...departmentOptions, { id: form.department_id, name: form.department_id, group: 'departments' as const }]
  }, [departmentOptions, form.department_id])

  const set = <K extends keyof RegistryToolInput>(key: K, value: RegistryToolInput[K]) =>
    setForm(prev => ({ ...prev, [key]: value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!form.name.trim()) return setError('Enter a tool name.')
    if (!form.department_id) return setError('Choose a home department.')
    const url = (form.url ?? '').trim()
    if (form.integration_type === 'launch_link' && !url) return setError('A launch link needs a URL.')
    if (url && !/^https?:\/\/\S+$/i.test(url)) return setError('The URL must start with http:// or https://.')
    if (
      form.credential_location &&
      looksLikeSecret(form.credential_location) &&
      !window.confirm(
        'The credential location looks like it might be a password or key. ' +
          'Only enter WHERE the login is kept (e.g. "Bitwarden > Finance folder").\n\nSave it anyway?'
      )
    ) {
      return
    }

    setSaving(true)
    try {
      await onSave(form)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the tool.')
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
            <div>
              <h2 className="text-xl font-semibold text-gray-900">{tool ? 'Edit Tool' : 'Add Tool'}</h2>
              <p className="text-sm text-gray-600 mt-1">
                Visible to members with access to the tool's home department.
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={saving}
              className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
                <input className={inputClass} value={form.name} maxLength={150}
                  onChange={e => set('name', e.target.value)} disabled={saving} required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Home Department</label>
                <select className={inputClass} value={form.department_id}
                  onChange={e => set('department_id', e.target.value)} disabled={saving}>
                  {departments.map(option => (
                    <option key={option.id} value={option.id}>
                      {option.name}{option.group === 'operations' ? ' (Operations Center)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Purpose</label>
              <textarea className={inputClass} rows={2} maxLength={1000} value={form.purpose ?? ''}
                onChange={e => set('purpose', e.target.value)} disabled={saving} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Integration Type</label>
                <select className={inputClass} value={form.integration_type}
                  onChange={e => set('integration_type', e.target.value as ToolIntegrationType)} disabled={saving}>
                  {TOOL_INTEGRATION_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-500 mt-1">
                  {TOOL_INTEGRATION_TYPES.find(t => t.value === form.integration_type)?.description}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  URL{form.integration_type === 'launch_link' ? '' : ' (optional)'}
                </label>
                <input className={inputClass} type="url" placeholder="https://" value={form.url ?? ''}
                  onChange={e => set('url', e.target.value)} disabled={saving}
                  required={form.integration_type === 'launch_link'} />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Owner</label>
              <select className={inputClass} value={form.owner_user_id ?? ''}
                onChange={e => set('owner_user_id', e.target.value || null)} disabled={saving}>
                <option value="">Not assigned</option>
                {ownerOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </div>

            <fieldset className="border border-gray-200 rounded-lg p-4">
              <legend className="px-1 text-sm font-medium text-gray-700">Vendor Contact</legend>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input className={inputClass} placeholder="Name" maxLength={150} value={form.vendor_contact_name ?? ''}
                  onChange={e => set('vendor_contact_name', e.target.value)} disabled={saving} />
                <input className={inputClass} placeholder="Phone" maxLength={50} value={form.vendor_contact_phone ?? ''}
                  onChange={e => set('vendor_contact_phone', e.target.value)} disabled={saving} />
                <input className={inputClass} type="email" placeholder="Email" maxLength={254}
                  value={form.vendor_contact_email ?? ''}
                  onChange={e => set('vendor_contact_email', e.target.value)} disabled={saving} />
              </div>
            </fieldset>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Credential Location</label>
              <input className={inputClass} maxLength={200} placeholder="e.g. Bitwarden > Finance folder"
                value={form.credential_location ?? ''} autoComplete="off" spellCheck={false}
                onChange={e => set('credential_location', e.target.value)} disabled={saving} />
              <p className="flex items-start text-xs text-amber-700 mt-1">
                <ShieldAlert className="h-3.5 w-3.5 mr-1 mt-0.5 flex-shrink-0" />
                Where the login is kept only. Never enter a password, API key or other secret here.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea className={inputClass} rows={3} maxLength={2000} value={form.notes ?? ''}
                onChange={e => set('notes', e.target.value)} disabled={saving} />
            </div>

            <label className="flex items-center space-x-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.is_active} disabled={saving}
                onChange={e => set('is_active', e.target.checked)}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
              <span>Active (inactive tools are hidden from non-admins)</span>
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
                <span>{saving ? 'Saving...' : 'Save Tool'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

export default RegistryToolFormModal
