import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'

import type { ReactNode } from 'react'

import {
  AdminApiError,
  readCmsDashboard,
} from './admin-api'

import type { CmsDashboard } from './admin-api'

import { CmsDashboardContext } from './cms-dashboard-context'

import type {
  CmsConnectionStatus,
  CmsDashboardContextValue,
} from './cms-dashboard-context'

type DashboardResult = {
  revision: number
  dashboard?: CmsDashboard
  error?: string
  status: CmsConnectionStatus
}

export default function CmsDashboardProvider({
  children,
}: {
  children: ReactNode
}) {
  const [revision, setRevision] = useState(0)

  const [result, setResult] =
    useState<DashboardResult>()

  const refresh = useCallback(() => {
    setRevision(value => value + 1)
  }, [])

  const currentResult =
    result?.revision === revision
      ? result
      : undefined

  useEffect(() => {
    let active = true

    void readCmsDashboard()
      .then(dashboard => {
        if (!active) return

        setResult({
          revision,
          dashboard,
          status: 'connected',
        })
      })
      .catch(reason => {
        if (!active) return

        const sessionExpired =
          reason instanceof AdminApiError &&
          reason.status === 401

        setResult({
          revision,
          status: sessionExpired
            ? 'session-expired'
            : 'disconnected',
          error:
            reason instanceof Error
              ? reason.message
              : 'The CMS API is unavailable.',
        })
      })

    return () => {
      active = false
    }
  }, [revision])

  const value = useMemo<CmsDashboardContextValue>(
    () => ({
      dashboard: currentResult?.dashboard,
      loading: currentResult === undefined,
      error: currentResult?.error ?? '',
      status: currentResult?.status ?? 'checking',
      refresh,
    }),
    [currentResult, refresh],
  )

  return (
    <CmsDashboardContext.Provider value={value}>
      {children}
    </CmsDashboardContext.Provider>
  )
}