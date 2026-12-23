/** Automated tests for the Document Center upload rules (CHG-0009). Run: npm run test:documents */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DOCUMENT_ACCEPT_ATTRIBUTE, DOCUMENT_MAX_FILE_BYTES, documentContentType, documentFilePath, isLegacyDocumentPath, validateDocumentFile
} from '../src/utils/documentFiles.ts'

test('allows office files, images, CSV and text, whatever the letter case', () => {
  for (const name of ['a.pdf', 'a.PDF', 'b.docx', 'c.csv', 'd.jpeg', 'e.txt']) assert.equal(validateDocumentFile({ name, size: 10 }), null, name)
})

test('refuses web pages, scripts, programs and files with no extension', () => {
  for (const name of ['a.html', 'a.svg', 'a.pdf.exe', 'a.js', 'pdf', 'constructor', 'a.constructor']) {
    assert.match(validateDocumentFile({ name, size: 10 }) ?? '', /can't be uploaded/, name)
  }
})

test('refuses files over 25 MB and empty files', () => {
  assert.equal(validateDocumentFile({ name: 'a.pdf', size: DOCUMENT_MAX_FILE_BYTES }), null)
  assert.match(validateDocumentFile({ name: 'a.pdf', size: DOCUMENT_MAX_FILE_BYTES + 1 }) ?? '', /too large/)
  assert.match(validateDocumentFile({ name: 'a.pdf', size: 0 }) ?? '', /empty/)
})

test('the bucket accepts every type the app sends, with the same size limit', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261222130000_document_center_hardening.sql', import.meta.url), 'utf8')
  for (const ext of DOCUMENT_ACCEPT_ATTRIBUTE.split(',')) assert.ok(sql.includes(`'${documentContentType(`x${ext}`)}'`), ext)
  assert.ok(sql.includes(`file_size_limit = ${DOCUMENT_MAX_FILE_BYTES}`))
})

test('new files go in the uploader’s own folder; old paths are recognized', () => {
  const path = documentFilePath('org', 'user', 'My File.PDF', 'abc')
  assert.equal(path, 'documents/org/user/abc.pdf')
  assert.equal(isLegacyDocumentPath(path), false)
  assert.equal(isLegacyDocumentPath('documents/123-x.pdf'), true)
})
