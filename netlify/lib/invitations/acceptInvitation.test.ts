/**
 * CHG-0005: automated tests for accepting an invitation when an account
 * already exists, with the database and Supabase's sign-in service simulated.
 * Run: npm run test:invitations
 */
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { acceptInvitationForExistingAccount } from './acceptInvitation.ts'

type Row = Record<string, unknown>

const NOW = new Date('2026-12-17T17:00:00Z')
const TOKEN = 'b'.repeat(64)
const RETURNING = 'user-returning'
const ACTIVE = 'user-active'

let tables: Record<string, Row[]>
let authUsers: Record<string, { email: string; password?: string; banned: boolean }>
let rpcCalls: string[]

function fakeDatabase(): SupabaseClient {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = []
    let update: Row | null = null
    const rows = () => (tables[table] ||= [])
    const matched = () => rows().filter(r => filters.every(f => f(r)))
    const api: Record<string, unknown> = {
      select: () => api,
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return api },
      is: (c: string, v: unknown) => { filters.push(r => (r[c] ?? null) === v); return api },
      ilike: (c: string, pattern: string) => {
        const plain = pattern.replace(/\\(.)/g, '$1').toLowerCase()
        filters.push(r => String(r[c] ?? '').toLowerCase() === plain)
        return api
      },
      order: () => api,
      limit: () => api,
      update: (v: Row) => { update = v; return api },
      maybeSingle: async () => ({ data: matched()[0] ?? null, error: null }),
      then: (resolve: (x: { data: unknown; error: null }) => void) => {
        const m = matched()
        if (update) m.forEach(r => Object.assign(r, update))
        resolve({ data: m, error: null })
      }
    }
    return api
  }

  return {
    from,
    auth: {
      admin: {
        getUserById: async (id: string) =>
          authUsers[id] ? { data: { user: { id, email: authUsers[id].email } }, error: null } : { data: { user: null }, error: { message: 'not found' } },
        updateUserById: async (id: string, attrs: { password: string }) => {
          authUsers[id].password = attrs.password
          return { data: {}, error: null }
        }
      }
    },
    rpc: async (name: string, args: Row) => {
      rpcCalls.push(name)
      if (name === 'accept_user_invitation') {
        // Simulates the real step plus the CHG-0004 unlock rule.
        const inv = tables.user_invitations.find(i => i.token === args.p_token)!
        const profile = tables.user_profiles.find(p => p.id === args.p_user_id)!
        Object.assign(profile, { email: authUsers[profile.id as string].email, organization_id: inv.organization_id,
          role: inv.role, is_active: true })
        inv.accepted_at = NOW.toISOString()
        tables.account_locks = tables.account_locks.filter(l => l.user_id !== args.p_user_id)
        authUsers[args.p_user_id as string].banned = false
      }
      return { data: null, error: null }
    }
  } as unknown as SupabaseClient
}

const invitation = (email: string, extra: Row = {}) => ({
  id: 'inv-1', email, role: 'user', organization_id: 'org-1', invited_by: 'admin-1', token: TOKEN,
  expires_at: '2026-12-24T17:00:00Z', accepted_at: null, ...extra
})

beforeEach(() => {
  rpcCalls = []
  authUsers = {
    [RETURNING]: { email: 'returning_member@example.org', banned: true },
    [ACTIVE]: { email: 'active@example.org', password: 'old-password', banned: false }
  }
  tables = {
    user_invitations: [invitation('Returning_Member@example.org')],
    user_profiles: [
      { id: RETURNING, email: 'deleted+x@deleted.adminizer.local', full_name: 'Deleted User', organization_id: null, role: 'user', is_active: false },
      { id: ACTIVE, email: 'active@example.org', full_name: 'Active Person', organization_id: 'org-1', role: 'user', is_active: true }
    ],
    deleted_user_profiles: [
      { id: 'arch-1', deleted_user_id: RETURNING, email: 'returning_member@example.org', full_name: 'Pat Returning', deleted_at: '2026-12-09', restored_at: null }
    ],
    account_locks: [{ user_id: RETURNING }]
  }
})

const accept = (token: unknown = TOKEN, password: unknown = 'a-new-password') =>
  acceptInvitationForExistingAccount({ supabase: fakeDatabase(), invitationToken: token, password, now: NOW })

test('a removed person is brought back: password set, joined, unlocked, name restored', async () => {
  const r = await accept()
  assert.equal(r.status, 200)
  assert.equal(r.body.mode, 'restored')
  assert.equal(authUsers[RETURNING].password, 'a-new-password')
  assert.equal(authUsers[RETURNING].banned, false)
  const p = tables.user_profiles.find(x => x.id === RETURNING)!
  assert.equal(p.is_active, true)
  assert.equal(p.organization_id, 'org-1')
  assert.equal(p.email, 'returning_member@example.org')
  assert.equal(p.full_name, 'Pat Returning')
  assert.equal(tables.deleted_user_profiles[0].restored_by, 'admin-1')
  assert.ok(tables.deleted_user_profiles[0].restored_at)
})

test('an email with underscores or capitals is matched exactly, not as a pattern', async () => {
  tables.deleted_user_profiles.push({ id: 'arch-2', deleted_user_id: 'someone-else', email: 'returningXmember@example.org', restored_at: null })
  const r = await accept()
  assert.equal(r.body.mode, 'restored')
})

test('a brand-new person gets "new" and nothing changes', async () => {
  tables.user_invitations = [invitation('newcomer@example.org')]
  const r = await accept()
  assert.equal(r.status, 200)
  assert.equal(r.body.mode, 'new')
  assert.deepEqual(rpcCalls, [])
})

test('an active account is never touched: "sign in instead"', async () => {
  tables.user_invitations = [invitation('active@example.org')]
  const r = await accept()
  assert.equal(r.status, 409)
  assert.match(String(r.body.error), /Sign in instead/)
  assert.equal(authUsers[ACTIVE].password, 'old-password')
  assert.deepEqual(rpcCalls, [])
})

test('an archive entry whose sign-in email differs is ignored', async () => {
  authUsers[RETURNING].email = 'changed@example.org'
  const r = await accept()
  assert.equal(r.body.mode, 'new')
  assert.equal(authUsers[RETURNING].password, undefined)
})

test('an unknown, used or expired invitation is refused without changes', async () => {
  assert.equal((await accept('c'.repeat(64))).status, 400)
  tables.user_invitations[0].accepted_at = '2026-12-16T00:00:00Z'
  assert.equal((await accept()).status, 400)
  tables.user_invitations[0].accepted_at = null
  tables.user_invitations[0].expires_at = '2026-12-17T16:59:59Z'
  assert.equal((await accept()).status, 400)
  assert.equal(authUsers[RETURNING].password, undefined)
  assert.deepEqual(rpcCalls, [])
})

test('a malformed link or a bad password is refused', async () => {
  assert.equal((await accept('<script>')).status, 400)
  assert.equal((await accept(TOKEN, '123')).status, 400)
  assert.equal((await accept(TOKEN, 42)).status, 400)
  assert.equal(authUsers[RETURNING].password, undefined)
})

test('if the unlock rule did not run, the account is unlocked directly', async () => {
  const db = fakeDatabase()
  const realRpc = db.rpc.bind(db)
  ;(db as unknown as { rpc: unknown }).rpc = async (name: string, args: Row) => {
    const res = await realRpc(name as never, args as never)
    if (name === 'accept_user_invitation') tables.account_locks.push({ user_id: RETURNING }) // rule missing
    return res
  }
  const r = await acceptInvitationForExistingAccount({ supabase: db, invitationToken: TOKEN, password: 'a-new-password', now: NOW })
  assert.equal(r.body.mode, 'restored')
  assert.ok(rpcCalls.includes('unlock_sign_in_account'))
})
