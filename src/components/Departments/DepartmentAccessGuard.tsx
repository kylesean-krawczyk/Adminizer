import { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Lock } from 'lucide-react'
import { useVertical } from '../../contexts/VerticalContext'
import { findDepartmentIdForPath } from '../../utils/departmentAccess'

interface DepartmentAccessGuardProps {
  children: ReactNode
}

/**
 * Blocks department and operations pages the signed-in user was not granted,
 * including when the URL is typed directly. Admins always pass.
 * Department data itself is protected by row level security; this guard keeps
 * the page (and its built-in tool links) from rendering.
 */
const DepartmentAccessGuard = ({ children }: DepartmentAccessGuardProps) => {
  const location = useLocation()
  const navigate = useNavigate()
  const { vertical, canAccessDepartment, departmentAccessRestricted } = useVertical()

  if (!departmentAccessRestricted) {
    return <>{children}</>
  }

  const departmentId = findDepartmentIdForPath(vertical, location.pathname)
  if (!departmentId || canAccessDepartment(departmentId)) {
    return <>{children}</>
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4">
        <button
          onClick={() => navigate('/')}
          className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          aria-label="Back to dashboard"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
      </div>
      <div className="bg-white rounded-lg shadow p-6">
        <div className="text-center py-8">
          <Lock className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Access Restricted</h3>
          <p className="text-gray-600">
            You don't have access to this area. Contact your administrator if you need it.
          </p>
        </div>
      </div>
    </div>
  )
}

export default DepartmentAccessGuard
