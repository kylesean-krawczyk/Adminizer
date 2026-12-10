import React from 'react'
import { useAuth } from '../../contexts/DemoAuthContext'
import LoginForm from './LoginForm'
import AccountAccessGate from './AccountAccessGate'

interface AuthGuardProps {
  children: React.ReactNode
}

const AuthGuard: React.FC<AuthGuardProps> = ({ children }) => {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return <LoginForm />
  }

  // key: re-check when a different person signs in
  return <AccountAccessGate key={user.id}>{children}</AccountAccessGate>
}

export default AuthGuard
