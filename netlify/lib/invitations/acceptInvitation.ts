/**
 * CHG-0005: accept an invitation for someone whose account already exists.
 *
 * People who were deleted or deactivated keep their sign-in account, locked
 * by CHG-0004 (listed in public.account_locks). A new invitation can't create
 * a second account for the same email, so this server step:
 *   - no existing account          -> { mode: 'new' }: the page signs them up as before
 *   - an account NOT locked by us  -> refused: "Sign in instead". Nothing changes,
 *                                     so an invitation can't take over an active account
 *   - an account locked by us      -> sets the chosen password, accepts the invitation
 *                                     for that account (profile active again, which
 *                                     unlocks the sign-in), restores the archived name
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export type AcceptResult = { status: number; body: Record<string, unknown> }

export type AcceptDeps = {
  supabase: SupabaseClient
  invitationToken: unknown
  password: unknown
  now?: Date
}

const DELETED_NAME = 'Deleted User'

// Exact, case-insensitive match for PostgREST ilike: escape its wildcards.
const ilikeExact = (value: string) => value.replace(/[\\%_]/g, c => `\\${c}`)

export async function acceptInvitationForExistingAccount(deps: AcceptDeps): Promise<AcceptResult> {
  const { supabase, invitationToken, password } = deps

  if (typeof invitationToken !== 'string' || !/^[A-Za-z0-9-]{16,128}$/.test(invitationToken)) {
    return { status: 400, body: { error: 'Invalid invitation link.' } }
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
    return { status: 400, body: { error: 'Password must be between 6 and 72 characters long.' } }
  }

  const { data: invitation } = await supabase
    .from('user_invitations')
    .select('id, email, role, organization_id, invited_by, expires_at, accepted_at')
    .eq('token', invitationToken)
    .maybeSingle()

  if (!invitation || invitation.accepted_at ||
      new Date(invitation.expires_at).getTime() <= (deps.now ?? new Date()).getTime()) {
    return { status: 400, body: { error: 'Invalid or expired invitation.' } }
  }

  const email = String(invitation.email).trim().toLowerCase()

  // Find an existing sign-in account for this email: current profiles, and the
  // deletion archive (deleted profiles have their email replaced).
  const [{ data: profiles }, { data: archived }] = await Promise.all([
    supabase.from('user_profiles').select('id').ilike('email', ilikeExact(email)),
    supabase.from('deleted_user_profiles').select('deleted_user_id').ilike('email', ilikeExact(email)).is('restored_at', null)
  ])
  const candidateIds = [...new Set([
    ...(profiles || []).map(p => p.id as string),
    ...(archived || []).map(a => a.deleted_user_id as string)
  ])]

  let accountId: string | null = null
  for (const id of candidateIds) {
    const { data } = await supabase.auth.admin.getUserById(id)
    if (data?.user?.email && data.user.email.trim().toLowerCase() === email) {
      accountId = id
      break
    }
  }

  if (!accountId) return { status: 200, body: { mode: 'new' } }

  const { data: lock } = await supabase
    .from('account_locks')
    .select('user_id')
    .eq('user_id', accountId)
    .maybeSingle()
  if (!lock) {
    return {
      status: 409,
      body: { mode: 'existing', error: 'You already have an Adminizer account. Sign in instead.' }
    }
  }

  const { error: passwordError } = await supabase.auth.admin.updateUserById(accountId, { password })
  if (passwordError) {
    console.warn('[accept-invitation] could not set password', accountId, passwordError.message)
    return { status: 400, body: { error: 'That password could not be used. Try a longer one.' } }
  }

  const { error: acceptError } = await supabase.rpc('accept_user_invitation', {
    p_token: invitationToken,
    p_user_id: accountId
  })
  if (acceptError) {
    console.warn('[accept-invitation] accept failed', accountId, acceptError.message)
    return { status: 500, body: { error: 'The invitation could not be accepted. Contact your administrator.' } }
  }

  // Bring back their name from the deletion archive.
  const { data: lastArchive } = await supabase
    .from('deleted_user_profiles')
    .select('id, full_name')
    .eq('deleted_user_id', accountId)
    .is('restored_at', null)
    .order('deleted_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('full_name')
    .eq('id', accountId)
    .maybeSingle()
  if (profile && (!profile.full_name || profile.full_name === DELETED_NAME)) {
    await supabase
      .from('user_profiles')
      .update({ full_name: lastArchive?.full_name && lastArchive.full_name !== DELETED_NAME ? lastArchive.full_name : email })
      .eq('id', accountId)
  }
  if (lastArchive) {
    await supabase
      .from('deleted_user_profiles')
      .update({ restored_at: (deps.now ?? new Date()).toISOString(), restored_by: invitation.invited_by })
      .eq('deleted_user_id', accountId)
      .is('restored_at', null)
  }

  // The profile is active again, so the CHG-0004 rule has unlocked the sign-in.
  // If that rule is missing for any reason, unlock directly.
  const { data: stillLocked } = await supabase
    .from('account_locks')
    .select('user_id')
    .eq('user_id', accountId)
    .maybeSingle()
  if (stillLocked) await supabase.rpc('unlock_sign_in_account', { p_user_id: accountId })

  console.log('[accept-invitation] returning member restored', accountId, 'invitation', invitation.id)
  return { status: 200, body: { mode: 'restored', email } }
}
