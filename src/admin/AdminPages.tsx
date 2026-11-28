import DraftMediaPicker from './DraftMediaPicker'
import StudioDialog from './StudioDialog'
import ImportDrafts from './ImportDrafts'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, AlertCircle, ArrowDownWideNarrow, ArrowUpWideNarrow, BarChart3, Check,
  ChevronLeft, ChevronRight, CircleDashed, Clock3, FileUp, Plus, RefreshCw,
  Search, ShieldAlert, ShieldCheck, UploadCloud,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useLocale } from '../i18n/useLocale'
import { useCmsDashboard } from './cms-dashboard-context'
import { AdminApiError, listCmsContent, mutateCmsContent, readCmsContent } from './admin-api'
import type { CmsContentKind, CmsRecord } from './admin-api'
import { useAdminSession } from './admin-session'

type PageKey =
  | 'dashboard' | 'profile' | 'about' | 'experience' | 'projects' | 'skills' | 'education'
  | 'certificates' | 'organization' | 'contact' | 'social' | 'media' | 'cv' | 'settings' | 'security'

type FieldDefinition = Readonly<{
  key: string
  en: string
  id: string
  group: 'shared' | 'localized' | 'slug'
  multiline?: boolean
  valueType?: 'string' | 'string-array' | 'boolean' | 'number'
}>

type ModuleDefinition = Readonly<{
  kind: CmsContentKind
  title: string
  titleId: string
  description: string
  descriptionId: string
  fields: readonly FieldDefinition[]
}>

const EMPTY_RECORDS: readonly CmsRecord[] = []

const localized = (key: string, en: string, id: string, multiline = false): FieldDefinition =>
  ({ key, en, id, group: 'localized', multiline })
const shared = (key: string, en: string, id: string, multiline = false): FieldDefinition =>
  ({ key, en, id, group: 'shared', multiline })
const array = (key: string, en: string, id: string, group: 'shared' | 'localized' = 'shared'): FieldDefinition =>
  ({ key, en, id, group, multiline: true, valueType: 'string-array' })
const boolean = (key: string, en: string, id: string): FieldDefinition =>
  ({ key, en, id, group: 'shared', valueType: 'boolean' })
const number = (key: string, en: string, id: string): FieldDefinition =>
  ({ key, en, id, group: 'shared', valueType: 'number' })
const slugField: FieldDefinition = { key: 'slug', en: 'Project slug', id: 'Slug proyek', group: 'slug' }

const modules: Record<Exclude<PageKey, 'dashboard' | 'security'>, ModuleDefinition> = {
  profile: {
    kind: 'profile', title: 'Profile & Hero', titleId: 'Profil & Hero',
    description: 'Manage the public identity, hero content and professional summary.',
    descriptionId: 'Kelola identitas publik, konten hero, dan ringkasan profesional.',
    fields: [
      shared('name', 'Full name', 'Nama lengkap'),
      localized('headline', 'Professional headline', 'Headline profesional'),
      localized('intro', 'Hero introduction', 'Perkenalan hero', true),
    ],
  },
  about: {
    kind: 'about', title: 'About Me', titleId: 'Tentang Saya',
    description: 'Manage the professional summary, technical focus and verified background.',
    descriptionId: 'Kelola ringkasan profesional, fokus teknis, dan latar belakang terverifikasi.',
    fields: [
      localized('title', 'Section title', 'Judul bagian'),
      localized('body', 'Professional summary', 'Ringkasan profesional', true),
      localized('technicalFocus', 'Technical focus', 'Fokus teknis', true),
      localized('professionalBackground', 'Professional background', 'Latar belakang profesional', true),
      localized('educationSummary', 'Education summary', 'Ringkasan pendidikan', true),
    ],
  },
  experience: {
    kind: 'experience', title: 'Professional Experience', titleId: 'Pengalaman Profesional',
    description: 'Keep employment relationships, client placement and responsibilities explicit.',
    descriptionId: 'Catat hubungan kerja, penempatan klien, dan tanggung jawab secara jelas.',
    fields: [
      shared('company', 'Company / vendor', 'Perusahaan / vendor'),
      shared('client', 'Client placement', 'Penempatan klien'),
      shared('relationship', 'Employment relationship', 'Hubungan kerja'),
      shared('periodStart', 'Start date', 'Tanggal mulai'),
      shared('periodEnd', 'End date', 'Tanggal akhir'),
      array('technologies', 'Technology stack (one per line)', 'Teknologi (satu per baris)'),
      array('relatedProjects', 'Related project slugs', 'Slug proyek terkait'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      localized('role', 'Position', 'Posisi'),
      localized('summary', 'Summary', 'Ringkasan', true),
      array('responsibilities', 'Responsibilities (one per line)', 'Tanggung jawab (satu per baris)', 'localized'),
      array('achievements', 'Achievements (one per line)', 'Pencapaian (satu per baris)', 'localized'),
    ],
  },
  projects: {
    kind: 'project', title: 'Projects & Case Studies', titleId: 'Proyek & Studi Kasus',
    description: 'Manage bilingual project details, media references and publication order.',
    descriptionId: 'Kelola detail proyek bilingual, referensi media, dan urutan publikasi.',
    fields: [
      slugField,
      shared('category', 'Category', 'Kategori'),
      array('technologies', 'Technology stack (one per line)', 'Teknologi (satu per baris)'),
      boolean('featured', 'Featured project', 'Proyek utama'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      shared('demoUrl', 'Demo URL', 'URL demo'),
      shared('repositoryUrl', 'Repository URL', 'URL repository'),
      localized('title', 'Project title', 'Nama proyek'),
      localized('summary', 'Summary', 'Ringkasan', true),
      localized('description', 'Description', 'Deskripsi', true),
      array('features', 'Features (one per line)', 'Fitur (satu per baris)', 'localized'),
      localized('role', 'Role', 'Peran'),
      localized('caseStudy', 'Case study', 'Studi kasus', true),
    ],
  },
  skills: {
    kind: 'skill', title: 'Skills & Technologies', titleId: 'Keahlian & Teknologi',
    description: 'Organize verified technology names, icons and project relationships.',
    descriptionId: 'Atur nama teknologi, ikon, dan relasi proyek yang terverifikasi.',
    fields: [
      shared('category', 'Category', 'Kategori'),
      shared('icon', 'Icon identifier', 'Identifier ikon'),
      array('relatedProjects', 'Related project slugs', 'Slug proyek terkait'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      localized('name', 'Technology name', 'Nama teknologi'),
      localized('description', 'Description', 'Deskripsi', true),
    ],
  },
  education: {
    kind: 'education', title: 'Education', titleId: 'Pendidikan',
    description: 'Maintain verified academic details and presentation copy.',
    descriptionId: 'Kelola informasi akademik terverifikasi dan deskripsi.',
    fields: [
      shared('institution', 'Institution', 'Institusi'),
      shared('degree', 'Degree', 'Gelar'),
      shared('major', 'Major', 'Jurusan'),
      shared('periodStart', 'Start date', 'Tanggal mulai'),
      shared('periodEnd', 'End date', 'Tanggal akhir'),
      shared('academicInfo', 'Academic information', 'Informasi akademik'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      localized('title', 'Education title', 'Judul pendidikan'),
      localized('summary', 'Summary', 'Ringkasan', true),
      localized('description', 'Description', 'Deskripsi', true),
      localized('academicInfo', 'Academic information', 'Informasi akademik'),
    ],
  },
  certificates: {
    kind: 'certification', title: 'Certifications & Credentials', titleId: 'Sertifikasi & Kredensial',
    description: 'Reference original certificates, issuer details and verification links.',
    descriptionId: 'Referensikan sertifikat asli, penerbit, dan tautan verifikasi.',
    fields: [
      shared('issuer', 'Issuer', 'Penerbit'),
      shared('issueDate', 'Issue date', 'Tanggal terbit'),
      shared('expirationDate', 'Expiration date', 'Tanggal kedaluwarsa'),
      shared('credentialId', 'Credential ID', 'ID kredensial'),
      shared('verificationUrl', 'Verification URL', 'URL verifikasi'),
      boolean('downloadAvailable', 'Download available', 'Unduhan tersedia'),
      localized('name', 'Certificate name', 'Nama sertifikat'),
      localized('description', 'Description', 'Deskripsi', true),
    ],
  },
  organization: {
    kind: 'organization', title: 'Organization & Leadership', titleId: 'Organisasi & Kepemimpinan',
    description: 'Document verified roles, responsibilities, contributions and original media.',
    descriptionId: 'Dokumentasikan peran, tanggung jawab, kontribusi, dan media asli.',
    fields: [
      shared('name', 'Organization name', 'Nama organisasi'),
      shared('periodStart', 'Start date', 'Tanggal mulai'),
      shared('periodEnd', 'End date', 'Tanggal akhir'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      localized('role', 'Role', 'Peran'),
      localized('summary', 'Summary', 'Ringkasan', true),
      array('responsibilities', 'Responsibilities (one per line)', 'Tanggung jawab (satu per baris)', 'localized'),
      array('contributions', 'Contributions (one per line)', 'Kontribusi (satu per baris)', 'localized'),
    ],
  },
  contact: {
    kind: 'contact', title: 'Contact', titleId: 'Kontak',
    description: 'Control contact details and per-field public visibility.',
    descriptionId: 'Atur informasi kontak dan visibilitas setiap bidang publik.',
    fields: [
      shared('email', 'Email', 'Email'),
      shared('phone', 'Phone', 'Telepon'),
      shared('location', 'Location', 'Lokasi'),
      boolean('showEmail', 'Show email publicly', 'Tampilkan email'),
      boolean('showPhone', 'Show phone publicly', 'Tampilkan telepon'),
      boolean('showLocation', 'Show location publicly', 'Tampilkan lokasi'),
      localized('title', 'Section title', 'Judul bagian'),
      localized('body', 'Contact description', 'Deskripsi kontak', true),
      localized('emailLabel', 'Email label', 'Label email'),
      localized('phoneLabel', 'Phone label', 'Label telepon'),
      localized('locationLabel', 'Location label', 'Label lokasi'),
    ],
  },
  social: {
    kind: 'contact', title: 'Social Links', titleId: 'Tautan Sosial',
    description: 'Manage LinkedIn and GitHub links on the contact record.',
    descriptionId: 'Kelola tautan LinkedIn dan GitHub pada data kontak.',
    fields: [
      shared('linkedin', 'LinkedIn URL', 'URL LinkedIn'),
      shared('github', 'GitHub URL', 'URL GitHub'),
      boolean('showLinkedIn', 'Show LinkedIn publicly', 'Tampilkan LinkedIn'),
      boolean('showGithub', 'Show GitHub publicly', 'Tampilkan GitHub'),
    ],
  },
  media: {
    kind: 'media', title: 'Media Library', titleId: 'Pustaka Media',
    description: 'Track private media metadata and references; uploads remain disabled until secure Storage is connected.',
    descriptionId: 'Kelola metadata dan referensi media privat; unggahan nonaktif sampai Storage aman terhubung.',
    fields: [
      localized('name', 'Asset name', 'Nama aset'),
      localized('description', 'Description', 'Deskripsi', true),
    ],
  },
  cv: {
    kind: 'cv', title: 'CV Management', titleId: 'Pengelolaan CV',
    description: 'Prepare English and Indonesian PDF versions and inspect the active publication.',
    descriptionId: 'Siapkan CV PDF bahasa Inggris dan Indonesia serta periksa publikasi aktif.',
    fields: [
      localized('title', 'CV title', 'Judul CV'),
      localized('description', 'CV description', 'Deskripsi CV', true),
    ],
  },
  settings: {
    kind: 'site', title: 'Website Settings', titleId: 'Pengaturan Situs',
    description: 'Control section visibility, navigation, default preferences and SEO metadata.',
    descriptionId: 'Atur visibilitas bagian, navigasi, preferensi default, dan metadata SEO.',
    fields: [
      shared('defaultLanguage', 'Default language (en / id)', 'Bahasa default (en / id)'),
      shared('defaultTheme', 'Default theme', 'Tema default'),
      array('hiddenSections', 'Hidden sections', 'Bagian tersembunyi'),
      number('displayOrder', 'Display order', 'Urutan tampilan'),
      localized('seoTitle', 'SEO title', 'Judul SEO'),
      localized('seoDescription', 'SEO description', 'Deskripsi SEO', true),
      localized('title', 'Site title', 'Judul situs'),
      localized('description', 'Site description', 'Deskripsi situs', true),
      array('navigation', 'Navigation labels (one per line)', 'Label navigasi (satu per baris)', 'localized'),
      array('footer', 'Footer lines (one per line)', 'Baris footer (satu per baris)', 'localized'),
    ],
  },
}

const copy = {
  en: {
    overview: 'Your portfolio workspace at a glance.',
    apiUnavailable: 'Live CMS data is unavailable. No placeholder statistics are shown.',
    retry: 'Retry',
    content: 'Content',
    drafts: 'Drafts',
    published: 'Published',
    media: 'Media assets',
    quickActions: 'Quick actions',
    recentActivity: 'Recent activity',
    publication: 'Publication status',
    add: 'Add content',
    search: 'Search records...',
    all: 'All statuses',
    draft: 'Draft',
    publishedState: 'Published',
    archived: 'Archived',
    title: 'Title',
    status: 'Status',
    order: 'Display order',
    actions: 'Actions',
    noRecords: 'No content records to display.',
    loadFailed: 'Unable to load CMS records.',
    page: 'Page',
    of: 'of',
    openEditor: 'Create draft',
    editorTitle: 'Draft editor',
    preview: 'Preview',
    sharedFields: 'Shared fields',
    english: 'English',
    indonesian: 'Bahasa Indonesia',
    saveDraft: 'Save draft',
    close: 'Close editor',
    unavailable: 'Save unavailable',
    validation: 'Please correct invalid fields before saving.',
    securityDetail: 'Owner sessions, MFA and recovery are controlled by the BFF. No local or browser-only authentication is enabled.',
    waiting: 'Waiting for secure server data.',
    chooseFile: 'Choose a local file',
    fileNotUploaded: 'Selected locally only; no file was uploaded.',
    uploadUnavailable: 'Secure Storage upload is unavailable.',
    quickAddProject: 'Add project',
    quickAddExperience: 'Add experience',
    uploadCertificate: 'Upload certificate',
    uploadMedia: 'Upload media',
    updateCv: 'Update CV',
    previewSite: 'Preview website',
    publish: 'Publish changes',
  },
  id: {
    overview: 'Ringkasan ruang kerja portofolio Anda.',
    apiUnavailable: 'Data CMS langsung tidak tersedia. Statistik placeholder tidak ditampilkan.',
    retry: 'Coba lagi',
    content: 'Konten',
    drafts: 'Draf',
    published: 'Terbit',
    media: 'Aset media',
    quickActions: 'Aksi cepat',
    recentActivity: 'Aktivitas terbaru',
    publication: 'Status publikasi',
    add: 'Tambah konten',
    search: 'Cari data...',
    all: 'Semua status',
    draft: 'Draf',
    publishedState: 'Terbit',
    archived: 'Diarsipkan',
    title: 'Judul',
    status: 'Status',
    order: 'Urutan tampilan',
    actions: 'Aksi',
    noRecords: 'Tidak ada data konten untuk ditampilkan.',
    loadFailed: 'Data CMS gagal dimuat.',
    page: 'Halaman',
    of: 'dari',
    openEditor: 'Buat draf',
    editorTitle: 'Editor draf',
    preview: 'Pratinjau',
    sharedFields: 'Bidang bersama',
    english: 'English',
    indonesian: 'Bahasa Indonesia',
    saveDraft: 'Simpan draf',
    close: 'Tutup editor',
    unavailable: 'Penyimpanan tidak tersedia',
    validation: 'Perbaiki bidang yang tidak valid sebelum menyimpan.',
    securityDetail: 'Sesi pemilik, MFA, dan pemulihan dikelola BFF. Autentikasi lokal atau berbasis browser tidak diaktifkan.',
    waiting: 'Menunggu data server yang aman.',
    chooseFile: 'Pilih file lokal',
    fileNotUploaded: 'Dipilih secara lokal saja; file tidak diunggah.',
    uploadUnavailable: 'Unggahan Storage aman belum tersedia.',
    quickAddProject: 'Tambah proyek',
    quickAddExperience: 'Tambah pengalaman',
    uploadCertificate: 'Unggah sertifikat',
    uploadMedia: 'Unggah media',
    updateCv: 'Perbarui CV',
    previewSite: 'Pratinjau situs',
    publish: 'Terbitkan perubahan',
  },
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function displayFieldValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) && value.every(item => typeof item === 'string')) return value.join('\n')
  return ''
}

function hasControlCharacters(value: string) {
  return [...value].some(character => {
    const code = character.codePointAt(0) ?? 0
    return code < 32 || code === 127
  })
}

function isValidFieldValue(field: FieldDefinition, value: string) {
  if (field.group === 'slug') return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  if (field.valueType === 'boolean') return value === '' || value === 'true' || value === 'false'
  if (field.valueType === 'number') return value === '' || /^(0|[1-9]\d{0,8})$/.test(value)
  if (field.valueType === 'string-array') {
    const items = value.split(/\r?\n/).filter(item => item.length > 0)
    return items.length <= 100 && items.every(item => item.length <= 240 && !/[<>]/.test(item) && !hasControlCharacters(item))
  }
  if (value.length > (['body', 'caseStudy', 'description'].includes(field.key) ? 8000 : 4000) ||
      /[<>]/.test(value) || hasControlCharacters(value)) return false
  if (['demoUrl', 'repositoryUrl', 'verificationUrl', 'linkedin', 'github'].includes(field.key)) {
    return value === '' || /^https:\/\/[^\s<>]+$/.test(value)
  }
  if (field.key === 'email') return value === '' || /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value)
  if (['periodStart', 'periodEnd', 'issueDate', 'expirationDate'].includes(field.key)) {
    return value === '' || /^(Present|\d{4}(?:-\d{2}(?:-\d{2})?)?)$/.test(value)
  }
  if (field.key === 'defaultLanguage') return value === '' || value === 'en' || value === 'id'
  if (field.key === 'defaultTheme') return value === '' || ['dark', 'light', 'system'].includes(value)
  return true
}

function encodeFieldValue(field: FieldDefinition, value: string): unknown {
  if (field.valueType === 'string-array') return value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  if (field.valueType === 'boolean') return value === '' ? undefined : value === 'true'
  if (field.valueType === 'number') return value === '' ? undefined : Number(value)
  return value === '' ? undefined : value
}

function recordTitle(record: CmsRecord, locale: 'en' | 'id') {
  if (record.kind === 'profile' && isRecord(record.payload?.shared) && typeof record.payload.shared.name === 'string') {
    return record.payload.shared.name
  }
  const translation = record.payload?.[locale]
  if (isRecord(translation)) {
    for (const key of ['title', 'name', 'headline', 'company', 'institution']) {
      if (typeof translation[key] === 'string') return translation[key]
    }
  }
  return record.title || record.slug || record.id
}

function recordStatus(record: CmsRecord) {
  if (record.status) return record.status.toLowerCase()
  if (typeof record.payload?.state === 'string') return record.payload.state.toLowerCase()
  return 'unknown'
}

function DashboardPage() {
  const { locale } = useLocale()
  const t = copy[locale]
  const {
    dashboard,
    loading,
    error,
    status,
    refresh,
  } = useCmsDashboard()

  const { refresh: refreshSession } = useAdminSession()

  const connectionLabel = {
    checking:
      locale === 'id'
        ? 'Memeriksa koneksi...'
        : 'Checking connection...',

    connected:
      locale === 'id'
        ? 'Terhubung'
        : 'Connected',

    disconnected:
      locale === 'id'
        ? 'Terputus'
        : 'Not connected',

    'session-expired':
      locale === 'id'
        ? 'Sesi berakhir'
        : 'Session expired',
  }[status]

  const cards = [
    { key: 'projects', label: locale === 'id' ? 'Proyek' : 'Projects', icon: BarChart3 },
    { key: 'draft', label: t.drafts, icon: Clock3 },
    { key: 'published', label: t.published, icon: Check },
    { key: 'media', label: t.media, icon: FileUp },
  ]

  return (
    <div className="admin-page">
      <div className="admin-page-heading">
        <div><p className="admin-eyebrow">PORTFOLIO STUDIO</p><h1>{locale === 'id' ? 'Ringkasan' : 'Overview'}</h1><p>{t.overview}</p></div>
        <span
          className={`admin-live-pill is-${status}`}
          role="status"
          aria-live="polite"
        >
          <span
            className={`admin-status-dot is-${status}`}
            aria-hidden="true"
          />

          {connectionLabel}
        </span>
      </div>
      {error && <div className="admin-inline-notice" role="status"><AlertCircle size={17} /><span>{error || t.apiUnavailable}</span><button onClick={
        status === 'session-expired'
          ? refreshSession
          : refresh
      } type="button">{t.retry}</button></div>}
      <div className="admin-stats-grid">
        {cards.map(card => {
          const Icon = card.icon
          const value = dashboard?.counts[card.key]
          return <article className="admin-stat-card" key={card.key}>
            <div className="admin-stat-head"><span>{card.label}</span><Icon aria-hidden="true" size={18} /></div>
            <strong>{loading ? <span className="admin-skeleton-line" /> : typeof value === 'number' ? value : '—'}</strong>
            <small>{dashboard ? (locale === 'id' ? 'Data dari API CMS' : 'Live CMS API data') : t.apiUnavailable}</small>
          </article>
        })}
      </div>
      <div className="admin-dashboard-grid">
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><h2>{t.quickActions}</h2><p>{locale === 'id' ? 'Kelola konten secara aman.' : 'Manage portfolio content securely.'}</p></div><ZapIcon /></div>
          <div className="admin-quick-actions">
            {[
              ['/admin/projects', t.quickAddProject],
              ['/admin/experience', t.quickAddExperience],
              ['/admin/certificates', locale === 'id' ? 'Sertifikasi' : 'Certifications'],
              ['/admin/media', t.media],
              ['/admin/cv', 'CV'],
              ['/', t.previewSite],
            ].map(([to, label]) => <Link className="admin-quick-action" key={to + label} to={to}><span><Plus size={16} /></span>{label}<ChevronRight size={15} /></Link>)}
          </div>
        </section>
        <div className="admin-dashboard-stack">
          <section className="admin-panel">
            <div className="admin-panel-heading"><div><h2>{t.publication}</h2><p>{locale === 'id' ? 'Status generasi publikasi' : 'Publication generation status'}</p></div><CircleDashed size={18} /></div>
            <div className="admin-publication-status"><span className="admin-status-dot is-muted" /><strong>{dashboard ? `Generation ${dashboard.publicationGeneration}` : '—'}</strong></div>
            <p className="admin-muted-copy">{dashboard ? t.published : t.apiUnavailable}</p>
          </section>
          <section className="admin-panel">
            <div className="admin-panel-heading"><div><h2>{t.recentActivity}</h2><p>{locale === 'id' ? 'Aktivitas audit yang diizinkan' : 'Allowlisted audit activity'}</p></div><Activity size={18} /></div>
            {dashboard?.recentActivity.length
              ? <ul className="admin-activity-list">{dashboard.recentActivity.slice(0, 4).map((activity, index) => <li key={index}>{String(activity.action ?? activity.event ?? 'Activity')}</li>)}</ul>
              : <div className="admin-empty-inline"><Clock3 size={17} />{error ? t.apiUnavailable : dashboard ? (locale === 'id' ? 'Belum ada aktivitas.' : 'No recent activity.') : t.waiting}</div>}
          </section>
        </div>
      </div>
      <section className="admin-panel">
        <div className="admin-panel-heading"><div>
          <h2>{locale === 'id' ? 'Tinjau draf' : 'Review drafts'}</h2>
          <p>{typeof dashboard?.counts.draft === 'number'
            ? (locale === 'id' ? 'Jumlah draf: ' : 'Total drafts: ') + dashboard.counts.draft
            : (loading ? t.waiting : t.apiUnavailable)}</p>
        </div><Clock3 aria-hidden="true" size={18} /></div>
        {dashboard?.counts.draft === 0
          ? <p>{locale === 'id' ? 'Belum ada draf untuk ditinjau.' : 'There are no drafts to review.'}</p>
          : <div className="admin-row-actions">
            {(['profile', 'about', 'experience', 'projects', 'skills', 'education', 'certificates', 'organization', 'contact', 'settings'] as const).map(key =>
              <Link className="admin-row-action" key={key} to={'/admin/' + key + '?status=draft'}>
                {locale === 'id' ? modules[key].titleId : modules[key].title}
              </Link>)}
          </div>}
      </section>
      <ImportDrafts onComplete={refresh} />
    </div>
  )
}

function ZapIcon() {
  return <Activity className="admin-panel-icon" size={18} />
}

function ModulePage({ page }: { page: Exclude<PageKey, 'dashboard' | 'security'> }) {
  const definition = modules[page]
  const { locale } = useLocale()
  const { csrf } = useAdminSession()
  const t = copy[locale]
  const [loadResult, setLoadResult] = useState<{
    key: string
    records: readonly CmsRecord[]
    error?: string
  }>()
  const [revision, setRevision] = useState(0)
  const loadKey = `${definition.kind}:${revision}`
  const currentLoad = loadResult?.key === loadKey ? loadResult : undefined
  const records = currentLoad?.records ?? EMPTY_RECORDS
  const loadError = currentLoad?.error ?? ''
  const loading = currentLoad === undefined
  const [query, setQuery] = useState('')
  const [searchParams] = useSearchParams()
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') === 'draft' ? 'draft' : 'all')
  const [pageIndex, setPageIndex] = useState(0)
  const [descending, setDescending] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editableMedia, setEditableMedia] = useState(false)
  const [editorId, setEditorId] = useState<string>()
  const [loadingEditor, setLoadingEditor] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [editorError, setEditorError] = useState('')
  const [originalPayload, setOriginalPayload] = useState<CmsRecord['payload']>()
  const [editorLockVersion, setEditorLockVersion] = useState(0)
  const [editorLocale, setEditorLocale] = useState<'en' | 'id'>('en')
  const [formValues, setFormValues] = useState<Record<string, string>>({})
  const [originalValues, setOriginalValues] = useState<Record<string, string>>({})
  const [publishTarget, setPublishTarget] = useState<{ record: CmsRecord; action: 'publish' | 'unpublish' | 'archive' }>()
  const [publishing, setPublishing] = useState(false)
  const [toast, setToast] = useState('')

  useEffect(() => {
    let active = true
    void listCmsContent(definition.kind).then(result => {
      if (active) setLoadResult({ key: loadKey, records: result.items })
    }).catch(reason => {
      if (active) setLoadResult({
        key: loadKey,
        records: [],
        error: reason instanceof Error ? reason.message : t.loadFailed,
      })
    })
    return () => { active = false }
  }, [definition.kind, loadKey, t.loadFailed])

  const filtered = useMemo(() => records.filter(record => {
    const title = recordTitle(record, locale).toLocaleLowerCase()
    const status = recordStatus(record)
    const matchesText = !query.trim() || title.includes(query.trim().toLocaleLowerCase()) ||
      record.id.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    return matchesText && (statusFilter === 'all' || status === statusFilter || (status === 'published-with-draft' && ['draft', 'published'].includes(statusFilter)))
  }).sort((left, right) => {
    const comparison = recordTitle(left, locale).localeCompare(recordTitle(right, locale))
    return descending ? -comparison : comparison
  }), [descending, locale, query, records, statusFilter])
  const pageSize = 10
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const visible = filtered.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize)

  function openEditor(record?: CmsRecord) {
    setEditorError('')
    setEditableMedia(record?.status === 'draft' || record?.status === 'published-with-draft')
    setEditorLocale(locale)
    setOriginalPayload(record?.payload)
    setEditorId(record?.id)
    setEditorLockVersion(record?.lockVersion ?? 0)
    const initial: Record<string, string> = {}
    for (const field of definition.fields) {
      if (field.group === 'slug') {
        initial.slug = record?.slug ?? ''
      } else if (field.group === 'shared') {
        const source = isRecord(record?.payload?.shared) ? record.payload.shared : undefined
        initial[`shared.${field.key}`] = displayFieldValue(source?.[field.key])
      } else {
        for (const language of ['en', 'id'] as const) {
          const source = isRecord(record?.payload?.[language]) ? record.payload[language] : undefined
          initial[`${language}.${field.key}`] = displayFieldValue(source?.[field.key])
        }
      }
    }
    setFormValues(initial)
    setOriginalValues(initial)
    setEditorOpen(true)
  }

  const mediaKind = definition.kind === 'profile' || definition.kind === 'project' || definition.kind === 'certification' ? definition.kind : undefined
  const dirty = editorOpen && JSON.stringify(formValues) !== JSON.stringify(originalValues)
  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function closeEditor() {
    if (saving) return
    if (dirty) {
      setDiscardOpen(true)
      return
    }
    setEditorOpen(false)
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setEditorError('')
    const invalid = definition.fields.some(field => {
      if (field.group === 'slug') return !editorId && (!formValues.slug || !isValidFieldValue(field, formValues.slug))
      const prefixes = field.group === 'shared' ? ['shared'] : ['en', 'id']
      return prefixes.some(prefix => !isValidFieldValue(field, formValues[`${prefix}.${field.key}`] ?? ''))
    })
    if (invalid) {
      setEditorError(t.validation)
      return
    }
    if (!csrf) {
      setToast(t.unavailable)
      return
    }
    const sharedPayload: Record<string, unknown> = { ...(isRecord(originalPayload?.shared) ? originalPayload.shared : {}) }
    const localizedPayload: Record<string, Record<string, unknown>> = {
      en: { ...(isRecord(originalPayload?.en) ? originalPayload.en : {}) },
      id: { ...(isRecord(originalPayload?.id) ? originalPayload.id : {}) },
    }
    let slug: string | undefined
    for (const field of definition.fields) {
      if (field.group === 'slug') {
        if (!editorId) slug = formValues.slug?.trim()
        continue
      }
      if (field.group === 'shared') {
        const value = encodeFieldValue(field, formValues[`shared.${field.key}`] ?? '')
        if (value !== undefined) sharedPayload[field.key] = value
        else delete sharedPayload[field.key]
      } else {
        const english = encodeFieldValue(field, formValues[`en.${field.key}`] ?? '')
        const indonesian = encodeFieldValue(field, formValues[`id.${field.key}`] ?? '')
        if (english !== undefined) localizedPayload.en[field.key] = english
        else delete localizedPayload.en[field.key]
        if (indonesian !== undefined) localizedPayload.id[field.key] = indonesian
        else delete localizedPayload.id[field.key]
      }
    }
    const body = {
      operationId: crypto.randomUUID(),
      lockVersion: editorLockVersion,
      payload: { shared: sharedPayload, ...localizedPayload },
      ...(slug ? { slug } : {}),
      ...(typeof sharedPayload.displayOrder === 'number' ? { sortOrder: sharedPayload.displayOrder } : {}),
    }
    setSaving(true)
    try {
      await mutateCmsContent(definition.kind, editorId ? 'save-draft' : 'create', body, csrf, editorId)
      setEditorOpen(false)
      setToast(locale === 'id' ? 'Draf disimpan.' : 'Draft saved.')
      setRevision(value => value + 1)
    } catch (reason) {
      setEditorError(reason instanceof AdminApiError && reason.status === 409
        ? (locale === 'id' ? 'Draf berubah di sesi lain. Salin perubahan Anda, lalu buka kembali draf terbaru.' : 'The draft changed in another session. Copy your edits, then reopen the latest draft.')
        : reason instanceof Error ? reason.message : t.loadFailed)
    } finally {
      setSaving(false)
    }
    window.setTimeout(() => setToast(''), 4500)
  }

  async function confirmContentAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!csrf || !publishTarget || publishing) return
    const form = event.currentTarget
    const code = new FormData(form).get('code')
    setPublishing(true)
    try {
      await mutateCmsContent(definition.kind, publishTarget.action, {
        operationId: crypto.randomUUID(), lockVersion: publishTarget.record.lockVersion, code,
      }, csrf, publishTarget.record.id)
      setPublishTarget(undefined)
      setRevision(value => value + 1)
      setToast(locale === 'id' ? 'Perubahan disimpan.' : 'Changes saved.')
    } catch (error) {
      setToast(error instanceof Error ? error.message : t.loadFailed)
    } finally {
      form.reset()
      setPublishing(false)
    }
  }

  async function loadEditor(record: CmsRecord) {
    if (!csrf || loadingEditor) return
    setLoadingEditor(record.id)
    try {
      if (page !== 'profile' && record.status === 'published') {
        await mutateCmsContent(definition.kind, 'start', {
          operationId: crypto.randomUUID(), lockVersion: record.lockVersion,
        }, csrf, record.id)
        setRevision(value => value + 1)
      }
      const detail = await readCmsContent(definition.kind, record.id)
      if (!detail.payload) throw new Error(locale === 'id' ? 'Draf belum tersedia.' : 'A working draft is required.')
      openEditor(detail)
    } catch (error) {
      setToast(error instanceof Error ? error.message : t.loadFailed)
    } finally {
      setLoadingEditor(undefined)
    }
  }

  async function restoreDraft(record: CmsRecord) {
    if (!csrf) return
    try {
      await mutateCmsContent(definition.kind, 'restore', {
        operationId: crypto.randomUUID(), lockVersion: record.lockVersion,
      }, csrf, record.id)
      setRevision(value => value + 1)
    } catch (error) {
      setToast(error instanceof Error ? error.message : t.loadFailed)
    }
  }

  const actionLabel = publishTarget?.action === 'archive' ? (locale === 'id' ? 'Arsipkan' : 'Archive')
    : publishTarget?.action === 'unpublish' ? (locale === 'id' ? 'Tarik publikasi' : 'Unpublish') : t.publish

  return (
    <div className="admin-page">
      {publishTarget && <StudioDialog label={actionLabel} close={() => { if (!publishing) setPublishTarget(undefined) }}>
      <form onSubmit={event => void confirmContentAction(event)}>
        <h2>{actionLabel}</h2>
        <p>{recordTitle(publishTarget.record, locale)}</p>
        {toast && <p role="alert">{toast}</p>}
        <label className="admin-field">
          <span>{locale === 'id' ? 'Kode autentikator' : 'Authenticator code'}</span>
          <input autoComplete="one-time-code" inputMode="numeric" name="code" maxLength={6} pattern="[0-9]{6}" required />
        </label>
        <div className="studio-dialog-actions">
        <button className="admin-button admin-button--primary" disabled={publishing} type="submit">{actionLabel}</button>
        <button className="admin-button admin-button--secondary" disabled={publishing} onClick={() => setPublishTarget(undefined)} type="button">{t.close}</button>
        </div>
      </form></StudioDialog>}
      <div className="admin-page-heading">
        <div><p className="admin-eyebrow">{locale === 'id' ? 'MANAJEMEN KONTEN' : 'CONTENT MANAGEMENT'}</p><h1>{locale === 'id' ? definition.titleId : definition.title}</h1><p>{locale === 'id' ? definition.descriptionId : definition.description}</p></div>
        {page !== 'social' && <button className="admin-button admin-button--primary" disabled={page === 'media' || page === 'cv' || (page === 'profile' && (loading || !!loadError || records.length > 0))} onClick={() => openEditor()} type="button"><Plus size={17} />{t.add}</button>}
      </div>
      {page === 'media' && <MediaSelectionCard />}
      <section className="admin-panel admin-table-panel">
        <div className="admin-table-toolbar">
          <button className="admin-row-action" type="button" disabled={loading}
            onClick={() => setRevision(value => value + 1)}>{locale === 'id' ? 'Muat ulang' : 'Refresh'}</button>
          <label className="admin-table-search"><Search size={16} /><input onChange={event => { setQuery(event.target.value); setPageIndex(0) }} placeholder={t.search} value={query} /></label>
          <select aria-label={t.status} className="admin-filter" onChange={event => { setStatusFilter(event.target.value); setPageIndex(0) }} value={statusFilter}>
            <option value="all">{t.all}</option><option value="draft">{t.draft}</option><option value="published">{t.publishedState}</option><option value="archived">{t.archived}</option>
          </select>
          <button aria-label={descending ? 'Sort ascending' : 'Sort descending'} className="admin-compact-button" onClick={() => setDescending(value => !value)} type="button">
            {descending ? <ArrowDownWideNarrow size={16} /> : <ArrowUpWideNarrow size={16} />}
          </button>
          <button aria-label={t.retry} className="admin-compact-button" onClick={() => setRevision(value => value + 1)} type="button"><RefreshCw size={16} /></button>
        </div>
        {loadError && <div className="admin-inline-notice" role="status"><AlertCircle size={17} />{loadError || t.loadFailed}</div>}
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th>{t.title}</th><th>{locale === 'id' ? 'ID / slug' : 'ID / slug'}</th><th>{t.status}</th><th>{t.order}</th><th>{t.actions}</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={5}><div className="admin-table-loading"><span className="admin-skeleton-line" /><span className="admin-skeleton-line" /><span className="admin-skeleton-line" /></div></td></tr>}
              {!loading && visible.map(record => <tr key={record.id}>
                <td><strong>{recordTitle(record, locale)}</strong></td>
                <td><code>{record.slug ?? record.id.slice(0, 8)}</code></td>
                <td><span className={`admin-state-tag is-${recordStatus(record)}`}>{recordStatus(record)}</span></td>
                <td>{typeof record.sortOrder === 'number' ? record.sortOrder : '—'}</td>
                <td><div className="admin-row-actions">
                  {(page === 'profile' || ['draft', 'published', 'published-with-draft'].includes(record.status ?? '')) && page !== 'media' && page !== 'cv' &&
                    <button className="admin-row-action" disabled={!!loadingEditor} onClick={() => void loadEditor(record)} type="button">
                      {loadingEditor === record.id ? (locale === 'id' ? 'Memuat...' : 'Loading...') : page !== 'profile' && record.status === 'published'
                        ? (locale === 'id' ? 'Mulai draf' : 'Start draft')
                        : (locale === 'id' ? 'Lihat / edit' : 'View / edit')}
                    </button>}
                  {page !== 'media' && page !== 'cv' && ['draft', 'published-with-draft'].includes(record.status ?? '') && <button className="admin-row-action"
                    onClick={() => { setToast(''); setPublishTarget({ record, action: 'publish' }) }} type="button">{t.publish}</button>}
                  {page !== 'profile' && page !== 'media' && page !== 'cv' && ['archived', 'unpublished'].includes(record.status ?? '') &&
                    <button className="admin-row-action" onClick={() => void restoreDraft(record)} type="button">{locale === 'id' ? 'Pulihkan draf' : 'Restore draft'}</button>}
                  {page !== 'media' && page !== 'cv' && ['published', 'published-with-draft'].includes(record.status ?? '') &&
                    <button className="admin-row-action" onClick={() => { setToast(''); setPublishTarget({ record, action: 'unpublish' }) }} type="button">{locale === 'id' ? 'Tarik publikasi' : 'Unpublish'}</button>}
                  {page !== 'profile' && page !== 'media' && page !== 'cv' && record.status !== 'archived' &&
                    <button className="admin-row-action" onClick={() => { setToast(''); setPublishTarget({ record, action: 'archive' }) }} type="button">{locale === 'id' ? 'Arsipkan' : 'Archive'}</button>}
                </div></td>
              </tr>)}
              {!loading && visible.length === 0 && <tr><td colSpan={5}><div className="admin-empty-table">{loadError ? <><ShieldAlert size={20} /><strong>{t.loadFailed}</strong><span>{t.apiUnavailable}</span></> : <><CircleDashed size={20} /><strong>{t.noRecords}</strong></>}</div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="admin-table-pagination"><span>{filtered.length} {t.content.toLocaleLowerCase()}</span><div><span>{t.page} {Math.min(pageIndex + 1, pageCount)} {t.of} {pageCount}</span><button aria-label="Previous page" disabled={pageIndex === 0} onClick={() => setPageIndex(value => Math.max(0, value - 1))} type="button"><ChevronLeft size={16} /></button><button aria-label="Next page" disabled={pageIndex + 1 >= pageCount} onClick={() => setPageIndex(value => Math.min(pageCount - 1, value + 1))} type="button"><ChevronRight size={16} /></button></div></div>
      </section>
      {editorOpen && <StudioDialog label={t.editorTitle} className="admin-editor-drawer" close={closeEditor}>
          <div className="admin-editor-header"><div><p className="admin-eyebrow">{locale === 'id' ? 'EDITOR TERSTRUKTUR' : 'STRUCTURED EDITOR'}</p><h2 id="admin-editor-title">{t.editorTitle}</h2></div><button aria-label={t.close} className="admin-compact-button" onClick={closeEditor} type="button">&times;</button></div>
          <div aria-label="Content language" className="admin-language-tabs" role="tablist">
            <button aria-selected={editorLocale === 'en'} onClick={() => setEditorLocale('en')} role="tab" type="button">{t.english}</button>
            <button aria-selected={editorLocale === 'id'} onClick={() => setEditorLocale('id')} role="tab" type="button">{t.indonesian}</button>
          </div>
          <form className="admin-editor-form" onSubmit={event => void saveDraft(event)} onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
              event.preventDefault()
              event.currentTarget.requestSubmit()
            }
          }}>
            <div className="admin-editor-body">
            <fieldset>
              <legend>{t.sharedFields}</legend>
              {(['shared', 'localized'] as const).map(group => <div className="admin-editor-fields" key={group}>
                {group === 'localized' && definition.fields.some(field => field.group === group) && <h3>{locale === 'id' ? 'Konten terjemahan' : 'Localized content'}</h3>}
                {definition.fields.filter(field => group === 'localized' ? field.group === group : field.group !== 'localized').map(field => {
                const label = locale === 'id' ? field.id : field.en
                const valueKey = field.group === 'slug' ? 'slug' : field.group === 'shared' ? `shared.${field.key}` : `${editorLocale}.${field.key}`
                const value = formValues[valueKey] ?? ''
                const immutableSlug = field.group === 'slug' && !!editorId
                const invalid = !immutableSlug && !isValidFieldValue(field, value) && (value !== '' || !!editorError)
                const hintId = 'admin-field-' + valueKey
                const onChange = (value: string) => setFormValues(values => ({ ...values, [valueKey]: value }))
                const input = field.valueType === 'boolean'
                  ? <select aria-invalid={invalid} aria-describedby={invalid ? hintId : undefined} onChange={event => onChange(event.target.value)} value={formValues[valueKey] ?? ''}><option value="">{locale === 'id' ? 'Pilih' : 'Select'}</option><option value="true">true</option><option value="false">false</option></select>
                  : field.multiline
                    ? <textarea aria-invalid={invalid} aria-describedby={invalid ? hintId : undefined} onChange={event => onChange(event.target.value)} rows={4} value={formValues[valueKey] ?? ''} />
                    : <input aria-invalid={invalid} aria-describedby={invalid ? hintId : undefined} readOnly={immutableSlug} required={(field.group === 'slug' && !editorId) || (page === 'profile' && field.key === 'name')} inputMode={field.valueType === 'number' ? 'numeric' : 'text'} onChange={event => onChange(event.target.value)} value={formValues[valueKey] ?? ''} />
                return <label className="admin-field" key={field.key}><span>{label}{field.group === 'shared' && <small> · {locale === 'id' ? 'bersama' : 'shared'}</small>}</span>{input}{immutableSlug && <small>{locale === 'id' ? 'Slug ditetapkan saat proyek dibuat.' : 'The slug is set when the project is created.'}</small>}{invalid && <small id={hintId}>{locale === 'id' ? 'Format nilai tidak valid.' : 'Invalid value format.'}</small>}</label>
                })}
              </div>)}
            </fieldset>
            {editableMedia && mediaKind && <div className="admin-editor-media">
              <button className="admin-row-action" disabled={dirty || saving} onClick={() => setPickerOpen(true)} type="button">
                {locale === 'id' ? 'Pilih gambar draf' : 'Select draft image'}
              </button>
              {dirty && <small>{locale === 'id' ? 'Simpan perubahan teks sebelum mengubah gambar.' : 'Save text changes before changing images.'}</small>}
            </div>}
            <div className="admin-editor-preview"><p className="admin-eyebrow">{t.preview}</p><strong>{formValues['shared.name'] || formValues[editorLocale + '.title'] || formValues[`${editorLocale}.name`] || formValues[`${editorLocale}.headline`] || (locale === 'id' ? 'Pratinjau konten' : 'Content preview')}</strong><p>{formValues[editorLocale + '.headline']}</p><p>{formValues[`${editorLocale}.description`] || formValues[editorLocale + '.intro'] || formValues[editorLocale + '.body'] || ''}</p></div>
            </div>
            {editorError && <p className="admin-editor-error" role="alert">{editorError}</p>}
            <div className="admin-editor-footer"><button className="admin-button admin-button--secondary" onClick={closeEditor} type="button">{t.close}</button><button className="admin-button admin-button--primary" disabled={saving || !csrf} type="submit">{saving ? (locale === 'id' ? 'Menyimpan...' : 'Saving...') : t.saveDraft}</button></div>
          </form>
      </StudioDialog>}
      {pickerOpen && editorId && csrf && mediaKind && <DraftMediaPicker
        kind={mediaKind} id={editorId} lock={editorLockVersion} csrf={csrf} locale={locale}
        close={() => setPickerOpen(false)} onApplied={record => {
          setPickerOpen(false)
          setRevision(value => value + 1)
          if (record) openEditor(record)
          else setEditorOpen(false)
          setToast(locale === 'id' ? 'Gambar dipasang ke draf.' : 'Image attached to draft.')
        }} />}
      {discardOpen && <StudioDialog label={locale === 'id' ? 'Buang perubahan?' : 'Discard changes?'} close={() => setDiscardOpen(false)}>
        <h2>{locale === 'id' ? 'Buang perubahan yang belum disimpan?' : 'Discard unsaved changes?'}</h2>
        <div className="studio-dialog-actions">
          <button className="admin-button admin-button--secondary" onClick={() => setDiscardOpen(false)} type="button">{locale === 'id' ? 'Lanjut edit' : 'Keep editing'}</button>
          <button className="admin-button admin-button--primary" onClick={() => { setDiscardOpen(false); setEditorOpen(false) }} type="button">{locale === 'id' ? 'Buang perubahan' : 'Discard changes'}</button>
        </div>
      </StudioDialog>}
      {toast && <div className="admin-toast" role="status">{toast}</div>}
    </div>
  )
}

function MediaSelectionCard() {
  const { locale } = useLocale()
  const t = copy[locale]
  return (
    <section className="admin-panel admin-upload-panel">
      <div className="admin-upload-icon"><UploadCloud size={21} /></div>
      <div><h2>{locale === 'id' ? 'Katalog media privat' : 'Private media catalog'}</h2><p>{t.uploadUnavailable}</p></div>
    </section>
  )
}

function SecurityPage() {
  const { locale } = useLocale()
  const { state, message, refresh } = useAdminSession()
  const authenticated = state === 'authenticated'
  return (
    <div className="admin-page">
      <div className="admin-page-heading"><div><p className="admin-eyebrow">ACCESS CONTROL</p><h1>{locale === 'id' ? 'Keamanan' : 'Security'}</h1><p>{locale === 'id' ? 'Status autentikasi dan perlindungan sesi.' : 'Authentication and session protection status.'}</p></div></div>
      <section className="admin-panel admin-security-state">
        <ShieldAlert size={24} />
        <div><h2>{locale === 'id' ? authenticated ? 'Sesi pemilik aktif' : 'Sesi pemilik tidak aktif' : authenticated ? 'Owner session active' : 'Owner session inactive'}</h2><p>{message ?? copy[locale].securityDetail}</p><p><strong>{locale === 'id' ? 'Status sesi:' : 'Session state:'}</strong> {state}</p></div>
        <button className="admin-button admin-button--secondary" onClick={refresh} type="button"><RefreshCw size={16} />{copy[locale].retry}</button>
      </section>
      <div className="admin-security-grid">
        {[
          [locale === 'id' ? 'MFA TOTP' : 'TOTP MFA', authenticated ? (locale === 'id' ? 'Terverifikasi' : 'Verified') : '—'],
          ['AAL2', authenticated ? (locale === 'id' ? 'Terverifikasi' : 'Verified') : '—'],
          [locale === 'id' ? 'Rate limiting durable' : 'Durable rate limiting', authenticated ? 'PostgreSQL' : '—'],
          [locale === 'id' ? 'Sesi HttpOnly' : 'HttpOnly session', authenticated ? (locale === 'id' ? 'Aktif' : 'Active') : '—'],
        ].map(([label, status]) => <article className="admin-security-card" key={label}><ShieldCheck size={18} /><div><strong>{label}</strong><span>{status}</span></div></article>)}
      </div>
    </div>
  )
}

export default function AdminPages({ page }: { page: PageKey }) {
  if (page === 'dashboard') return <DashboardPage />
  if (page === 'security') return <SecurityPage />
  return <ModulePage key={page} page={page} />
}
