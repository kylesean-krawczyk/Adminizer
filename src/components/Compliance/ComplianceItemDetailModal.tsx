import { useCallback, useEffect, useState } from 'react'
import { X, Edit3, Upload, Download, Eye, FileText, Link2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import type { ComplianceDocument, ComplianceItemWithStatus } from '../../types/compliance'
import { COMPLIANCE_ACCEPT_ATTRIBUTE, COMPLIANCE_ITEM_TYPES, COMPLIANCE_RECURRENCES } from '../../types/compliance'
import {
  fetchComplianceDocuments,
  getComplianceDocumentUrl,
  uploadComplianceDocument,
  validateComplianceFile
} from '../../services/complianceService'
import ComplianceStatusBadges from './ComplianceStatusBadges'
import ComplianceNotificationsPanel from './ComplianceNotificationsPanel'

interface ComplianceItemDetailModalProps {
  item: ComplianceItemWithStatus
  canEdit: boolean
  organizationId: string
  actorId: string
  memberNames: Map<string, string>
  isAdmin: boolean
  /** Members who may receive a test notification for this item (admins only). */
  recipientOptions: Array<{ id: string; label: string }>
  toolName: string | null
  onEdit: () => void
  onClose: () => void
  /** Called after an upload so the list can refresh. */
  onChanged: () => void
}

const formatDate = (value: string | null) => (value ? format(parseISO(value), 'MMM d, yyyy') : '—')
const formatSize = (bytes: number | null) =>
  bytes == null ? '' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** One compliance item: details, every document version, upload (owners and admins). */
const ComplianceItemDetailModal = ({
  item,
  canEdit,
  organizationId,
  actorId,
  memberNames,
  isAdmin,
  recipientOptions,
  toolName,
  onEdit,
  onClose,
  onChanged
}: ComplianceItemDetailModalProps) => {
  const [documents, setDocuments] = useState<ComplianceDocument[]>([])
  const [loadingDocs, setLoadingDocs] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [versionNote, setVersionNote] = useState('')
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null)

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true)
    try {
      setDocuments(await fetchComplianceDocuments(item.id))
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Could not load documents.' })
    } finally {
      setLoadingDocs(false)
    }
  }, [item.id])

  useEffect(() => {
    loadDocuments()
  }, [loadDocuments])

  const name = (id: string | null) => (id ? memberNames.get(id) || 'Unknown member' : null)

  const openDocument = async (doc: ComplianceDocument, download: boolean) => {
    setMessage(null)
    // Open the tab first (synchronously) so popup blockers allow it, then point it at the signed URL.
    const tab = download ? null : window.open('', '_blank')
    try {
      const url = await getComplianceDocumentUrl(doc, download)
      if (download) {
        window.location.assign(url)
      } else if (tab) {
        tab.opener = null
        tab.location.href = url
      }
    } catch (err) {
      tab?.close()
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Could not open the file.' })
    }
  }

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return
    const problem = validateComplianceFile(file)
    if (problem) return setMessage({ kind: 'error', text: problem })
    setUploading(true)
    setMessage(null)
    try {
      await uploadComplianceDocument({ organizationId, itemId: item.id, actorId, file, versionNote })
      setFile(null)
      setVersionNote('')
      ;(e.target as HTMLFormElement).reset()
      setMessage({ kind: 'ok', text: 'Uploaded. Earlier versions are kept below.' })
      await loadDocuments()
      onChanged()
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Upload failed.' })
    } finally {
      setUploading(false)
    }
  }

  const detail = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-900">{value}</dd>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center px-4 py-6">
        <div className="fixed inset-0 bg-black bg-opacity-50" onClick={() => !uploading && onClose()} />
        <div className="relative w-full max-w-3xl rounded-lg bg-white shadow-xl">
          <div className="flex items-start justify-between border-b border-gray-200 p-6">
            <div>
              <h2 className="text-xl font-semibold text-gray-900">{item.title}</h2>
              <div className="mt-2"><ComplianceStatusBadges item={item} /></div>
            </div>
            <div className="flex items-center space-x-2">
              {canEdit && (
                <button onClick={onEdit}
                  className="inline-flex items-center space-x-1 px-3 py-1.5 text-sm border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50">
                  <Edit3 className="h-4 w-4" /><span>Edit</span>
                </button>
              )}
              <button onClick={onClose} disabled={uploading} aria-label="Close"
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {detail('Type', COMPLIANCE_ITEM_TYPES.find(t => t.value === item.item_type)?.label)}
              {detail('Repeats', COMPLIANCE_RECURRENCES.find(r => r.value === item.recurrence)?.label)}
              {detail('Due', item.due_date
                ? `${formatDate(item.due_date)}${item.days_until_due != null ? ` (${item.days_until_due < 0 ? `${-item.days_until_due} days ago` : `in ${item.days_until_due} days`})` : ''}`
                : item.does_not_expire ? 'Does not expire' : 'Not set')}
              {detail('Issued', formatDate(item.issue_date))}
              {detail('Expires', item.does_not_expire ? 'Does not expire' : formatDate(item.expiration_date))}
              {detail('Next due', formatDate(item.next_due_date))}
              {detail('Owner', name(item.owner_user_id) || <span className="text-purple-700">Not assigned</span>)}
              {detail('Backup owner', name(item.backup_owner_user_id) || <span className="text-purple-700">Not assigned</span>)}
            </dl>
            {toolName && (
              <p className="flex items-center text-sm text-gray-700">
                <Link2 className="h-4 w-4 mr-2 text-gray-400" />Linked tool: <span className="ml-1 font-medium">{toolName}</span>
              </p>
            )}
            {item.notes && <p className="text-sm text-gray-700 bg-gray-50 rounded p-3 whitespace-pre-line">{item.notes}</p>}

            <div>
              <h3 className="text-sm font-semibold text-gray-900 mb-2">Documents</h3>
              {loadingDocs ? (
                <p className="text-sm text-gray-500">Loading…</p>
              ) : documents.length === 0 ? (
                <p className="text-sm text-gray-500">No document uploaded yet.</p>
              ) : (
                <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                  {documents.map((doc, index) => (
                    <li key={doc.id} className="flex items-center justify-between p-3">
                      <div className="flex items-start min-w-0">
                        <FileText className="h-5 w-5 text-gray-400 mr-3 flex-shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">
                            {doc.file_name}
                            {index === 0 && <span className="ml-2 px-1.5 py-0.5 text-xs rounded bg-blue-100 text-blue-800">Latest</span>}
                          </p>
                          <p className="text-xs text-gray-500">
                            {format(parseISO(doc.uploaded_at), 'MMM d, yyyy h:mm a')}
                            {doc.uploaded_by && ` · ${name(doc.uploaded_by)}`}
                            {doc.file_size != null && ` · ${formatSize(doc.file_size)}`}
                          </p>
                          {doc.version_note && <p className="text-xs text-gray-600 mt-0.5">{doc.version_note}</p>}
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 flex-shrink-0 ml-3">
                        <button onClick={() => openDocument(doc, false)} title="View"
                          className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded" aria-label={`View ${doc.file_name}`}>
                          <Eye className="h-4 w-4" />
                        </button>
                        <button onClick={() => openDocument(doc, true)} title="Download"
                          className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded" aria-label={`Download ${doc.file_name}`}>
                          <Download className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-gray-500 mt-2">Files are private. View and download links expire after 5 minutes.</p>
            </div>

            {canEdit && (
              <form onSubmit={handleUpload} className="border border-dashed border-gray-300 rounded-lg p-4 space-y-3">
                <h3 className="text-sm font-semibold text-gray-900">
                  {documents.length > 0 ? 'Upload a new version' : 'Upload document'}
                </h3>
                <input type="file" accept={COMPLIANCE_ACCEPT_ATTRIBUTE} disabled={uploading}
                  onChange={e => setFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-gray-700 file:mr-3 file:px-3 file:py-1.5 file:rounded file:border-0 file:bg-gray-100 file:text-gray-700" />
                <input type="text" placeholder="Version note (optional), e.g. 2026–27 renewal" maxLength={500}
                  value={versionNote} onChange={e => setVersionNote(e.target.value)} disabled={uploading}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
                <div className="flex items-center justify-between">
                  <p className="text-xs text-gray-500">PDF, image, Word, Excel, CSV or text · up to 25 MB</p>
                  <button type="submit" disabled={!file || uploading}
                    className="inline-flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 disabled:bg-gray-400">
                    <Upload className="h-4 w-4" /><span>{uploading ? 'Uploading…' : 'Upload'}</span>
                  </button>
                </div>
              </form>
            )}

            {message && (
              <p className={`text-sm ${message.kind === 'error' ? 'text-red-600' : 'text-green-700'}`}>{message.text}</p>
            )}

            {isAdmin && <ComplianceNotificationsPanel item={item} recipientOptions={recipientOptions} />}
          </div>
        </div>
      </div>
    </div>
  )
}

export default ComplianceItemDetailModal
