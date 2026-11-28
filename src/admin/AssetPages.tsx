import StudioDialog from './StudioDialog'
import { StudioConfirmation } from './StudioConfirmation'
import { useStudioConfirmation } from './useStudioConfirmation'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLocale } from '../i18n/useLocale'
import { listCmsContent, requestAssets } from './admin-api'
import type { CmsContentKind, CmsRecord } from './admin-api'
import { useAdminSession } from './admin-session'
import { useCmsDashboard } from './cms-dashboard-context'

const apiFile = '/api/admin/v1/cms/assets/file/'
const apiPreview = '/api/admin/v1/cms/assets/preview/'
type Scope = 'en' | 'id' | 'shared'
type Bilingual = { en?: string; id?: string }
type Asset = { id: string; name: string; state: string; kind: 'image' | 'cv'; permission: string; alt: Bilingual; caption: Bilingual }
type Version = { id: string; asset: string; scope: Scope; label: string; archived: boolean }
type Slot = { locale: 'en' | 'id'; version: string | null; lock: number }
const assetRoles: Record<string, CmsContentKind> = {
  profile_photo: 'profile', project_thumbnail: 'project', project_gallery: 'project', certificate_image: 'certification',
}
const roleLabels: Record<string, [string, string]> = {
  profile_photo: ['Profile photo', 'Foto profil'],
  project_thumbnail: ['Project thumbnail', 'Gambar sampul proyek'],
  project_gallery: ['Project gallery', 'Galeri proyek'],
  certificate_image: ['Certificate image', 'Gambar sertifikat'],
}

function uploadSigned(url: string, file: File, progress: (value: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', url)
    request.timeout = 120_000
    request.setRequestHeader('Content-Type', file.type)
    request.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)) }
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error('Storage rejected the upload.'))
    request.onerror = request.ontimeout = () => reject(new Error('Storage upload could not complete.'))
    request.send(file)
  })
}

export default function AssetPages({ mode }: { mode: 'media' | 'cv' }) {
  const { locale } = useLocale()
  const confirmation = useStudioConfirmation()
  const { csrf } = useAdminSession()
  const { refresh } = useCmsDashboard()
  const [view, setView] = useState<'list' | 'grid'>('grid')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [assetList, setAssetList] = useState<{ key: string; items: Asset[]; total: number }>()
  const [history, setHistory] = useState<{ key: string; slots: Slot[]; versions: Version[] }>()
  const [loadError, setLoadError] = useState<{ key: string; message: string }>()
  const [editing, setEditing] = useState<Asset>()
  const [cvAsset, setCvAsset] = useState<string>()
  const [attachment, setAttachment] = useState<{ role: string; targets: CmsRecord[] }>()
  const [action, setAction] = useState<{ version: Version; action: 'publish' | 'unpublish' }>()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<number>()
  const [notice, setNotice] = useState<{ error: boolean; message: string }>()
  const language = locale === 'id' ? 1 : 0
  const choose = (en: string, id: string) => language ? id : en
  const key = JSON.stringify([mode, revision, page, query, filter])
  const isLoading = loadError?.key !== key && (mode === 'media' ? assetList?.key !== key : history?.key !== key)

  useEffect(() => {
    if (!csrf) return
    let current = true
    const timer = setTimeout(() => {
      void requestAssets(mode === 'media' ? 'list' : 'cv-history', csrf,
        mode === 'media' ? { offset: page * 20, search: query, kind: filter } : undefined)
        .then(value => {
          if (!current) return
          if (mode === 'media') setAssetList({ key, ...value as { items: Asset[]; total: number } })
          else setHistory({ key, ...value as { slots: Slot[]; versions: Version[] } })
        }).catch(error => {
          if (current) setLoadError({ key, message: error instanceof Error ? error.message : 'Unavailable' })
        })
    }, mode === 'media' ? 175 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [csrf, filter, key, mode, page, query])

  async function operate(task: () => Promise<void>, message: string) {
    if (!csrf || busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      await task()
      if (message) setNotice({ error: false, message })
      setRevision(value => value + 1)
      refresh()
    } catch (error) {
      setNotice({ error: true, message: error instanceof Error ? error.message : 'Request failed.' })
    } finally {
      setBusy(false)
      setProgress(undefined)
    }
  }

  function startUpload(file: File) {
    if (!csrf) return
    void operate(async () => {
      const types = mode === 'cv' ? ['application/pdf'] : ['image/jpeg', 'image/png', 'image/webp']
      if (!types.includes(file.type) || !file.size || file.size > (mode === 'cv' ? 10_000_000 : 5_000_000)) {
        throw new Error(choose('File type or size is invalid.', 'Jenis atau ukuran berkas tidak valid.'))
      }
      const grant = await requestAssets('begin', csrf, { name: file.name, mime: file.type, size: file.size }) as { id: string; url: string }
      const target = new URL(grant.url)
      if (target.protocol !== 'https:' || target.hostname !== 'fmlbqctyuzasfrnvnmgr.supabase.co' ||
          !target.pathname.endsWith(`/v1/${grant.id}/upload`)) throw new Error('Invalid upload destination.')
      setProgress(0)
      await uploadSigned(target.toString(), file, setProgress)
      await requestAssets('finish', csrf, { id: grant.id })
      if (mode === 'cv') setCvAsset(grant.id)
    }, choose('File uploaded and verified.', 'Berkas diunggah dan diverifikasi.'))
  }

  function editMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const archive = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'archive'
    if (!editing || !csrf || busy) return
    const form = new FormData(event.currentTarget)
    const target = editing.id
    const apply = () => void operate(async () => {
      await requestAssets('change', csrf, { id: target, archive, alt: { en: form.get('alt-en'), id: form.get('alt-id') },
        caption: { en: form.get('caption-en'), id: form.get('caption-id') } })
      setEditing(undefined)
    }, choose('Media updated.', 'Media diperbarui.'))
    if (archive) confirmation.request(choose('Archive this unused asset?', 'Arsipkan aset yang tidak digunakan ini?'), apply)
    else apply()
  }

  async function chooseRole(role: string) {
    setAttachment(undefined)
    if (!role) return
    await operate(async () => {
      const { items } = await listCmsContent(assetRoles[role])
      setAttachment({ role, targets: items.filter(item => item.status === 'draft' || item.status === 'published-with-draft') })
    }, '')
  }

  const items = assetList?.key === key ? assetList.items : []
  const versions = history?.key === key ? history.versions : []
  const slots = history?.key === key ? history.slots : []
  return <div className="admin-page">
    <div className="admin-page-heading"><h1>{mode === 'media' ? choose('Media Library', 'Pustaka media') : choose('CV Management', 'Manajemen CV')}</h1></div>
    <section className="admin-panel asset-upload studio-upload-zone"
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        if (!csrf || busy) return
        if (event.dataTransfer.files.length !== 1) {
          setNotice({ error: true, message: choose('Drop one file at a time.', 'Jatuhkan satu berkas setiap kali.') })
          return
        }
        const file = event.dataTransfer.files[0]
        if (file) startUpload(file)
      }}>
      <p>{choose('Choose or drop one file here.', 'Pilih atau jatuhkan satu berkas di sini.')}</p>
      <label className="admin-field">
        <span>{mode === 'media' ? choose('Upload image', 'Unggah gambar') : choose('Upload PDF', 'Unggah PDF')}</span>
        <input type="file" accept={mode === 'media' ? 'image/jpeg,image/png,image/webp' : 'application/pdf'} disabled={busy || !csrf} onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) startUpload(file)
        }} />
      </label>
      {progress !== undefined && <progress aria-label={choose('Upload progress', 'Progres unggah')} value={progress} max={100} />}
      {busy && progress === 100 && <p role="status">{choose('Verifying file…', 'Memverifikasi berkas…')}</p>}
    </section>
    {notice && <div className="admin-toast" role={notice.error ? 'alert' : 'status'}>{notice.message}</div>}
    {loadError?.key === key && <p role="alert">{loadError.message} <button type="button" onClick={() => setRevision(value => value + 1)}>{choose('Retry', 'Coba lagi')}</button></p>}
    {mode === 'media' ? <>
      <section className="admin-panel admin-table-panel">
        <div className="admin-table-toolbar">
          <input className="admin-filter" placeholder={choose('Search media', 'Cari media')} aria-label={choose('Search media', 'Cari media')} value={query} maxLength={100}
            onChange={event => { setQuery(event.target.value); setPage(0) }} />
          <select className="admin-filter" aria-label={choose('File type', 'Jenis berkas')} value={filter} onChange={event => { setFilter(event.target.value); setPage(0) }}>
            <option value="all">{choose('All', 'Semua')}</option><option value="image">{choose('Images', 'Gambar')}</option><option value="cv">PDF</option>
          </select>
          <div className="admin-row-actions" role="group" aria-label={choose('Media view', 'Tampilan media')}>
            <button className="admin-row-action" aria-pressed={view === 'grid'} onClick={() => setView('grid')} type="button">{choose('Grid', 'Kisi')}</button>
            <button className="admin-row-action" aria-pressed={view === 'list'} onClick={() => setView('list')} type="button">{choose('List', 'Daftar')}</button>
          </div>
        </div>
        {isLoading && <p role="status">{choose('Loading…', 'Memuat…')}</p>}
        {!isLoading && !items.length && loadError?.key !== key && <p>{choose('No media found.', 'Media tidak ditemukan.')}</p>}
        <ul className={view === 'grid' ? 'asset-list studio-media-grid' : 'asset-list'}>{items.map(item => <li key={item.id}>
          {item.kind === 'image' && item.state === 'ready' && <img src={apiFile + item.id} alt={item.alt[locale] ?? ''} loading="lazy" />}
          <div><strong>{item.name}</strong><p>{item.state} · {item.permission}</p></div>
          {item.state === 'ready' && <><a href={apiFile + item.id} download>{choose('Download', 'Unduh')}</a>
            <button type="button" onClick={() => { setEditing(item); setAttachment(undefined) }}>{choose('Manage', 'Kelola')}</button>
            {item.kind === 'cv' && item.permission === 'approved' && <button type="button" onClick={() => setCvAsset(item.id)}>{choose('Create CV version', 'Buat versi CV')}</button>}</>}
        </li>)}</ul>
        <div className="admin-table-pagination"><button type="button" disabled={!page || isLoading} onClick={() => setPage(value => value - 1)}>{choose('Previous', 'Sebelumnya')}</button>
          <span>{page + 1}</span><button type="button" disabled={isLoading || (page + 1) * 20 >= (assetList?.total ?? 0)}
            onClick={() => setPage(value => value + 1)}>{choose('Next', 'Berikutnya')}</button></div>
      </section>
      {editing && <section className="admin-panel asset-upload">
        <h2>{editing.name}</h2>
        <form className="asset-grid" key={editing.id} onSubmit={editMetadata}>
          {(['en', 'id'] as const).map(lang => <div key={lang}>
            <label className="admin-field"><span>{choose('Alternative text', 'Teks alternatif')} ({lang.toUpperCase()})</span>
              <input name={`alt-${lang}`} defaultValue={editing.alt[lang]} maxLength={1000} /></label>
            <label className="admin-field"><span>{choose('Caption', 'Keterangan')} ({lang.toUpperCase()})</span>
              <input name={`caption-${lang}`} defaultValue={editing.caption[lang]} maxLength={1000} /></label>
          </div>)}
          <div className="asset-actions"><button className="admin-button admin-button--primary" disabled={busy} type="submit">{choose('Save metadata', 'Simpan metadata')}</button>
            {editing.permission !== 'withdrawn' && <button type="submit" value="archive" disabled={busy}>{choose('Archive unused asset', 'Arsipkan aset yang tidak digunakan')}</button>}
            <button type="button" onClick={() => setEditing(undefined)}>{choose('Close', 'Tutup')}</button></div>
        </form>
        {editing.kind === 'image' && editing.permission === 'approved' && <form className="asset-grid" onSubmit={event => {
          event.preventDefault()
          if (!csrf || !attachment) return
          const fields = new FormData(event.currentTarget)
          const target = attachment.targets.find(item => item.id === fields.get('entity'))
          if (!target || busy) return
          confirmation.request(choose('Apply this change to the selected draft?', 'Terapkan perubahan ke draf terpilih?'), () => void operate(async () => {
            await requestAssets('attach', csrf, { entity: target.id, lock: target.lockVersion, role: attachment.role,
              asset: fields.get('mode') === 'detach' ? null : editing.id, position: Number(fields.get('position') ?? 0) })
            setAttachment(undefined)
          }, choose('Draft media updated.', 'Media draf diperbarui.')))
        }}>
          <label className="admin-field"><span>{choose('Draft media slot', 'Slot media draf')}</span>
            <select value={attachment?.role ?? ''} disabled={busy} onChange={event => void chooseRole(event.target.value)}>
              <option value="">{choose('Select slot', 'Pilih slot')}</option>
              {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label[language]}</option>)}
            </select></label>
          {attachment && <>
            <label className="admin-field"><span>{choose('Working draft', 'Draf aktif')}</span>
              <select name="entity" required><option value="">{choose('Select draft', 'Pilih draf')}</option>
                {attachment.targets.map(item => <option key={item.id} value={item.id}>{item.title || item.slug || (item.kind === 'profile' ? 'Profile' : item.id)}</option>)}
              </select></label>
            {attachment.role === 'project_gallery' && <label className="admin-field"><span>{choose('Gallery position (0–11)', 'Posisi galeri (0–11)')}</span>
              <input type="number" name="position" min={0} max={11} defaultValue={0} required /></label>}
            <label className="admin-field"><span>{choose('Operation', 'Operasi')}</span><select name="mode">
              <option value="attach">{choose('Attach or replace', 'Pasang atau ganti')}</option><option value="detach">{choose('Remove from draft', 'Lepas dari draf')}</option>
            </select></label>
            <button className="admin-button admin-button--primary" type="submit" disabled={busy || !attachment.targets.length}>{choose('Update draft', 'Perbarui draf')}</button>
          </>}
        </form>}
      </section>}
    </> : <section className="admin-panel asset-upload">
      <h2>{choose('CV slots and history', 'Slot dan riwayat CV')}</h2>
      {isLoading && <p role="status">{choose('Loading…', 'Memuat…')}</p>}
      <ul>{slots.map(slot => <li key={slot.locale}>{slot.locale.toUpperCase()} · {versions.find(version => version.id === slot.version)?.label ?? choose('No active CV', 'Belum ada CV aktif')}</li>)}</ul>
      {!isLoading && !versions.length && loadError?.key !== key && <p>{choose('No CV versions yet.', 'Belum ada versi CV.')}</p>}
      <ul className="asset-list">{versions.map(version => <li key={version.id}>
        <div><strong>{version.label}</strong><p>{version.scope.toUpperCase()}</p></div>
        <a href={apiPreview + version.asset} target="_blank" rel="noreferrer">{choose('Preview', 'Pratinjau')}</a>
        <a download href={apiFile + version.asset}>{choose('Download', 'Unduh')}</a>
        {!version.archived && <button type="button" disabled={busy} onClick={() => { setNotice(undefined); setAction({
          version, action: slots.some(slot => slot.version === version.id) ? 'unpublish' : 'publish',
        }) }} >{slots.some(slot => slot.version === version.id) ? choose('Withdraw', 'Tarik') : choose('Activate', 'Aktifkan')}</button>}
      </li>)}</ul>
    </section>}
    {cvAsset && <form className="admin-panel asset-grid" onSubmit={event => {
      event.preventDefault()
      if (!csrf) return
      const form = new FormData(event.currentTarget)
      void operate(async () => {
        await requestAssets('cv-create', csrf, { asset: cvAsset, scope: form.get('scope'), label: form.get('label') })
        setCvAsset(undefined)
      }, choose('CV version saved.', 'Versi CV disimpan.'))
    }}>
      <label className="admin-field"><span>{choose('Version label', 'Label versi')}</span><input name="label" required maxLength={120} /></label>
      <label className="admin-field"><span>{choose('Language slot', 'Slot bahasa')}</span><select name="scope">
        <option value="id">ID</option><option value="en">EN</option><option value="shared">{choose('Shared', 'Bersama')}</option>
      </select></label>
      <button className="admin-button admin-button--primary" type="submit" disabled={busy}>{choose('Save CV version', 'Simpan versi CV')}</button>
      <button type="button" onClick={() => setCvAsset(undefined)}>{choose('Close', 'Tutup')}</button>
    </form>}
    {action && <StudioDialog label={choose('Confirm CV change', 'Konfirmasi perubahan CV')}
      close={() => { if (!busy) setAction(undefined) }}><form className="studio-picker" onSubmit={event => {
      event.preventDefault()
      if (!csrf) return
      const form = event.currentTarget
      const code = new FormData(form).get('code')
      form.reset()
      void operate(async () => {
        await requestAssets('cv-publish', csrf, { version: action.version.id, scope: action.version.scope, action: action.action,
          operation: crypto.randomUUID(), en: slots.find(slot => slot.locale === 'en')?.lock,
          id: slots.find(slot => slot.locale === 'id')?.lock, code })
        setAction(undefined)
      }, choose('CV slot updated.', 'Slot CV diperbarui.'))
    }}>
      {notice?.error && <p role="alert">{notice.message}</p>}
      <h2>{action.action === 'publish' ? choose('Activate CV', 'Aktifkan CV') : choose('Withdraw CV', 'Tarik CV')} · {action.version.label}</h2>
      <label className="admin-field"><span>{choose('Authenticator code', 'Kode autentikator')}</span>
        <input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required /></label>
      <button className="admin-button admin-button--primary" type="submit" disabled={busy}>{choose('Confirm', 'Konfirmasi')}</button>
      <button type="button" onClick={() => setAction(undefined)}>{choose('Cancel', 'Batal')}</button>
    </form></StudioDialog>}
    <StudioConfirmation confirmation={confirmation} locale={locale} />
  </div>
}
