/**
 * POST /.netlify/functions/send-invitation-email
 * Authorization: Bearer <the signed-in admin's Supabase access token>
 * Body: { "token": "<the invitation's token>" }
 *
 * Emails an invitation that already exists in the database, to the address
 * it was created for. Only active admins of the invitation's organization,
 * or super admins, may call it (CHG-0003).
 */
import { sendInvitationForRequest } from '../lib/invitations/sendInvitation.ts'
import { normalizeAppUrl } from '../lib/invitations/email.ts'
import { getServiceClient, json } from '../lib/compliance/server.ts'

export default async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' })

  let body: { token?: unknown }
  try {
    body = await request.json()
  } catch {
    return json(400, { error: 'Invalid JSON body' })
  }

  let supabase
  try {
    supabase = getServiceClient()
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : 'Server not configured' })
  }

  const result = await sendInvitationForRequest({
    supabase,
    authToken: (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''),
    invitationToken: body?.token,
    resendApiKey: process.env.RESEND_API_KEY,
    appUrl: normalizeAppUrl(process.env.APP_URL || process.env.URL || process.env.DEPLOY_PRIME_URL),
    fromAddress: process.env.INVITATION_FROM_EMAIL || 'Redemption Flagstaff <noreply@redemptionflagstaff.com>'
  })
  return json(result.status, result.body)
}
