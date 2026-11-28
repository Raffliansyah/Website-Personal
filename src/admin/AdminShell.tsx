import StudioDialog from './StudioDialog'
import { useEffect, useMemo, useState } from 'react'
import type { ComponentType, ReactNode, SVGProps } from 'react'
import { Archive, Award, BriefcaseBusiness, Building2, ChevronDown, ChevronLeft, ChevronRight,
  Command, Contact, FileUser, FolderKanban, GraduationCap, LayoutDashboard, LogOut, Menu,
  Moon, Search, Settings2, ShieldCheck, Sun, UserRound, X, Zap,
} from 'lucide-react'
import { useCmsDashboard } from './cms-dashboard-context'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { useLocale } from '../i18n/useLocale'
import { useTheme } from '../theme/ThemeContext'
import { signOut } from './admin-api'
import { useAdminSession } from './admin-session'

type AdminPageKey =
  | 'dashboard' | 'profile' | 'about' | 'experience' | 'projects' | 'skills' | 'education'
  | 'certificates' | 'organization' | 'contact' | 'social' | 'media' | 'cv' | 'settings' | 'security'

const navigation: ReadonlyArray<{
  key: AdminPageKey
  to: string
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>
  en: string
  id: string
}> = [
  { key: 'dashboard', to: '/admin', icon: LayoutDashboard, en: 'Overview', id: 'Ringkasan' },
  { key: 'profile', to: '/admin/profile', icon: UserRound, en: 'Profile & Hero', id: 'Profil & Hero' },
  { key: 'about', to: '/admin/about', icon: UserRound, en: 'About Me', id: 'Tentang Saya' },
  { key: 'experience', to: '/admin/experience', icon: BriefcaseBusiness, en: 'Experience', id: 'Pengalaman' },
  { key: 'projects', to: '/admin/projects', icon: FolderKanban, en: 'Projects', id: 'Proyek' },
  { key: 'skills', to: '/admin/skills', icon: Zap, en: 'Skills & Tech', id: 'Keahlian & Teknologi' },
  { key: 'education', to: '/admin/education', icon: GraduationCap, en: 'Education', id: 'Pendidikan' },
  { key: 'certificates', to: '/admin/certificates', icon: Award, en: 'Certificates', id: 'Sertifikat' },
  { key: 'organization', to: '/admin/organization', icon: Building2, en: 'Organization', id: 'Organisasi' },
  { key: 'contact', to: '/admin/contact', icon: Contact, en: 'Contact', id: 'Kontak' },
  { key: 'social', to: '/admin/social', icon: Contact, en: 'Social Links', id: 'Tautan Sosial' },
  { key: 'media', to: '/admin/media', icon: Archive, en: 'Media library', id: 'Pustaka media' },
  { key: 'cv', to: '/admin/cv', icon: FileUser, en: 'CV management', id: 'Kelola CV' },
  { key: 'settings', to: '/admin/settings', icon: Settings2, en: 'Website settings', id: 'Pengaturan situs' },
  { key: 'security', to: '/admin/security', icon: ShieldCheck, en: 'Security', id: 'Keamanan' },
]

const common = {
  en: {
    workspace: 'OWNER WORKSPACE',
    search: 'Search admin pages...',
    profile: 'Portfolio owner',
    access: 'Verified session',
    signOut: 'Sign out',
    language: 'Language',
    theme: 'Theme',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
    sidebar: 'Collapse sidebar',
    menu: 'Open navigation',
    menuClose: 'Close navigation',
  },
  id: {
    workspace: 'RUANG KERJA PEMILIK',
    search: 'Cari halaman admin...',
    profile: 'Pemilik portofolio',
    access: 'Sesi terverifikasi',
    signOut: 'Keluar',
    language: 'Bahasa',
    theme: 'Tema',
    light: 'Terang',
    dark: 'Gelap',
    system: 'Sistem',
    sidebar: 'Ciutkan sidebar',
    menu: 'Buka navigasi',
    menuClose: 'Tutup navigasi',
  },
} as const

export default function AdminShell({ children }: { children: ReactNode }) {
  const { locale, toggleLocale } = useLocale()
  const { preference, setPreference } = useTheme()
  const { csrf, refresh } = useAdminSession()
  const { status } = useCmsDashboard()
  const connectionLabel = {
    checking:
      locale === 'id'
        ? 'Memeriksa API admin...'
        : 'Checking admin API...',

    connected:
      locale === 'id'
        ? 'API admin terhubung'
        : 'Admin API connected',

    disconnected:
      locale === 'id'
        ? 'API admin terputus'
        : 'Admin API not connected',

    'session-expired':
      locale === 'id'
        ? 'Sesi admin berakhir'
        : 'Admin session expired',
  }[status]
  const location = useLocation()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('studio-sidebar-collapsed') === 'true' } catch { return false }
  })
  const [searchOpen, setSearchOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [profileOpen, setProfileOpen] = useState(false)
  const [toast, setToast] = useState('')
  const text = common[locale]
  const labels = useMemo(() => new Map(navigation.map(item => [item.to, locale === 'id' ? item.id : item.en])), [locale])
  const currentLabel = labels.get(location.pathname) ?? (locale === 'id' ? 'Ruang kerja admin' : 'Admin workspace')
  const filteredNavigation = navigation.filter(item => {
    const label = locale === 'id' ? item.id : item.en
    return label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  })

  useEffect(() => {
    try { localStorage.setItem('studio-sidebar-collapsed', String(collapsed)) } catch { /* Optional UI preference */ }
  }, [collapsed])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        setSearch('')
        setSearchOpen(true)
      }
      if (event.key === 'Escape') {
        setProfileOpen(false)
        setMobileOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  async function handleSignOut() {
    if (!csrf) return
    try {
      await signOut(csrf)
      refresh()
      navigate('/admin/login', { replace: true })
    } catch {
      setToast(locale === 'id'
        ? 'Sesi tidak dapat dicabut karena layanan autentikasi belum tersedia.'
        : 'The session could not be revoked because authentication is unavailable.')
      window.setTimeout(() => setToast(''), 5000)
    }
  }

  return (
    <div className={`admin-layout ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-nav-open' : ''}`}>
      {mobileOpen && <button className="admin-mobile-backdrop" aria-label={text.menuClose} onClick={() => setMobileOpen(false)} type="button" />}
      <aside className="admin-sidebar">
        <Link aria-label="Portfolio Studio overview" className="admin-sidebar-brand" to="/admin">
          <span className="admin-brand-mark"><Zap aria-hidden="true" size={17} /></span>
          <span className="admin-brand-copy"><strong>Portfolio Studio</strong><small>{text.workspace}</small></span>
        </Link>
        <nav aria-label="Admin navigation" className="admin-nav">
          {navigation.map(item => {
            const Icon = item.icon
            return (
              <div key={item.key}>
                {(item.key === 'dashboard' || item.key === 'profile' || item.key === 'media' || item.key === 'settings') &&
                  <p className="admin-nav-label">{{ dashboard: locale === 'id' ? 'RUANG KERJA' : 'WORKSPACE',
                    profile: locale === 'id' ? 'KONTEN' : 'CONTENT', media: locale === 'id' ? 'ASET' : 'ASSETS',
                    settings: locale === 'id' ? 'PENGATURAN' : 'SETTINGS' }[item.key]}</p>}
              <NavLink
                aria-label={locale === 'id' ? item.id : item.en}
                className={({ isActive }) => `admin-nav-link${isActive ? ' is-active' : ''}`}
                end={item.key === 'dashboard'}
                key={item.key}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? (locale === 'id' ? item.id : item.en) : undefined}
                to={item.to}
              >
                <Icon aria-hidden="true" size={18} />
                <span>{locale === 'id' ? item.id : item.en}</span>
              </NavLink>
              </div>
            )
          })}
        </nav>
        <div className="admin-sidebar-bottom">
          <div
            className={`admin-sidebar-status is-${status}`}
            role="status"
            aria-live="polite"
            title={connectionLabel}
          >
            <span
              className={`admin-status-dot is-${status}`}
              aria-hidden="true"
            />

            <span>{connectionLabel}</span>
          </div>
          <button className="admin-collapse-button" onClick={() => setCollapsed(value => !value)} type="button">
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            <span>{text.sidebar}</span>
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button aria-label={mobileOpen ? text.menuClose : text.menu} className="admin-mobile-menu" onClick={() => setMobileOpen(value => !value)} type="button">
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="admin-breadcrumb">
              <span>Portfolio Studio</span><ChevronRight aria-hidden="true" size={14} /><strong>{currentLabel}</strong>
            </div>
          </div>
          <div className="admin-topbar-actions">
            <button aria-label={text.search} className="admin-search studio-search-button"
              onClick={() => { setSearch(''); setSearchOpen(true) }} type="button">
              <Search aria-hidden="true" size={16} />
              <span>{text.search}</span><kbd><Command size={12} /> K</kbd>
            </button>
            <button aria-label={text.language} className="admin-compact-button" onClick={toggleLocale} type="button">
              {locale.toUpperCase()}
            </button>
            <label className="admin-theme-select">
              <span className="sr-only">{text.theme}</span>
              {preference === 'light' ? <Sun size={16} /> : <Moon size={16} />}
              <select aria-label={text.theme} onChange={event => setPreference(event.target.value as 'system' | 'light' | 'dark')} value={preference}>
                <option value="system">{text.system}</option>
                <option value="light">{text.light}</option>
                <option value="dark">{text.dark}</option>
              </select>
              <ChevronDown aria-hidden="true" size={13} />
            </label>
            <div className="admin-profile-wrap">
              <button aria-expanded={profileOpen} aria-haspopup="menu" className="admin-profile-button" onClick={() => setProfileOpen(value => !value)} type="button">
                <span className="admin-profile-avatar">P</span>
                <span className="admin-profile-copy"><strong>{text.profile}</strong><small>{text.access}</small></span>
                <ChevronDown aria-hidden="true" size={14} />
              </button>
              {profileOpen && (
                <div className="admin-profile-menu" role="menu">
                  <Link onClick={() => setProfileOpen(false)} role="menuitem" to="/admin/security"><ShieldCheck size={15} />{locale === 'id' ? 'Keamanan' : 'Security'}</Link>
                  <button onClick={() => { setProfileOpen(false); void handleSignOut() }} role="menuitem" type="button"><LogOut size={15} />{text.signOut}</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="admin-content">{children}</main>
      </div>
      {searchOpen && <StudioDialog label={text.search} close={() => setSearchOpen(false)}>
        <form onSubmit={event => {
          event.preventDefault()
          if (filteredNavigation[0]) {
            navigate(filteredNavigation[0].to)
            setSearchOpen(false)
          }
        }}>
          <label className="admin-field"><span>{text.search}</span><input onChange={event => setSearch(event.target.value)} value={search} /></label>
        </form>
        <nav className="studio-search-results" aria-label={text.search}>
          {filteredNavigation.map(item => <Link className="admin-nav-link" key={item.key} onClick={() => setSearchOpen(false)} to={item.to}>
            <item.icon size={18} />{item[locale]}
          </Link>)}
          {!filteredNavigation.length && <p>{locale === 'id' ? 'Halaman tidak ditemukan.' : 'No matching pages.'}</p>}
        </nav>
      </StudioDialog>}
      {toast && <div className="admin-toast" role="status">{toast}</div>}
    </div>
  )
}
