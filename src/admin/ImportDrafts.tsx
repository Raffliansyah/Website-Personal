import { StudioConfirmation } from './StudioConfirmation'
import { useStudioConfirmation } from './useStudioConfirmation'
import { useState } from 'react'
import { useLocale } from '../i18n/useLocale'
import { importCmsDraft } from './admin-api'
import { useAdminSession } from './admin-session'

export default function ImportDrafts({ onComplete }: { onComplete: () => void }) {
  const { locale } = useLocale()
  const { csrf } = useAdminSession()
  const confirmation = useStudioConfirmation()
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState('')
  const id = locale === 'id'

  async function importFile(file: File) {
    if (!csrf || running) return
    setRunning(true)
    try {
      if (file.size > 1_000_000) throw new Error(id ? 'Berkas terlalu besar.' : 'File is too large.')
      const manifest = JSON.parse(await file.text())
      if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.entries) || !manifest.entries.length || manifest.entries.length > 500) {
        throw new Error(id ? 'Manifest tidak valid.' : 'Invalid manifest.')
      }
      const entries: unknown[] = manifest.entries
      confirmation.request(id ? 'Impor ' + entries.length + ' draf privat?' : 'Import ' + entries.length + ' private drafts?',
        () => void importEntries(entries, csrf))
    } catch (error) {
      setResult(error instanceof Error ? error.message : '')
    } finally {
      setRunning(false)
    }
  }

  async function importEntries(entries: unknown[], token: string) {
    setRunning(true)
    setProgress({ done: 0, total: entries.length })
    let created = 0
    let skipped = 0
    try {
      for (const entry of entries) {
        if (await importCmsDraft(entry, token) === 'created') created++
        else skipped++
        setProgress({ done: created + skipped, total: entries.length })
      }
      setResult(id ? `${created} dibuat, ${skipped} dilewati.` : `${created} created, ${skipped} skipped.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      setResult(id ? `Berhenti setelah ${created} dibuat dan ${skipped} dilewati. ${message}`
        : `Stopped after ${created} created and ${skipped} skipped. ${message}`)
    } finally {
      setRunning(false)
      if (created) onComplete()
    }
  }

  return <section className="admin-panel admin-import-panel">
    <h2>{id ? 'Impor draf portofolio' : 'Import portfolio drafts'}</h2>
    <label className="admin-field">
      <span>{id ? 'Manifest yang sudah direview' : 'Reviewed manifest'}</span>
      <input accept=".local,.json,application/json" disabled={!csrf || running} type="file" onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void importFile(file)
      }} />
    </label>
    <StudioConfirmation confirmation={confirmation} locale={locale} />
    {running && progress.total > 0 && <progress aria-label={id ? 'Progres impor' : 'Import progress'} value={progress.done} max={progress.total} />}
    <p role="status">{running ? (id ? 'Mengimpor…' : 'Importing…') : result}</p>
  </section>
}
