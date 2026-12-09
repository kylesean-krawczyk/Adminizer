/**
 * Phase 4 (CHG-0002): daily expiration reminders.
 *
 * Netlify runs this every day at 14:00 UTC = 07:00 in Arizona (no daylight
 * saving), on the published deploy of each site, against that site's
 * database. Practice mode (COMPLIANCE_NOTIFICATIONS_DRY_RUN) is on unless set
 * to "false". The run's result is written to the function log in Netlify.
 */
import type { Config } from '@netlify/functions'
import { runComplianceNotifications } from '../lib/compliance/job.ts'
import { getServiceClient, isDryRun, json } from '../lib/compliance/server.ts'

export default async () => {
  try {
    const result = await runComplianceNotifications({ supabase: getServiceClient(), dryRun: isDryRun() })
    console.log('[compliance-notifications]', JSON.stringify(result))
    return json(200, result)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[compliance-notifications] failed:', message)
    return json(500, { error: message })
  }
}

export const config: Config = {
  schedule: '0 14 * * *'
}
