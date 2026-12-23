/**
 * Document Center upload rules (CHG-0009). Keep in step with the `documents`
 * bucket limits in migration 20261222130000, which enforce them on the server.
 */

export const DOCUMENT_MAX_FILE_BYTES = 25 * 1024 * 1024

/** File extension -> type stored with the file. Browsers often report CSV files wrongly or not at all. */
const DOCUMENT_FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/plain'
}

export const DOCUMENT_ACCEPT_ATTRIBUTE = Object.keys(DOCUMENT_FILE_TYPES).map(ext => `.${ext}`).join(',')

const extensionOf = (fileName: string) =>
  fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : ''

/** The type to store a file with, or null when that kind of file is not allowed. */
export const documentContentType = (fileName: string): string | null =>
  new Map(Object.entries(DOCUMENT_FILE_TYPES)).get(extensionOf(fileName)) ?? null

/** Why this file cannot be uploaded, or null when it can. */
export function validateDocumentFile(file: { name: string; size: number }): string | null {
  if (!documentContentType(file.name)) {
    return `"${file.name}" can't be uploaded. Use a PDF, image (PNG, JPG, GIF), Word, Excel, CSV or text file.`
  }
  if (file.size > DOCUMENT_MAX_FILE_BYTES) return `"${file.name}" is too large. Files can be at most 25 MB.`
  if (file.size === 0) return `"${file.name}" is empty.`
  return null
}

/** documents/<organization>/<uploader>/<random>.<ext>; the database checks this path. */
export const documentFilePath = (organizationId: string, userId: string, fileName: string, random: string) =>
  `documents/${organizationId}/${userId}/${random}.${extensionOf(fileName)}`

/** Files uploaded before CHG-0009 sit directly in documents/. */
export const isLegacyDocumentPath = (filePath: string) => /^documents\/[^/]+$/.test(filePath)
