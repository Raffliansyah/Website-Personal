export type AdminSession =
  | Readonly<{ state: 'anonymous'; csrf?: string }>
  | Readonly<{ state: 'mfa'; csrf: string }>
  | Readonly<{ state: 'authenticated'; csrf: string }>
  | Readonly<{ state: 'unavailable'; message: string }>

export type CmsContentKind =
  | 'profile' | 'about' | 'experience' | 'project' | 'skill' | 'education' | 'certification'
  | 'organization' | 'contact' | 'site' | 'media' | 'cv'

export type CmsRecord = Readonly<{
  id: string
  kind: string
  title?: string
  slug?: string
  status?: string
  sortOrder?: number
  lockVersion?: number
  payload?: Readonly<Record<string, unknown>>
}>

export type CmsListResult = Readonly<{
  items: readonly CmsRecord[]
  page: number
  pageSize: number
  total: number
}>

export type CmsDashboard = Readonly<{
  counts: Readonly<Record<string, number>>
  recentActivity: readonly Readonly<Record<string, unknown>>[]
  publicationGeneration: number
}>

export class AdminApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(
    message: string,
    status: number,
    code: string,
  ) {
    super(message)
    this.name = 'AdminApiError'
    this.status = status
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseCmsRecord(value: unknown): CmsRecord | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.kind !== 'string') return undefined
  if (value.payload != null && !isRecord(value.payload)) return undefined
  return {
    id: value.id,
    kind: value.kind,
    ...(typeof value.title === 'string' ? { title: value.title } : {}),
    ...(typeof value.slug === 'string' ? { slug: value.slug } : {}),
    ...(typeof value.status === 'string' ? { status: value.status } : {}),
    ...(typeof value.sortOrder === 'number' ? { sortOrder: value.sortOrder } : {}),
    ...(typeof value.lockVersion === 'number' ? { lockVersion: value.lockVersion } : {}),
    ...(isRecord(value.payload) ? { payload: value.payload } : {}),
  }
}

async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json() as unknown
  } catch {
    return null
  }
}

async function requestJson(
  path: string,
  options: Readonly<{ method?: string; csrf?: string; body?: unknown }> = {},
): Promise<unknown> {
  const headers = new Headers({ Accept: 'application/json' })
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.csrf) headers.set('X-CSRF-Token', options.csrf)

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const payload = await responseJson(response)
  if (!response.ok) {
    const root = isRecord(payload) && isRecord(payload.error) ? payload.error : undefined
    throw new AdminApiError(
      typeof root?.message === 'string' ? root.message : 'The admin service is unavailable.',
      response.status,
      typeof root?.code === 'string' ? root.code : 'REQUEST_FAILED',
    )
  }
  return payload
}

export async function readAdminSession(): Promise<AdminSession> {
  try {
    const payload = await requestJson('/api/admin/v1/auth/session')
    if (!isRecord(payload)) return { state: 'unavailable', message: 'Unexpected session response.' }
    if (payload.state === 'anonymous') {
      return { state: 'anonymous', ...(typeof payload.csrf === 'string' ? { csrf: payload.csrf } : {}) }
    }
    if ((payload.state === 'authenticated' || payload.state === 'mfa') && typeof payload.csrf === 'string' && payload.csrf.length > 0) {
      return { state: payload.state, csrf: payload.csrf }
    }
    return { state: 'unavailable', message: 'The session response is not recognized.' }
  } catch (error) {
    return {
      state: 'unavailable',
      message: error instanceof Error ? error.message : 'The admin service is unavailable.',
    }
  }
}

export function signIn(username: string, password: string, csrf?: string) {
  if (!csrf) throw new AdminApiError('A server-issued sign-in token is required.', 503, 'AUTH_UNAVAILABLE')
  return requestJson('/api/admin/v1/auth/login', {
    method: 'POST',
    csrf,
    body: { username, password },
  })
}

export function verifySignIn(code: string, csrf: string) {
  return requestJson('/api/admin/v1/auth/mfa', { method: 'POST', csrf, body: { code } })
}

export function signOut(csrf: string) {
  return requestJson('/api/admin/v1/auth/logout', { method: 'POST', csrf, body: {} })
}

export function requestAssets(action: string, csrf: string, body?: unknown) {
  return requestJson(`/api/admin/v1/cms/assets/${action}`, body === undefined ? {} : { method: 'POST', csrf, body })
}

export async function importCmsDraft(entry: unknown, csrf: string) {
  const result = await requestJson('/api/admin/v1/cms/import', { method: 'POST', csrf, body: entry })
  if (!isRecord(result) || (result.status !== 'created' && result.status !== 'skipped')) {
    throw new AdminApiError('Invalid import result.', 502, 'INVALID_RESPONSE')
  }
  return result.status
}

export async function readCmsDashboard(): Promise<CmsDashboard> {
  const payload = await requestJson('/api/admin/v1/cms/dashboard')
  if (!isRecord(payload) || !isRecord(payload.counts) || !Array.isArray(payload.recentActivity) ||
      typeof payload.publicationGeneration !== 'number' ||
      Object.values(payload.counts).some(value => typeof value !== 'number')) {
    throw new AdminApiError('The dashboard response has an invalid shape.', 502, 'INVALID_RESPONSE')
  }
  const counts: Record<string, number> = {}
  for (const [key, value] of Object.entries(payload.counts)) {
    if (typeof value !== 'number') throw new AdminApiError('The dashboard response has an invalid count.', 502, 'INVALID_RESPONSE')
    counts[key] = value
  }
  const recentActivity = payload.recentActivity.filter(isRecord)
  return {
    counts,
    recentActivity,
    publicationGeneration: payload.publicationGeneration,
  }
}

async function readCmsListPage(kind: CmsContentKind, page: number): Promise<CmsListResult> {
  const path = kind === 'profile'
    ? '/api/admin/v1/cms/profile'
    : kind === 'media' || kind === 'cv'
      ? `/api/admin/v1/cms/${kind}`
      : `/api/admin/v1/cms/content/${kind}${page === 1 ? '' : `/page/${page}`}`
  const payload = await requestJson(path)
  if (!isRecord(payload) || !Array.isArray(payload.items) ||
      typeof payload.page !== 'number' || typeof payload.pageSize !== 'number' || typeof payload.total !== 'number') {
    throw new AdminApiError('The content list response has an invalid shape.', 502, 'INVALID_RESPONSE')
  }
  const items = payload.items.map(parseCmsRecord)
  if (items.some(item => item === undefined)) {
    throw new AdminApiError('The content list response has an invalid item.', 502, 'INVALID_RESPONSE')
  }
  return {
    items: items.filter((item): item is CmsRecord => item !== undefined),
    page: payload.page,
    pageSize: payload.pageSize,
    total: payload.total,
  }
}

export async function listCmsContent(kind: CmsContentKind): Promise<CmsListResult> {
  const first = await readCmsListPage(kind, 1)
  if (kind === 'profile' || kind === 'media' || kind === 'cv' || first.items.length >= first.total) return first
  const pages = Math.min(101, Math.ceil(first.total / first.pageSize))
  const items = [...first.items]
  for (let page = 2; page <= pages; page++) {
    const result = await readCmsListPage(kind, page)
    items.push(...result.items)
  }
  return { ...first, items }
}

export async function readCmsContent(kind: CmsContentKind, id: string): Promise<CmsRecord> {
  if (kind === 'profile') {
    const { items } = await readCmsListPage(kind, 1)
    const profile = items.find(item => item.id === id)
    if (!profile) throw new AdminApiError('The profile was not found.', 404, 'NOT_FOUND')
    return profile
  }
  const result = parseCmsRecord(await requestJson(`/api/admin/v1/cms/content/${kind}/${encodeURIComponent(id)}`))
  if (!result) throw new AdminApiError('The content response has an invalid shape.', 502, 'INVALID_RESPONSE')
  return result
}

export function mutateCmsContent(
  kind: CmsContentKind,
  operation: 'create' | 'save-draft' | 'publish' | 'unpublish' | 'archive' | 'restore' | 'reorder' | 'start',
  body: Readonly<Record<string, unknown>>,
  csrf: string,
  id?: string,
) {
  let path: string
  if (kind === 'cv') {
    if (operation === 'create') {
      path = '/api/admin/v1/cms/cv'
    } else if (operation === 'publish' || operation === 'unpublish') {
      const locale = body.locale
      if (locale !== 'en' && locale !== 'id') {
        throw new AdminApiError('A CV locale is required for activation.', 400, 'INVALID_CV_LOCALE')
      }
      path = `/api/admin/v1/cms/cv/${locale}/${operation === 'publish' ? 'activate' : 'withdraw'}`
    } else {
      throw new AdminApiError('This CV operation is not part of the current API contract.', 501, 'CV_OPERATION_UNAVAILABLE')
    }
  } else {
    path = kind === 'profile'
        ? '/api/admin/v1/cms/profile'
        : kind === 'media'
          ? `/api/admin/v1/cms/media${id ? `/${encodeURIComponent(id)}` : ''}${['archive', 'restore'].includes(operation) ? `/${operation}` : ''}`
          : `/api/admin/v1/cms/content/${kind}${id ? `/${encodeURIComponent(id)}` : ''}${['publish', 'unpublish', 'archive', 'restore', 'start', 'reorder'].includes(operation) ? `/${operation}` : ''}`
  }
  const method = operation === 'save-draft' ? 'PATCH' : 'POST'
  return requestJson(path, { method, csrf, body: kind === 'profile' ? { ...body, id, action: operation } : body })
}
