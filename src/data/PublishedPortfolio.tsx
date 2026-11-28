import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocale } from '../i18n/useLocale'
import { field, PortfolioContext, readAssetIndex, readPublishedRecords, recordObject } from './published'
import type { PortfolioSnapshot } from './published'

const loading: PortfolioSnapshot = { status: 'loading', records: [], images: [], cv: null, profile: null }
const unavailable: PortfolioSnapshot = { ...loading, status: 'unavailable' }

export default function PublishedPortfolio({ children }: { children: ReactNode }) {
  const { locale } = useLocale()
  const [result, setResult] = useState<{ locale: string; snapshot: PortfolioSnapshot }>()
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) { setResult(undefined); setRefresh(value => value + 1) }
    }
    window.addEventListener('pageshow', onRestore)
    return () => window.removeEventListener('pageshow', onRestore)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const init = { signal: controller.signal, cache: 'no-store' as const }
    const timer = setTimeout(() => controller.abort('timeout'), 10_000)
    async function load() {
      try {
        const [content, profile, assets] = await Promise.all([
          fetch(`/api/public/v1/content/${locale}`, init),
          fetch(`/api/public/v1/profile/${locale}`, init),
          fetch(`/api/public/v1/assets/index/${locale}`, init)
            .then(async response => response.ok ? readAssetIndex(await response.json()) : readAssetIndex(null))
            .catch(() => readAssetIndex(null)),
        ])
        if (!content.ok || !profile.ok) throw new Error('Projection unavailable')
        const records = readPublishedRecords(await content.json(), locale)
        const body = recordObject(await profile.json())
        if (body?.schemaVersion !== 1 || body.locale !== locale) throw new Error('Invalid profile projection')
        const data = recordObject(body.data)
        if (!controller.signal.aborted) setResult({ locale, snapshot: { status: 'ready', records, ...assets,
          profile: data ? { id: field(data, 'id'), name: field(data, 'name'), headline: field(data, 'headline'), intro: field(data, 'intro') } : null } })
      } catch {
        if (!controller.signal.aborted || controller.signal.reason === 'timeout') setResult({ locale, snapshot: unavailable })
      } finally {
        clearTimeout(timer)
      }
    }
    void load()
    return () => { clearTimeout(timer); controller.abort() }
  }, [locale, refresh])
  const snapshot = result?.locale === locale ? result.snapshot : loading
  return <PortfolioContext.Provider value={snapshot}>{children}</PortfolioContext.Provider>
}
