import { createContext, useContext } from 'react'

export type SessionState = 'checking' | 'anonymous' | 'mfa' | 'authenticated' | 'unavailable'
export type AdminSessionContextValue = Readonly<{
  state: SessionState
  csrf?: string
  message?: string
  refresh: () => void
}>

export const AdminSessionContext = createContext<AdminSessionContextValue | null>(null)

export function useAdminSession() {
  const context = useContext(AdminSessionContext)
  if (!context) throw new Error('useAdminSession requires AdminApp')
  return context
}
