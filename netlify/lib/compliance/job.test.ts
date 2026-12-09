/**
 * Automated tests for the Phase 4 daily job, with the database and Resend
 * simulated in memory. Run: npm run test:reminders
 *
 * The fake database applies the same exactly-once rule as the real
 * claim_compliance_notification() (which has its own database tests).
 */
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runComplianceNotifications } from './job.ts'

type Row = Record<string, unknown>

const ORG = 'org-1'
const NOW = new Date('2027-03-16T15:00:00Z') // Mar 16 in Arizona: one day after Mar 15

let tables: Record<string, Row[]>
let emails: Array<{ to: string; subject: string; text: string }>
let resendFails: boolean

function fakeDatabase(): SupabaseClient {
  const builder = (table: string) => {
    let op: 'select' | 'update' | 'insert' = 'select'
    let values: Row = {}
    const filters: Array<(row: Row) => boolean> = []
    const api: Record<string, unknown> = {
      select: () => api,
      eq: (col: string, v: unknown) => { filters.push(r => r[col] === v); return api },
      in: (col: string, vs: unknown[]) => { filters.push(r => vs.includes(r[col])); return api },
      lt: () => { filters.push(() => false); return api }, // no stale 'sending' rows in these tests
      not: (col: string) => { filters.push(r => r[col] != null); return api },
      or: () => { filters.push(r => r.expiration_date != null || r.next_due_date != null); return api },
      update: (v: Row) => { op = 'update'; values = v; return api },
      insert: (v: Row) => { op = 'insert'; values = v; return api },
      then: (resolve: (result: { data: unknown; error: null }) => void) => {
        const rows = (tables[table] ||= [])
        if (op === 'insert') {
          rows.push({ ...values })
          return resolve({ data: null, error: null })
        }
        const matched = rows.filter(r => filters.every(f => f(r)))
        if (op === 'update') matched.forEach(r => Object.assign(r, values))
        return resolve({ data: matched, error: null })
      }
    }
    return api
  }

  return {
    from: builder,
    rpc: async (_name: string, a: Row) => {
      const log = (tables.notification_log ||= [])
      const same = (r: Row) => r.item_id === a.p_item_id && r.recipient_id === a.p_recipient_id &&
        r.interval_key === a.p_interval_key && r.channel === a.p_channel && r.due_date === a.p_due_date
      const blocking = (r: Row) => r.status === 'sending' || r.status === 'sent' || (a.p_dry_run && r.status === 'dry_run')
      if (log.some(r => same(r) && blocking(r))) return { data: null, error: null }
      const id = `log-${log.length + 1}`
      log.push({ id, item_id: a.p_item_id, recipient_id: a.p_recipient_id, interval_key: a.p_interval_key,
        channel: a.p_channel, due_date: a.p_due_date, status: a.p_dry_run ? 'dry_run' : 'sending' })
      return { data: id, error: null }
    }
  } as unknown as SupabaseClient
}

const person = (id: string, role = 'user') => ({
  id, organization_id: ORG, email: `${id}@example.org`, full_name: id.replace(/^\w/, c => c.toUpperCase()), role, is_active: true, is_super_admin: false
})
const item = (id: string, expiration_date: string, extra: Row = {}) => ({
  id, organization_id: ORG, title: `Item ${id}`, department_id: 'legal', expiration_date, next_due_date: null,
  does_not_expire: false, admin_only: false, owner_user_id: 'owner', backup_owner_user_id: 'backup', ...extra
})

beforeEach(() => {
  emails = []
  resendFails = false
  tables = {
    compliance_items: [
      item('overdue-a', '2027-03-15'),           // 1 day overdue -> overdue_1
      item('overdue-b', '2027-03-08'),           // 8 days overdue -> overdue_8
      item('soon', '2027-04-15'),                // 30 days -> d30 (owner only)
      item('later', '2028-01-01'),               // > 90 days -> nothing
      item('no-date', null as unknown as string) // no date -> nothing
    ],
    user_profiles: [person('owner'), person('backup'), person('admin', 'admin'), person('admin2', 'master_admin')],
    user_department_access: [
      { user_id: 'owner', organization_id: ORG, department_id: 'legal' },
      { user_id: 'backup', organization_id: ORG, department_id: 'legal' }
    ],
    department_section_assignments: [{ organization_id: ORG, department_id: 'legal', custom_name: 'Elder Board' }],
    organizations: [{ id: ORG, name: 'Test Church' }],
    notification_log: [],
    user_notifications: []
  }
  process.env.RESEND_API_KEY = 'test-key-not-real'
  process.env.APP_URL = 'https://admin.example.org'
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body)
    if (resendFails) return new Response(JSON.stringify({ message: 'Resend is down' }), { status: 500 })
    emails.push({ to: body.to[0], subject: body.subject, text: body.text })
    return new Response(JSON.stringify({ id: `email-${emails.length}` }), { status: 200 })
  }) as typeof fetch
})

test('practice mode sends nothing and lists what would go out', async () => {
  const result = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: true, now: NOW })
  assert.equal(emails.length, 0)
  assert.equal(tables.user_notifications.length, 0)
  assert.ok(result.dryRun)
  assert.ok(result.wouldSend.length > 0)
  assert.ok(tables.notification_log.every(r => r.status === 'dry_run'))
  // A second practice run the same day lists nothing new
  const again = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: true, now: NOW })
  assert.equal(again.wouldSend.length, 0)
})

test('a real run emails owners, escalates overdue items to backup owners, and sends each admin one summary', async () => {
  const result = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  assert.equal(result.failed, 0, result.errors.join('; '))

  const to = (who: string) => emails.filter(e => e.to === `${who}@example.org`)
  assert.equal(to('owner').length, 3)   // overdue-a, overdue-b, soon
  assert.equal(to('backup').length, 2)  // only the two overdue items
  assert.equal(to('admin').length, 1)   // one summary...
  assert.equal(to('admin2').length, 1)
  assert.match(to('admin')[0].subject, /Overdue compliance items: 2/) // ...listing both overdue items
  assert.match(to('admin')[0].text, /Item overdue-a/)
  assert.match(to('admin')[0].text, /Item overdue-b/)

  const soon = to('owner').find(e => e.subject.includes('Item soon'))!
  assert.match(soon.subject, /is due in 30 days/)
  assert.match(soon.text, /Department: Elder Board/)
  assert.match(soon.text, /Backup owner: Backup/)
  assert.match(soon.text, /https:\/\/admin\.example\.org\/compliance\/soon/)

  assert.equal(tables.user_notifications.length, 5) // owner x3, backup x2
  assert.ok(tables.notification_log.every(r => r.status === 'sent'))
})

test('running the job twice the same day sends nothing new', async () => {
  await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  const sentBefore = emails.length
  const second = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  assert.equal(emails.length, sentBefore)
  assert.equal(second.sent, 0)
  assert.equal(second.alreadySent, second.planned)
})

test('a failed email is marked failed and retried on the next run', async () => {
  resendFails = true
  const first = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  assert.ok(first.failed > 0)
  assert.ok(tables.notification_log.some(r => r.status === 'failed'))
  resendFails = false
  const retry = await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  assert.ok(retry.sent > 0)
  assert.equal(retry.failed, 0)
})

test('changing a due date resets the cadence', async () => {
  await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  const before = emails.length
  const soon = tables.compliance_items.find(i => i.id === 'soon')!
  soon.expiration_date = '2027-04-15'
  await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  assert.equal(emails.length, before, 'same date: nothing new')
  soon.expiration_date = '2027-04-14' // 29 days out: a new due date, so d30 is due again
  await runComplianceNotifications({ supabase: fakeDatabase(), dryRun: false, now: NOW })
  const newOnes = emails.slice(before)
  assert.deepEqual(newOnes.map(e => e.to), ['owner@example.org'])
  assert.match(newOnes[0].subject, /Item soon is due in 29 days/)
})
