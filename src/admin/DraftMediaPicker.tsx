import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { requestAssets, readCmsContent } from './admin-api'
import type { CmsRecord } from './admin-api'
import StudioDialog from './StudioDialog'

const slots = {
  profile: [['profile_photo', 'Profile photo', 'Foto profil']],
  project: [['project_thumbnail', 'Project cover', 'Sampul proyek'], ['project_gallery', 'Project gallery', 'Galeri proyek']],
  certification: [['certificate_image', 'Certificate image', 'Gambar sertifikat']],
} as const

type ImageOption = { id: string; name: string; permission: string; state: string }
type ImagePage = { items: ImageOption[]; total: number }

export default function DraftMediaPicker({ kind, id, lock, csrf, locale, close, onApplied }: {
  kind: keyof typeof slots
  id: string
  lock: number
  csrf: string
  locale: 'en' | 'id'
  close: () => void
  onApplied: (record?: CmsRecord) => void
}) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<ImagePage>()
  const [asset, setAsset] = useState<ImageOption>()
  const [role, setRole] = useState<string>(slots[kind][0][0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const idLocale = locale === 'id'
  const title = idLocale ? 'Pilih gambar draf' : 'Select draft image'

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      void requestAssets('list', csrf, { offset: page * 20, kind: 'image', search }).then(data => {
        if (active) setResult(data as ImagePage)
      }).catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Media unavailable.')
      })
    }, 150)
    return () => { active = false; window.clearTimeout(timer) }
  }, [csrf, page, search])

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !asset) return
    const position = Number(new FormData(event.currentTarget).get('position') ?? 0)
    setBusy(true)
    setError('')
    try {
      await requestAssets('attach', csrf, { entity: id, lock, asset: asset.id, role, position })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Media unavailable.')
      setBusy(false)
      return
    }
    try {
      onApplied(await readCmsContent(kind, id))
    } catch {
      onApplied()
    }
  }

  return <StudioDialog label={title} close={() => { if (!busy) close() }}>
    <form className="studio-picker" onSubmit={event => void apply(event)}>
      <h2>{title}</h2>
      <label className="admin-field"><span>{idLocale ? 'Slot gambar' : 'Image slot'}</span>
        <select disabled={busy} value={role} onChange={event => setRole(event.target.value)}>
          {slots[kind].map(slot => <option key={slot[0]} value={slot[0]}>{slot[idLocale ? 2 : 1]}</option>)}
        </select>
      </label>
      {role === 'project_gallery' && <label className="admin-field"><span>{idLocale ? 'Posisi galeri (0-11)' : 'Gallery position (0-11)'}</span>
        <input name="position" type="number" min={0} max={11} defaultValue={0} required />
      </label>}
      <label className="admin-field"><span>{idLocale ? 'Cari gambar' : 'Search images'}</span>
        <input disabled={busy} maxLength={100} value={search} onChange={event => { setResult(undefined); setError(''); setPage(0); setSearch(event.target.value) }} />
      </label>
      <div className="studio-search-results">
        {result?.items.filter(item => item.permission === 'approved' && item.state === 'ready').map(item =>
          <button className="admin-row-action studio-picker-option" aria-pressed={asset?.id === item.id}
            disabled={busy} key={item.id} onClick={() => setAsset(item)} type="button">
            <img alt="" loading="lazy" src={'/api/admin/v1/cms/assets/file/' + encodeURIComponent(item.id)} />{item.name}
          </button>)}
        {result && !result.items.some(item => item.permission === 'approved' && item.state === 'ready') &&
          <p>{idLocale ? 'Tidak ada gambar yang disetujui pada halaman ini.' : 'No approved images on this page.'}</p>}
        {!result && !error && <p role="status">{idLocale ? 'Memuat gambar...' : 'Loading images...'}</p>}
      </div>
      {asset && <p role="status">{idLocale ? 'Dipilih' : 'Selected'} · {asset.name}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="studio-dialog-actions">
        <button className="admin-row-action" disabled={!page || busy} type="button" onClick={() => { setResult(undefined); setPage(page - 1) }}>{idLocale ? 'Sebelumnya' : 'Previous'}</button>
        <button className="admin-row-action" disabled={!result || (page + 1) * 20 >= result.total || busy} type="button" onClick={() => { setResult(undefined); setPage(page + 1) }}>{idLocale ? 'Berikutnya' : 'Next'}</button>
        <button className="admin-button admin-button--secondary" disabled={busy} type="button" onClick={close}>{idLocale ? 'Tutup' : 'Close'}</button>
        <button className="admin-button admin-button--primary" disabled={busy || !asset} type="submit">{idLocale ? 'Pasang ke draf' : 'Attach to draft'}</button>
      </div>
    </form>
  </StudioDialog>
}
