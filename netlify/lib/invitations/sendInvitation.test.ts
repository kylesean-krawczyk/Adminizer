/**
 * CHG-0003: automated tests for the invitation email function, with the
 * database, sign-in and Resend simulated. Run: npm run test:reminders
 */
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendInvitationForRequest } from './sendInvitation.ts'

type Row = Record<string, unknown>

const NOW = new Date('2026-12-09T17:00:00Z')
const INVITE_TOKEN = 'a'.repeat(64)

let tables: Record<string, Row[]>
let sessions: Record<string, string> // sign-in token -> user id
let emails: Array<{ to: string[]; subject: string; html: string }>
let resendFails: boolean
const realFetch = globalThis.fetch

function fakeDatabase(): SupabaseClient {
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = []
    const api = {
      select: () => api,
      eq: (col: string, v: unknown) => { filters.push(r => r[col] === v); return api },
      maybeSingle: async () => ({ data: (tables[table] || []).find(r => filters.every(f => f(r))) ?? null, error: null })
    }
    return api
  }
  return {
    from,
    auth: {
      getUser: async (token: string) =>
        sessions[token]
          ? { data: { user: { id: sessions[token] } }, error: null }
          : { data: { user: null }, error: { message: 'invalid JWT' } }
    }
  } as unknown as SupabaseClient
}

const profile = (id: string, organization_id: string, role: string, extra: Row = {}) => ({
  id, organization_id, role, is_active: true, is_super_admin: false, full_name: `${id} name`, email: `${id}@example.org`, ...extra
})

beforeEach(() => {
  emails = []
  resendFails = false
  sessions = { 'admin-session': 'admin', 'member-session': 'member', 'other-admin-session': 'other-admin',
    'super-session': 'super', 'inactive-session': 'inactive' }
  tables = {
    user_profiles: [
      profile('admin', 'org-1', 'admin'),
      profile('member', 'org-1', 'user'),
      profile('other-admin', 'org-2', 'master_admin'),
      profile('super', 'org-2', 'user', { is_super_admin: true }),
      profile('inactive', 'org-1', 'admin', { is_active: false })
    ],
    organizations: [{ id: 'org-1', name: 'Redemption Flagstaff' }],
    user_invitations: [{
      id: 'inv-1', email: 'invitee@example.org', role: 'user', organization_id: 'org-1', token: INVITE_TOKEN,
      expires_at: '2026-12-16T17:00:00Z', accepted_at: null
    }]
  }
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    if (resendFails) return new Response(JSON.stringify({ message: 'rejected' }), { status: 422 })
    emails.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ id: 'msg-1' }), { status: 200 })
  }) as typeof fetch
})

afterEach(() => { globalThis.fetch = realFetch })

const call = (authToken: string, invitationToken: unknown = INVITE_TOKEN) =>
  sendInvitationForRequest({
    supabase: fakeDatabase(), authToken, invitationToken, resendApiKey: 'test-key',
    appUrl: 'https://dev.example.org', fromAddress: 'Test <noreply@example.org>', now: NOW
  })

test('refuses a request with no sign-in', async () => {
  const r = await call('')
  assert.equal(r.status, 401)
  assert.equal(emails.length, 0)
})

test('refuses an invalid or expired sign-in', async () => {
  const r = await call('made-up-session')
  assert.equal(r.status, 401)
  assert.equal(emails.length, 0)
})

test('refuses a signed-in member who is not an admin', async () => {
  const r = await call('member-session')
  assert.equal(r.status, 403)
  assert.equal(emails.length, 0)
})

test('refuses an inactive admin', async () => {
  const r = await call('inactive-session')
  assert.equal(r.status, 403)
  assert.equal(emails.length, 0)
})

test("refuses an admin of another organization, without revealing the invitation exists", async () => {
  const r = await call('other-admin-session')
  assert.equal(r.status, 404)
  assert.equal(emails.length, 0)
})

test('refuses an unknown or malformed invitation token', async () => {
  assert.equal((await call('admin-session', 'b'.repeat(64))).status, 404)
  assert.equal((await call('admin-session', '<script>')).status, 400)
  assert.equal((await call('admin-session', null)).status, 400)
  assert.equal(emails.length, 0)
})

test('refuses an accepted invitation', async () => {
  tables.user_invitations[0].accepted_at = '2026-12-08T00:00:00Z'
  assert.equal((await call('admin-session')).status, 409)
  assert.equal(emails.length, 0)
})

test('refuses an expired invitation', async () => {
  tables.user_invitations[0].expires_at = '2026-12-09T16:59:59Z'
  assert.equal((await call('admin-session')).status, 410)
  assert.equal(emails.length, 0)
})

test('an admin of the organization sends the email to the invited address only', async () => {
  const r = await call('admin-session')
  assert.equal(r.status, 200)
  assert.equal(emails.length, 1)
  assert.deepEqual(emails[0].to, ['invitee@example.org'])
  assert.equal(emails[0].subject, "You're invited to join Redemption Flagstaff")
  assert.match(emails[0].html, new RegExp(`https://dev\\.example\\.org/invite/${INVITE_TOKEN}`))
  assert.match(emails[0].html, /admin name/)
})

test('a super admin may send for any organization', async () => {
  const r = await call('super-session')
  assert.equal(r.status, 200)
  assert.deepEqual(emails[0].to, ['invitee@example.org'])
})

test('names and roles from the database are escaped in the email', async () => {
  tables.user_profiles[0].full_name = '<img src=x>'
  await call('admin-session')
  assert.doesNotMatch(emails[0].html, /<img src=x>/)
  assert.match(emails[0].html, /&lt;img src=x&gt;/)
})

test('a Resend failure is reported without its details', async () => {
  resendFails = true
  const r = await call('admin-session')
  assert.equal(r.status, 502)
  assert.equal(r.body.details, undefined)
})
