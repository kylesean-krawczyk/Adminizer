import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, ExternalLink, FileText, Link2, Plus, Trash2, Upload, X } from 'lucide-react'
import type { ToolResource } from '../../types/departmentTools'
import {
  addToolResourceLink,
  fetchToolResources,
  getToolResourceFileUrl,
  removeToolResource,
  uploadToolResourceFile,
  validateToolResourceFile
} from '../../services/toolResourcesService'

interface ToolResourcesListProps {
  toolId: string
  organizationId: string | null
  actorId: string | null
  /** Admins add and remove; everyone who can see the tool can open. */
  canManage: boolean
}

const inputClass = 'w-full px-2 py-1 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent'

/** "How-to resources" under a status card: uploaded PDFs (signed links) and web links. */
const ToolResourcesList = ({ toolId, organizationId, actorId, canManage }: ToolResourcesListProps) => {
  const [resources, setResources] = useState<ToolResource[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [adding, setAdding] = useState<'link' | 'file' | null>(null)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setResources(await fetchToolResources(toolId))
    } catch (err) {
      console.error('[ToolResourcesList] Failed to load resources:', err)
      setMessage('Could not load resources.')
    } finally {
      setLoading(false)
    }
  }, [toolId])

  useEffect(() => {
    load()
  }, [load])

  const resetForm = () => {
    setAdding(null)
    setTitle('')
    setUrl('')
    setFile(null)
  }

  const open = async (resource: ToolResource) => {
    setMessage(null)
    if (resource.resource_type === 'link') {
      if (resource.url && /^https?:\/\//i.test(resource.url)) window.open(resource.url, '_blank', 'noopener,noreferrer')
      return
    }
    // Open the tab first (synchronously) so popup blockers allow it, then point it at the signed URL.
    const tab = window.open('', '_blank')
    try {
      const signedUrl = await getToolResourceFileUrl(resource)
      if (tab) {
        tab.opener = null
        tab.location.href = signedUrl
      }
    } catch (err) {
      tab?.close()
      setMessage(err instanceof Error ? err.message : 'Could not open the file.')
    }
  }

  const save = async () => {
    if (!organizationId || !actorId) {
      setMessage('Your profile is still loading. Try again.')
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      if (adding === 'link') {
        await addToolResourceLink({ organizationId, toolId, actorId, title, url })
      } else if (adding === 'file') {
        if (!file) throw new Error('Choose a PDF to upload.')
        await uploadToolResourceFile({ organizationId, toolId, actorId, title, file })
      }
      resetForm()
      await load()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (resource: ToolResource) => {
    if (!window.confirm(`Remove "${resource.title}"?${resource.file_path ? ' The uploaded file is deleted too.' : ''}`)) return
    setMessage(null)
    try {
      await removeToolResource(resource)
      await load()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not remove.')
    }
  }

  // Non-admins with nothing to open see no empty section.
  if (!canManage && !loading && !message && resources.length === 0) return null

  return (
    <div className="border-t border-gray-200 pt-3 mb-3 text-sm">
      <div className="flex items-center justify-between mb-2">
        <h4 className="font-medium text-gray-900 flex items-center">
          <BookOpen className="h-4 w-4 mr-1 text-gray-500" />
          How-to resources
        </h4>
        {canManage && !adding && (
          <div className="flex gap-1">
            <button
              onClick={() => setAdding('file')}
              className="inline-flex items-center px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 rounded"
              title="Upload a PDF"
            >
              <Upload className="h-3 w-3 mr-1" /> PDF
            </button>
            <button
              onClick={() => setAdding('link')}
              className="inline-flex items-center px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 rounded"
              title="Add a web link"
            >
              <Plus className="h-3 w-3 mr-1" /> Link
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-6 bg-gray-100 rounded animate-pulse" />
      ) : resources.length === 0 && !message ? (
        <p className="text-xs text-gray-500">No resources yet.</p>
      ) : (
        <ul className="space-y-1">
          {resources.map(resource => (
            <li key={resource.id} className="flex items-center justify-between gap-2">
              <button
                onClick={() => open(resource)}
                className="flex items-center min-w-0 text-blue-700 hover:underline text-left"
                title={resource.resource_type === 'file' ? resource.file_name || resource.title : resource.url || resource.title}
              >
                {resource.resource_type === 'file'
                  ? <FileText className="h-3 w-3 mr-1 flex-shrink-0" />
                  : <Link2 className="h-3 w-3 mr-1 flex-shrink-0" />}
                <span className="truncate">{resource.title}</span>
                <ExternalLink className="h-3 w-3 ml-1 flex-shrink-0 text-gray-400" />
              </button>
              {canManage && (
                <button
                  onClick={() => remove(resource)}
                  className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded flex-shrink-0"
                  title="Remove"
                  aria-label={`Remove ${resource.title}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <div className="mt-2 space-y-2 bg-gray-50 border border-gray-200 rounded p-2">
          <input
            className={inputClass}
            placeholder="Title (e.g. Pushpay PCI guide)"
            value={title}
            maxLength={200}
            disabled={saving}
            onChange={e => setTitle(e.target.value)}
          />
          {adding === 'link' ? (
            <input
              className={inputClass}
              placeholder="https://…"
              value={url}
              disabled={saving}
              onChange={e => setUrl(e.target.value)}
            />
          ) : (
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,application/pdf"
              disabled={saving}
              className="block w-full text-xs"
              onChange={e => {
                const chosen = e.target.files?.[0] || null
                const problem = chosen ? validateToolResourceFile(chosen) : null
                setMessage(problem)
                setFile(problem ? null : chosen)
                if (problem && fileInput.current) fileInput.current.value = ''
              }}
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              onClick={resetForm}
              disabled={saving}
              className="inline-flex items-center px-2 py-1 text-xs border border-gray-300 rounded text-gray-700 hover:bg-white"
            >
              <X className="h-3 w-3 mr-1" /> Cancel
            </button>
            <button
              onClick={save}
              disabled={saving}
              className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving…' : adding === 'link' ? 'Add link' : 'Upload'}
            </button>
          </div>
        </div>
      )}

      {message && <p className="mt-2 text-xs text-red-600">{message}</p>}
    </div>
  )
}

export default ToolResourcesList
