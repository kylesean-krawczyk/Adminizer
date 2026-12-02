import { Building2 } from 'lucide-react'
import { useTerminology } from '../../hooks'
import { useVerticalDashboard } from '../../hooks'
import { DepartmentOption } from '../../hooks/useDepartmentOptions'

interface DepartmentAccessPickerProps {
  options: DepartmentOption[]
  selected: Set<string>
  onChange: (next: Set<string>) => void
  disabled?: boolean
  /** Shown under the list, e.g. a validation message. */
  error?: string | null
}

/** Checkbox list of departments, grouped like the sidebar, with select all / none. */
const DepartmentAccessPicker = ({ options, selected, onChange, disabled, error }: DepartmentAccessPickerProps) => {
  const { term } = useTerminology()
  const { coreSectionTitle } = useVerticalDashboard()

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    onChange(next)
  }

  const groups: Array<{ key: DepartmentOption['group']; title: string }> = [
    { key: 'departments', title: coreSectionTitle },
    // Same heading the sidebar uses for this group
    { key: 'operations', title: 'Operations Center' }
  ]

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="block text-sm font-medium text-gray-700">
          <Building2 className="inline h-4 w-4 mr-1" />
          Department Access
        </span>
        <div className="space-x-3 text-xs">
          <button
            type="button"
            onClick={() => onChange(new Set(options.map(o => o.id)))}
            className="text-blue-600 hover:text-blue-700 disabled:text-gray-400"
            disabled={disabled}
          >
            Select all
          </button>
          <button
            type="button"
            onClick={() => onChange(new Set())}
            className="text-blue-600 hover:text-blue-700 disabled:text-gray-400"
            disabled={disabled}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto border border-gray-300 rounded-lg divide-y divide-gray-100">
        {groups.map(group => {
          const groupOptions = options.filter(o => o.group === group.key)
          if (groupOptions.length === 0) return null
          return (
            <div key={group.key} className="p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{group.title}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {groupOptions.map(option => (
                  <label key={option.id} className="flex items-center space-x-2 text-sm text-gray-800 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.has(option.id)}
                      onChange={() => toggle(option.id)}
                      disabled={disabled}
                      className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>{option.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <p className={`text-xs mt-1 ${error ? 'text-red-600' : 'text-gray-500'}`}>
        {error || `${selected.size} of ${options.length} selected. ${term('admins', { capitalize: 'first' })} always see every department.`}
      </p>
    </div>
  )
}

export default DepartmentAccessPicker
