/**
 * Phase 4 reminder emails, sent through Resend (same key and sender as the
 * invitation emails). Plain, professional HTML plus a text version.
 */
import { describeDays } from './reminderRules.ts'

export interface ReminderEmailRow {
  itemTitle: string
  departmentName: string
  dueDate: string
  daysUntilDue: number
  ownerName: string | null
  backupOwnerName: string | null
  link: string
}

export interface OutgoingEmail {
  to: string
  subject: string
  html: string
  text: string
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export const formatLongDate = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
  })

const layout = (organizationName: string, heading: string, inner: string, footer: string) => `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(heading)}</title></head>
  <body style="margin:0;padding:0;background-color:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f5f5;padding:32px 0;">
      <tr><td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;border:1px solid #e5e7eb;">
          <tr><td style="padding:24px 32px;border-bottom:1px solid #e5e7eb;">
            <p style="margin:0;font-size:13px;color:#6b7280;">${escapeHtml(organizationName)} Â· Adminizer</p>
            <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(heading)}</h1>
          </td></tr>
          <tr><td style="padding:24px 32px;font-size:15px;line-height:1.6;color:#374151;">${inner}</td></tr>
          <tr><td style="padding:16px 32px;background-color:#f9fafb;border-top:1px solid #e5e7eb;border-radius:0 0 8px 8px;font-size:12px;line-height:1.6;color:#6b7280;">${footer}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`

const detailRow = (label: string, value: string) =>
  `<tr><td style="padding:6px 0;width:150px;color:#6b7280;font-size:14px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:6px 0;font-size:14px;color:#111827;">${value}</td></tr>`

const button = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 20px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">${escapeHtml(label)}</a>`

const CADENCE_NOTE =
  'Reminders go out 90, 60, 30, 14 and 7 days before the due date, on the due date, and weekly while overdue. ' +
  'Entering a new due date on the item (for example after renewing it) starts the reminders over.'

/** Reminder to an item's owner or backup owner. */
export function buildReminderEmail(params: {
  to: string
  recipientName: string | null
  recipientRole: 'owner' | 'backup'
  organizationName: string
  row: ReminderEmailRow
  test?: boolean
}): OutgoingEmail {
  const { row, recipientRole, organizationName } = params
  const status = describeDays(row.daysUntilDue)
  const when =
    row.daysUntilDue > 0 ? `is due in ${row.daysUntilDue} day${row.daysUntilDue === 1 ? '' : 's'}`
      : row.daysUntilDue === 0 ? 'is due today'
        : `is ${-row.daysUntilDue} day${row.daysUntilDue === -1 ? '' : 's'} overdue`
  const subject = `${params.test ? '[Test] ' : ''}Reminder: ${row.itemTitle} ${when}`
  const roleText = recipientRole === 'owner' ? 'you own' : 'you are the backup owner for'
  const greeting = params.recipientName ? `Hello ${params.recipientName},` : 'Hello,'
  const intro = params.test
    ? 'This is a test notification sent by an admin to check that reminders reach you. No action is needed.'
    : `This is a reminder that a compliance item ${roleText} ${when}.`

  const inner = `
    <p style="margin:0 0 16px;">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 20px;">${escapeHtml(intro)}</p>
    <table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 24px;">
      ${detailRow('Item', `<strong>${escapeHtml(row.itemTitle)}</strong>`)}
      ${detailRow('Department', escapeHtml(row.departmentName))}
      ${detailRow('Due date', escapeHtml(formatLongDate(row.dueDate)))}
      ${detailRow('Status', escapeHtml(status))}
      ${detailRow('Owner', escapeHtml(row.ownerName || 'Not assigned'))}
      ${detailRow('Backup owner', escapeHtml(row.backupOwnerName || 'Not assigned'))}
    </table>
    <p style="margin:0 0 8px;">${button(row.link, 'Open in Adminizer')}</p>
    <p style="margin:12px 0 0;font-size:12px;color:#6b7280;word-break:break-all;">${escapeHtml(row.link)}</p>`

  const footer = `You received this because ${roleText} this item in ${escapeHtml(organizationName)}. ${escapeHtml(CADENCE_NOTE)}`

  const text = [
    greeting,
    '',
    intro,
    '',
    `Item: ${row.itemTitle}`,
    `Department: ${row.departmentName}`,
    `Due date: ${formatLongDate(row.dueDate)}`,
    `Status: ${status}`,
    `Owner: ${row.ownerName || 'Not assigned'}`,
    `Backup owner: ${row.backupOwnerName || 'Not assigned'}`,
    '',
    `Open in Adminizer: ${row.link}`,
    '',
    CADENCE_NOTE
  ].join('\n')

  return { to: params.to, subject, html: layout(organizationName, subject, inner, footer), text }
}

/** One daily summary for an admin listing the items that became, or are still, overdue. */
export function buildAdminSummaryEmail(params: {
  to: string
  recipientName: string | null
  organizationName: string
  rows: ReminderEmailRow[]
}): OutgoingEmail {
  const { rows, organizationName } = params
  const subject = `Overdue compliance items: ${rows.length} need${rows.length === 1 ? 's' : ''} attention`
  const greeting = params.recipientName ? `Hello ${params.recipientName},` : 'Hello,'
  const intro = 'These compliance items are overdue. Their owners and backup owners have been reminded.'

  const cell = 'padding:8px;border-bottom:1px solid #e5e7eb;font-size:13px;vertical-align:top;'
  const tableRows = rows.map(row => `<tr>
      <td style="${cell}"><a href="${escapeHtml(row.link)}" style="color:#2563eb;">${escapeHtml(row.itemTitle)}</a><br><span style="color:#6b7280;">${escapeHtml(row.departmentName)}</span></td>
      <td style="${cell}">${escapeHtml(formatLongDate(row.dueDate))}<br><span style="color:#b91c1c;">${escapeHtml(describeDays(row.daysUntilDue))}</span></td>
      <td style="${cell}">${escapeHtml(row.ownerName || 'Not assigned')}<br><span style="color:#6b7280;">Backup: ${escapeHtml(row.backupOwnerName || 'Not assigned')}</span></td>
    </tr>`).join('')

  const inner = `
    <p style="margin:0 0 16px;">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 20px;">${escapeHtml(intro)}</p>
    <table cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #e5e7eb;">
      <tr>
        <th align="left" style="padding:8px;font-size:12px;color:#6b7280;border-bottom:1px solid #e5e7eb;">Item</th>
        <th align="left" style="padding:8px;font-size:12px;color:#6b7280;border-bottom:1px solid #e5e7eb;">Was due</th>
        <th align="left" style="padding:8px;font-size:12px;color:#6b7280;border-bottom:1px solid #e5e7eb;">Owner</th>
      </tr>
      ${tableRows}
    </table>`

  const footer = `You received this because you are an admin of ${escapeHtml(organizationName)}. A summary is sent on days when an item becomes overdue, and weekly while it stays overdue.`

  const text = [
    greeting, '', intro, '',
    ...rows.map(row =>
      `- ${row.itemTitle} (${row.departmentName}): was due ${formatLongDate(row.dueDate)}, ${describeDays(row.daysUntilDue)}. ` +
      `Owner: ${row.ownerName || 'Not assigned'}; backup: ${row.backupOwnerName || 'Not assigned'}. ${row.link}`)
  ].join('\n')

  return { to: params.to, subject, html: layout(organizationName, subject, inner, footer), text }
}

/** Sends one email through Resend. Throws with Resend's message on failure. */
export async function sendEmail(email: OutgoingEmail): Promise<string> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) throw new Error('RESEND_API_KEY is not set')

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.NOTIFICATION_FROM_EMAIL || process.env.INVITATION_FROM_EMAIL ||
        'Redemption Flagstaff <noreply@redemptionflagstaff.com>',
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text
    })
  })
  const data = await response.json().catch(() => ({})) as { id?: string; message?: string }
  if (!response.ok) throw new Error(`Resend ${response.status}: ${data.message || 'send failed'}`)
  return data.id || ''
}
