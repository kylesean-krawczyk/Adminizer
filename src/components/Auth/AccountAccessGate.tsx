import React, { useCallback, useEffect, useState } from 'react'
import { ShieldOff, Building } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { isDemoMode } from '../../lib/demo'
import { useAuth } from '../../contexts/DemoAuthContext'

/**
 * CHG-0004: after sign-in, check the person's Adminizer profile before
 * showing the app.
 * - Inactive (deleted or deactivated): "access removed" screen, sign out only.
 * - No organization and not a super admin: "ask for an invitation" screen.
 * The database enforces the same rules (sign-in lock, organization setup for
 * super admins only); this screen keeps people out of a half-working app.
 */
type AccessState = 'checking' | 'allowed' | 'removed' | 'no-organization'

const AccountAccessGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, signOut } = useAuth()
  const [state, setState] = useState<AccessState>(isDemoMode ? 'allowed' : 'checking')

  const check = useCallback(async () => {
    if (isDemoMode || !user?.id) return
    const { data, error } = await supabase
      .from('user_profiles')
      .select('is_active, organization_id, is_super_admin')
      .eq('id', user.id)
      .maybeSingle()

    if (error || !data) {
      // Profile not readable yet (e.g. just created): fall back to the app's
      // own profile recovery. The database still refuses anything not allowed.
      setState('allowed')
      return
    }
    if (data.is_active === false) setState('removed')
    else if (!data.organization_id && !data.is_super_admin) setState('no-organization')
    else setState('allowed')
  }, [user?.id])

  useEffect(() => {
    check()
  }, [check])

  if (state === 'allowed') return <>{children}</>

  if (state === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    )
  }

  const removed = state === 'removed'
  const Icon = removed ? ShieldOff : Building

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 py-12 px-4">
      <div className="max-w-md w-full bg-white rounded-lg shadow p-8 text-center">
        <div className={`mx-auto h-16 w-16 flex items-center justify-center rounded-full ${removed ? 'bg-red-100' : 'bg-blue-100'}`}>
          <Icon className={`h-8 w-8 ${removed ? 'text-red-600' : 'text-blue-600'}`} />
        </div>
        <h2 className="mt-6 text-2xl font-bold text-gray-900">
          {removed ? 'Your access has been removed' : "You're not part of an organization yet"}
        </h2>
        <p className="mt-3 text-sm text-gray-600">
          {removed
            ? 'Your Adminizer account is no longer active. Contact your administrator if you think this is a mistake.'
            : 'Ask your administrator to send you an invitation. Open the link in that email to join your organization.'}
        </p>
        <button
          type="button"
          onClick={() => signOut()}
          className="mt-6 w-full py-3 px-4 text-sm font-medium rounded-lg text-white bg-blue-600 hover:bg-blue-700"
        >
          Sign out
        </button>
      </div>
    </div>
  )
}

export default AccountAccessGate
