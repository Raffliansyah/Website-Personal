import { createContext, useContext } from 'react'
import type { CmsDashboard } from './admin-api'

export type CmsConnectionStatus =
  | 'checking'
  | 'connected'
  | 'disconnected'
  | 'session-expired'

export type CmsDashboardContextValue = Readonly<{
  dashboard?: CmsDashboard
  loading: boolean
  error: string
  status: CmsConnectionStatus
  refresh: () => void
}>

export const CmsDashboardContext =
  createContext<CmsDashboardContextValue | null>(null)

export function useCmsDashboard() {
  const context = useContext(CmsDashboardContext)

  if (!context) {
    throw new Error(
      'useCmsDashboard must be used within CmsDashboardProvider',
    )
  }

  return context
}