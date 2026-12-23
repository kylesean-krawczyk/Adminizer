/** Automated tests for the audit log text (CHG-0009). Run: npm run test:audit-log */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AUDIT_ACTION_GROUPS, AUDIT_ACTION_LABELS, auditActionsInGroup, auditDateRange, auditDetailLines } from '../src/utils/auditLog.ts'

const name = (id: string) => ({ legal: 'Legal & Compliance' })[id] ?? id

test('every action the database writes has a label, and the other way round', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261222120000_audit_log.sql', import.meta.url), 'utf8')
  const written = new Set([...sql.matchAll(/'((?:compliance_document|document|tool_resource|compliance_item|tool|department_access|user)\.[a-z_]+)'/g)].map(m => m[1]))
  assert.deepEqual([...written].sort(), Object.keys(AUDIT_ACTION_LABELS).sort())
})

test('each action is in exactly one filter group', () => {
  const grouped = AUDIT_ACTION_GROUPS.flatMap(g => auditActionsInGroup(g.value))
  assert.deepEqual(grouped.sort(), Object.keys(AUDIT_ACTION_LABELS).sort())
})

test('shows only what changed', () => {
  assert.deepEqual(
    auditDetailLines({
      action: 'compliance_item.owners_changed',
      details: { department_id: 'legal', old_owner: null, new_owner: 'Pat', old_backup_owner: 'Sam', new_backup_owner: 'Sam' }
    }, name),
    ['Owner: none → Pat', 'Department: Legal & Compliance']
  )
})

test('dates, roles and yes/no values read plainly', () => {
  assert.deepEqual(
    auditDetailLines({
      action: 'compliance_item.dates_changed',
      details: { old_expiration_date: '2027-01-05', new_expiration_date: null, old_does_not_expire: false, new_does_not_expire: true }
    }, name),
    ['Expiration date: 2027-01-05 → none', 'Does not expire: no → yes']
  )
  assert.deepEqual(auditDetailLines({ action: 'user.role_changed', details: { old_role: 'user', new_role: 'admin' } }, name), ['Role: User → Admin'])
})

test('the date range includes the whole last day', () => {
  const { start, end } = auditDateRange('2026-12-01', '2026-12-01')
  assert.equal(new Date(end!).getTime() - new Date(start!).getTime(), 24 * 60 * 60 * 1000)
  assert.deepEqual(auditDateRange('', ''), { start: null, end: null })
})
