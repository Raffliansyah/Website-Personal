import { createContext, useContext } from 'react'
import type { Locale } from '../i18n/messages'
import type { PortfolioProject } from './projects'
import type { Experience } from './experience'
import type { Skill, SkillCategoryId } from './skills'
import type { Certification } from './certifications'
import type { OrganizationExperience } from './organizations'

type Fields = Record<string, unknown>
export type PublishedRecord = { id: string; kind: string; slug: string | null; shared: Fields; text: Fields }
export type PublishedImage = { id: string; entity: string; role: string; position: number; alt: string; caption: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' }
const assetId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const imageUrl = (id: string) => `/api/public/v1/assets/image/${id}`

export function readAssetIndex(value: unknown): Pick<PortfolioSnapshot, 'images' | 'cv'> {
  const index = recordObject(value)
  const images = (Array.isArray(index?.images) ? index.images : []).flatMap((part: unknown): PublishedImage[] => {
    const image = recordObject(part)
    if (!image || typeof image.id !== 'string' || !assetId.test(image.id) ||
        typeof image.entity !== 'string' || !assetId.test(image.entity) || typeof image.role !== 'string' ||
        typeof image.position !== 'number' ||
        (image.mime !== 'image/jpeg' && image.mime !== 'image/png' && image.mime !== 'image/webp')) return []
    return [{ id: image.id, entity: image.entity, role: image.role, position: image.position,
      alt: field(image, 'alt'), caption: field(image, 'caption'), mime: image.mime }]
  })
  return { images, cv: typeof index?.cv === 'string' && assetId.test(index.cv) ? index.cv : null }
}

export type PortfolioSnapshot = {
  status: 'loading' | 'unavailable' | 'ready'
  records: readonly PublishedRecord[]
  images: readonly PublishedImage[]
  cv: string | null
  profile: { id: string; name: string; headline: string; intro: string } | null
}

export const PortfolioContext = createContext<PortfolioSnapshot>({ status: 'loading', records: [], images: [], cv: null, profile: null })
export const usePortfolio = () => useContext(PortfolioContext)
export const field = (data: Fields, key: string) => typeof data[key] === 'string' ? data[key] : ''
const localized = (value: string) => ({ en: value, id: value })
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
const https = (value: unknown) => {
  if (typeof value !== 'string') return ''
  try { return new URL(value).protocol === 'https:' ? value : '' } catch { return '' }
}
const period = (fields: Fields) => localized([field(fields, 'periodStart'), field(fields, 'periodEnd')].filter(Boolean).join(' – '))

export function recordObject(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : null
}

export function readPublishedRecords(value: unknown, locale: Locale): PublishedRecord[] {
  const root = recordObject(value)
  if (root?.schemaVersion !== 1 || root.locale !== locale || !Array.isArray(root.data)) throw new Error('Invalid public projection')
  return root.data.map((value: unknown) => {
    const item = recordObject(value)
    const data = recordObject(item?.data)
    const shared = recordObject(data?.shared)
    const text = recordObject(data?.[locale])
    if (!item || typeof item.id !== 'string' || typeof item.kind !== 'string' || !shared || !text) throw new Error('Invalid projection item')
    return { id: item.id, kind: item.kind, slug: typeof item.slug === 'string' ? item.slug : null, shared, text }
  })
}

export function usePublishedProjects(): readonly PortfolioProject[] {
  const { records, images } = usePortfolio()
  return records.flatMap(({ id, kind, slug, shared, text }): PortfolioProject[] => {
    if (kind !== 'project' || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return []
    const linked = images.filter(image => image.entity === id)
    return [{
      id, slug, name: field(text, 'title'), category: shared.category === 'personal' ? 'personal' : 'professional',
      featured: shared.featured === true, confidential: false,
      summary: localized(field(text, 'summary')), overview: localized(field(text, 'caseStudy') || field(text, 'description')),
      contribution: field(text, 'role') ? localized(field(text, 'role')) : null,
      technologies: strings(shared.technologies), featureKeys: [], features: strings(text.features), media: linked.map(image => ({ id: `${image.id}-${image.role}-${image.position}`, src: imageUrl(image.id),
        alt: localized(image.alt || field(text, 'title')), caption: localized(image.caption),
        cover: image.role === 'project_thumbnail' })),
      demoUrl: https(shared.demoUrl) || null, repositoryUrl: https(shared.repositoryUrl) || null, narrativePending: false,
    }]
  })
}

export function usePublishedProfile() {
  return usePortfolio().profile
}

export function usePublishedContact() {
  const { records } = usePortfolio()
  const fields = records.find(item => item.kind === 'contact')?.shared ?? {}
  const email = field(fields, 'email')
  const phone = field(fields, 'phone')
  return {
    email, phone, location: field(fields, 'location'),
    emailHref: /^[^\s@?]+@[^\s@?]+$/.test(email) ? `mailto:${email}` : '',
    phoneHref: /^\+?[\d\s()-]+$/.test(phone) ? `tel:${phone.replace(/[^+\d]/g, '')}` : '',
    linkedinHref: https(fields.linkedin), githubHref: https(fields.github),
  }
}

export function usePublishedExperience(): readonly Experience[] {
  const { records } = usePortfolio()
  return records.filter(item => item.kind === 'experience').map(({ id, shared, text }) => {
    const item = { id, period: period(shared), role: localized(field(text, 'role')),
      description: localized(field(text, 'summary')), stack: strings(shared.technologies) }
    return field(shared, 'client')
      ? { ...item, kind: 'client-placement', client: field(shared, 'client'), employment: localized(field(shared, 'relationship')) }
      : { ...item, kind: 'internship', organization: field(shared, 'company') }
  })
}

export function usePublishedSkills(): readonly Skill[] {
  const { records } = usePortfolio()
  return records.filter(item => item.kind === 'skill').map(({ id, shared, text }) => ({
    id, name: field(text, 'name'), category: (['frontend', 'backend', 'database', 'devops', 'tools'] as const).find(category => category === shared.category) as SkillCategoryId | undefined ?? 'tools',
    description: localized(field(text, 'description')), experience: 'both', icon: field(shared, 'icon'),
    relatedProjects: strings(shared.relatedProjects),
  }))
}

export function usePublishedCertifications(): readonly Certification[] {
  const { records, images } = usePortfolio()
  return records.filter(item => item.kind === 'certification').map(({ id, shared, text }) => {
    const image = images.find(item => item.entity === id && item.role === 'certificate_image')
    return {
    id, title: localized(field(text, 'name')), issuer: field(shared, 'issuer'), issuedAt: field(shared, 'issueDate'),
    credentialId: field(shared, 'credentialId'), verificationUrl: https(shared.verificationUrl),
    asset: image ? { src: imageUrl(image.id), type: image.mime, downloadable: shared.downloadAvailable === true,
      alt: localized(image.alt || field(text, 'name')), caption: localized(image.caption) } : undefined,
    }
  })
}

export function usePublishedOrganizations(): readonly OrganizationExperience[] {
  const { records } = usePortfolio()
  return records.filter(item => item.kind === 'organization').map(({ id, shared, text }) => ({
    id, name: field(shared, 'name'), description: localized(field(text, 'summary')), role: localized(field(text, 'role')),
    period: period(shared), tags: strings(text.contributions),
  }))
}
