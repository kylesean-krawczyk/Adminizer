/**
 * POST /.netlify/functions/accept-invitation
 * Body: { "token": "<invitation token>", "password": "<chosen password>" }
 *
 * CHG-0005: lets a person who was removed (their sign-in locked by CHG-0004)
 * accept a new invitation. Answers { mode: 'new' } when no account exists yet,
 * so the invitation page creates one as before.
 */
import { acceptInvitationForExistingAccount } from '../lib/invitations/acceptInvitation.ts'
import { getServiceClient, json } from '../lib/compliance/server.ts'

export default async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' })

  let body: { token?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return json(400, { error: 'Invalid request' })
  }

  let supabase
  try {
    supabase = getServiceClient()
  } catch (err) {
    return json(500, { error: err instanceof Error ? err.message : 'Server not configured' })
  }

  const result = await acceptInvitationForExistingAccount({
    supabase,
    invitationToken: body?.token,
    password: body?.password
  })
  return json(result.status, result.body)
}
