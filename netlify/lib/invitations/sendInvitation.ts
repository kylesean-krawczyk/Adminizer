/**
 * CHG-0003: send an invitation email, for signed-in admins only.
 *
 * The browser sends only the invitation's token and the admin's sign-in
 * token. Everything in the email (address, organization, role, expiry) is
 * read from the database, so the function can't be used to email anyone
 * other than the person the invitation was created for.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildInvitationEmail } from './email.ts'

export type InvitationResult = { status: number; body: Record<string, unknown> }

export type SendInvitationDeps = {
  supabase: SupabaseClient
  authToken: string
  invitationToken: unknown
  resendApiKey: string | undefined
  appUrl: string
  fromAddress: string
  now?: Date
}

const ADMIN_ROLES = ['master_admin', 'admin']

export async function sendInvitationForRequest(deps: SendInvitationDeps): Promise<InvitationResult> {
  const { supabase, authToken, invitationToken } = deps

  if (!authToken) return { status: 401, body: { error: 'Sign in first.' } }

  const { data: userData, error: userError } = await supabase.auth.getUser(authToken)
  if (userError || !userData?.user) {
    return { status: 401, body: { error: 'Your session has expired. Sign in again.' } }
  }

  const { data: caller } = await supabase
    .from('user_profiles')
    .select('id, organization_id, role, is_active, is_super_admin, full_name, email')
    .eq('id', userData.user.id)
    .maybeSingle()
  if (!caller || caller.is_active === false) {
    return { status: 403, body: { error: 'Only admins can send invitations.' } }
  }

  if (typeof invitationToken !== 'string' || !/^[A-Za-z0-9-]{16,128}$/.test(invitationToken)) {
    return { status: 400, body: { error: 'Missing or invalid invitation.' } }
  }

  const { data: invitation } = await supabase
    .from('user_invitations')
    .select('id, email, role, organization_id, token, expires_at, accepted_at')
    .eq('token', invitationToken)
    .maybeSingle()

  const isAdminOfOrg = !!invitation && caller.organization_id === invitation.organization_id && ADMIN_ROLES.includes(caller.role)
  if (!invitation || !(caller.is_super_admin === true || isAdminOfOrg)) {
    // Same answer whether the invitation is missing or belongs to another
    // organization, so the function can't be used to probe for invitations.
    if (!caller.is_super_admin && !ADMIN_ROLES.includes(caller.role)) {
      return { status: 403, body: { error: 'Only admins can send invitations.' } }
    }
    return { status: 404, body: { error: 'Invitation not found.' } }
  }

  if (invitation.accepted_at) return { status: 409, body: { error: 'This invitation was already accepted.' } }
  if (new Date(invitation.expires_at).getTime() <= (deps.now ?? new Date()).getTime()) {
    return { status: 410, body: { error: 'This invitation has expired. Create a new one.' } }
  }

  if (!deps.resendApiKey) {
    return { status: 500, body: { error: 'Email service not configured. Please use the manual invitation link instead.' } }
  }

  const { data: organization } = await supabase
    .from('organizations')
    .select('name')
    .eq('id', invitation.organization_id)
    .maybeSingle()

  const { subject, html } = buildInvitationEmail({
    to: invitation.email,
    token: invitation.token,
    organizationName: organization?.name || '',
    role: invitation.role,
    inviterName: caller.full_name || caller.email || '',
    expiresAt: invitation.expires_at,
    appUrl: deps.appUrl
  })

  const resendResponse = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${deps.resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: deps.fromAddress, to: [invitation.email], subject, html })
  })
  const resendData = (await resendResponse.json().catch(() => ({}))) as Record<string, unknown>

  if (!resendResponse.ok) {
    console.warn('[send-invitation-email] Resend refused the email', resendResponse.status, resendData?.message)
    return { status: 502, body: { error: 'Failed to send email. Please use the manual invitation link instead.' } }
  }

  console.log('[send-invitation-email] invitation', invitation.id, 'emailed by', caller.id)
  return { status: 200, body: { success: true, messageId: resendData.id, message: 'Invitation email sent successfully' } }
}
