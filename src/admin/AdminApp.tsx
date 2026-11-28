import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router'
import { AlertCircle, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react'
import { readAdminSession, signIn, verifySignIn } from './admin-api'
import type { AdminSession } from './admin-api'
import { AdminSessionContext, useAdminSession } from './admin-session'
import type { AdminSessionContextValue, SessionState } from './admin-session'
import CmsDashboardProvider from './CmsDashboardProvider'
import './admin.css'
import { useLocale } from '../i18n/useLocale'
import { useTheme } from '../theme/ThemeContext'

const AdminShell = lazy(() => import('./AdminShell'))
const AssetPages = lazy(() => import('./AssetPages'))
const AdminPages = lazy(() => import('./AdminPages'))

function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [result, setResult] = useState<{ revision: number; session: AdminSession }>()
  const [revision, setRevision] = useState(0)

  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const session = result?.revision === revision ? result.session : undefined

  useEffect(() => {
    let active = true
    void readAdminSession().then(result => {
      if (!active) return
      setResult({ revision, session: result })
    })
    return () => { active = false }
  }, [revision])

  const state: SessionState = session?.state ?? 'checking'
  const value = useMemo<AdminSessionContextValue>(() => ({
    state,
    ...(session && session.state !== 'unavailable' && session.csrf ? { csrf: session.csrf } : {}),
    ...(session?.state === 'unavailable' ? { message: session.message } : {}),
    refresh,
  }), [refresh, session, state])

  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>
}

function ServiceState({ onRetry, title, detail }: {
  onRetry: () => void
  title: string
  detail: string
}) {
  return (
    <main className="admin-standalone">
      <section className="admin-service-card" aria-live="polite">
        <div className="admin-service-icon"><AlertCircle size={23} /></div>
        <p className="admin-eyebrow">PORTFOLIO STUDIO / SERVICE STATUS</p>
        <h1>{title}</h1>
        <p>{detail}</p>
        <button className="admin-button admin-button--secondary" onClick={onRetry} type="button">
          <RefreshCw size={16} /> Retry connection
        </button>
      </section>
    </main>
  )
}

function LoginPage() {
  const { state, csrf, refresh } = useAdminSession()
  const { locale, toggleLocale } = useLocale()
  const { preference, setPreference } = useTheme()
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  if (state === 'authenticated') return <Navigate replace to="/admin" />

  return (
    <main className="admin-login">
      <div className="admin-login-brand">
        <span className="admin-brand-mark">P</span>
        <span>Portfolio Studio</span>
      </div>
      <div className="admin-login-preferences">
        <button className="admin-compact-button" onClick={toggleLocale} type="button">{locale.toUpperCase()}</button>
        <select aria-label={locale === 'id' ? 'Tema' : 'Theme'} onChange={event => setPreference(event.target.value as 'system' | 'light' | 'dark')} value={preference}>
          <option value="system">{locale === 'id' ? 'Sistem' : 'System'}</option>
          <option value="light">{locale === 'id' ? 'Terang' : 'Light'}</option>
          <option value="dark">{locale === 'id' ? 'Gelap' : 'Dark'}</option>
        </select>
      </div>
      <section className="admin-login-panel">
        <div className="admin-login-heading-icon"><LockKeyhole size={21} /></div>
        <p className="admin-eyebrow">OWNER ACCESS</p>
        <h1>{locale === 'id' ? 'Selamat datang kembali' : 'Welcome back'}</h1>
        <p className="admin-login-description">{locale === 'id' ? 'Masuk untuk mengelola konten portofolio.' : 'Sign in to manage your portfolio content.'}</p>
        <form
          onSubmit={async event => {
            event.preventDefault()
            if (!csrf || pending) return
            const form = event.currentTarget
            const data = new FormData(form)
            const username = data.get('username')
            const password = data.get('password')
            const code = data.get('code')
            setPending(true)
            setError('')
            try {
              if (state === 'mfa' && typeof code === 'string') await verifySignIn(code, csrf)
              else if (typeof username === 'string' && typeof password === 'string') await signIn(username, password, csrf)
              else return
              refresh()
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : locale === 'id' ? 'Autentikasi gagal.' : 'Authentication failed.')
              if (state === 'mfa') refresh()
            } finally {
              const passwordInput = form.elements.namedItem('password')
              if (passwordInput instanceof HTMLInputElement) passwordInput.value = ''
              setPending(false)
            }
          }}
        >
          {state === 'mfa' ? <label className="admin-field">
            <span>{locale === 'id' ? 'Kode autentikator' : 'Authenticator code'}</span>
            <input autoComplete="one-time-code" inputMode="numeric" name="code" maxLength={6} pattern="[0-9]{6}" required />
          </label> : <>
          <label className="admin-field">
            <span>{locale === 'id' ? 'Nama pengguna' : 'Username'}</span>
            <input autoComplete="username" name="username" required />
          </label>
          <label className="admin-field">
            <span>{locale === 'id' ? 'Kata sandi' : 'Password'}</span>
            <input autoComplete="current-password" name="password" required type={showPassword ? 'text' : 'password'} />
          </label>
          <button className="admin-compact-button studio-password-toggle" type="button" aria-pressed={showPassword}
            onClick={() => setShowPassword(value => !value)}>{showPassword
              ? (locale === 'id' ? 'Sembunyikan kata sandi' : 'Hide password')
              : (locale === 'id' ? 'Tampilkan kata sandi' : 'Show password')}</button>
          </>}
          <button className="admin-button admin-button--primary admin-login-submit" disabled={pending || !csrf} type="submit">
            {pending ? <LoaderCircle className="admin-spin" size={17} /> : <ShieldCheck size={17} />}
            {state === 'mfa' ? locale === 'id' ? 'Verifikasi kode' : 'Verify code' : locale === 'id' ? 'Masuk dengan aman' : 'Sign in securely'}
          </button>
        </form>
        <div className="admin-login-status" role="status">
          <span className="admin-status-dot" />
          {state === 'checking'
            ? locale === 'id' ? 'Memeriksa sesi aman...' : 'Checking secure session...'
            : state === 'mfa'
              ? locale === 'id' ? 'Masukkan kode dari aplikasi autentikator.' : 'Enter the code from your authenticator app.'
              : state === 'anonymous' && csrf
              ? locale === 'id' ? 'Autentikasi aman siap.' : 'Secure sign-in is ready.'
              : locale === 'id' ? 'Autentikasi tidak tersedia; tombol masuk dinonaktifkan.' : 'Authentication is unavailable; sign-in is disabled.'}
        </div>
        {error && <p className="admin-inline-error" role="alert">{error}</p>}
        {state === 'unavailable' && (
          <button className="admin-text-button" onClick={refresh} type="button">{locale === 'id' ? 'Coba periksa sesi lagi' : 'Retry session check'}</button>
        )}
        <p className="admin-login-note">{locale === 'id' ? 'Pendaftaran tidak tersedia. Akses hanya untuk pemilik portofolio.' : 'No registration is available. Access is restricted to the portfolio owner.'}</p>
      </section>
      <p className="admin-login-footer">{locale === 'id' ? 'Ruang kerja pemilik yang aman · Draf tetap privat' : 'Secure owner workspace · Drafts remain private'}</p>
    </main>
  )
}

function ProtectedLayout() {
  const session = useAdminSession()
  const location = useLocation()

  if (session.state === 'checking') {
    return <main className="admin-standalone"><div className="admin-checking"><LoaderCircle className="admin-spin" size={22} /> Checking owner session…</div></main>
  }
  if (session.state === 'anonymous' || session.state === 'mfa') {
    return <Navigate replace state={{ from: location.pathname }} to="/admin/login" />
  }
  if (session.state !== 'authenticated') {
    return <ServiceState
      detail={session.message ?? 'The BFF could not validate an owner session. Protected content remains closed.'}
      onRetry={session.refresh}
      title="Admin access is unavailable"
    />
  }

  return (
    <Suspense fallback={<main className="admin-standalone"><div className="admin-checking"><LoaderCircle className="admin-spin" size={22} /> Loading Portfolio Studio…</div></main>}>
      <CmsDashboardProvider>
        <AdminShell>
          <Suspense fallback={
            <div
              className="admin-page-skeleton"
              aria-busy="true"
            />
          }>
            <Outlet />
          </Suspense>
        </AdminShell>
      </CmsDashboardProvider>
    </Suspense>
  )
}

function AdminRoutes() {
  return (
    <Routes>
      <Route element={<LoginPage />} path="/admin/login" />
      <Route element={<ProtectedLayout />} path="/admin">
        <Route element={<AdminPages page="dashboard" />} index />
        <Route element={<AdminPages page="profile" />} path="profile" />
        <Route element={<AdminPages page="about" />} path="about" />
        <Route element={<AdminPages page="experience" />} path="experience" />
        <Route element={<AdminPages page="projects" />} path="projects" />
        <Route element={<AdminPages page="skills" />} path="skills" />
        <Route element={<AdminPages page="education" />} path="education" />
        <Route element={<AdminPages page="certificates" />} path="certificates" />
        <Route element={<AdminPages page="organization" />} path="organization" />
        <Route element={<AdminPages page="contact" />} path="contact" />
        <Route element={<AdminPages page="social" />} path="social" />
        <Route element={<AssetPages key="media" mode="media" />} path="media" />
        <Route element={<AssetPages key="cv" mode="cv" />} path="cv" />
        <Route element={<AdminPages page="settings" />} path="settings" />
        <Route element={<AdminPages page="security" />} path="security" />
      </Route>
      <Route element={<Navigate replace to="/admin" />} path="*" />
    </Routes>
  )
}

export default function AdminApp() {
  return (
    <AdminSessionProvider>
      <div className="portfolio-studio">
        <AdminRoutes />
      </div>
    </AdminSessionProvider>
  )
}
