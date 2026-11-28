import { readFileSync, writeFileSync } from 'node:fs'
import { aboutSource, profile } from '../src/data/profile.ts'
import { projects } from '../src/data/projects.ts'
import { experience } from '../src/data/experience.ts'
import { organizations } from '../src/data/organizations.ts'
import { certifications } from '../src/data/certifications.ts'
import { skills } from '../src/data/skills.ts'
import { contact } from '../src/data/contact.ts'


const entries = []
const rejected = []
function add(kind, id, shared, en, idText, slug = null) {
  entries.push({ source: `portfolio-v2:${kind}:${id}`, kind, slug, sortOrder: entries.length, payload: { shared, en, id: idText } })
}
const languages = (item, fields) => Object.fromEntries(['en', 'id'].map(locale =>
  [locale, Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, item[value][locale]]))]))
const bilingual = (kind, id, shared, item, fields, slug) => {
  const { en, id: indonesian } = languages(item, fields)
  add(kind, id, shared, en, indonesian, slug)
}
bilingual('profile', 'profile', { name: profile.name }, profile, { headline: 'role', intro: 'introduction' })
add('about', 'about', {}, { title: 'About Me', body: aboutSource.en.aboutSummary, professionalBackground: aboutSource.en.aboutBackground },
  { title: 'Tentang Saya', body: aboutSource.id.aboutSummary, professionalBackground: aboutSource.id.aboutBackground })
add('education', 'education', { institution: profile.education.institution, degree: profile.education.degree.en, major: profile.education.field.en },
  { summary: profile.education.field.en, academicInfo: profile.education.gpa },
  { summary: profile.education.field.id, academicInfo: profile.education.gpa })
for (const item of experience) {
  bilingual('experience', item.id, { company: item.kind === 'internship' ? item.organization : item.client,
    ...(item.kind === 'client-placement' ? { client: item.client, relationship: item.employment.en } : {}),
    technologies: item.stack }, item, { role: 'role', summary: 'description' })
}
for (const item of projects) {
  if (item.confidential) {
    rejected.push({ source: `portfolio-v2:project:${item.id}`, reason: 'Confidential project requires separate content review.' })
    continue
  }
  bilingual('project', item.id, { category: item.category, technologies: item.technologies, featured: item.featured,
    demoUrl: item.demoUrl ?? undefined, repositoryUrl: item.repositoryUrl ?? undefined },
  item, { summary: 'summary', description: 'overview' }, item.slug)
  entries.at(-1).payload.en.title = item.name
  entries.at(-1).payload.id.title = item.name
}
for (const item of skills) bilingual('skill', item.id, { category: item.category, icon: item.icon, relatedProjects: item.relatedProjects },
  { ...item, title: { en: item.name, id: item.name } }, { name: 'title', description: 'description' })
for (const item of certifications) {
  if (!item.issuer) {
    rejected.push({ source: `portfolio-v2:certification:${item.id}`, reason: 'Issuer is missing.' })
    continue
  }
  bilingual('certification', item.id, { issuer: item.issuer, credentialId: item.credentialId,
    verificationUrl: item.verificationUrl }, item, { name: 'title' })
}
for (const item of organizations) bilingual('organization', item.id, { name: item.name }, item, { role: 'role', summary: 'description' })
add('contact', 'contact', { email: contact.email, phone: contact.phone, location: contact.location,
  linkedin: contact.linkedinHref, github: contact.githubHref, showEmail: true, showPhone: true,
  showLocation: true, showLinkedIn: true, showGithub: true }, { title: 'Contact' }, { title: 'Kontak' })

const options = process.argv.slice(2)
if (options.length % 2 || options.some((value, i) => i % 2 === 0 && !['--inventory', '--out'].includes(value))) {
  throw new Error('Usage: portfolio-import.mjs [--inventory sources.json] [--out manifest.local]')
}
const inventoryIndex = options.indexOf('--inventory')
const outputIndex = options.indexOf('--out')
const inventoryPath = inventoryIndex < 0 ? undefined : options[inventoryIndex + 1]
const outputPath = outputIndex < 0 ? undefined : options[outputIndex + 1]
const inventory = inventoryPath ? JSON.parse(readFileSync(inventoryPath, 'utf8')) : []
if (!Array.isArray(inventory) || inventory.some(key => typeof key !== 'string')) throw new Error('Expected array of existing source keys')
const existing = new Set(inventory)
const created = entries.filter(entry => !existing.has(entry.source))
const skipped = entries.filter(entry => existing.has(entry.source))
if (outputPath) {
  if (!outputPath.endsWith('.local')) throw new Error('Manifest must use an ignored .local suffix')
  writeFileSync(outputPath, JSON.stringify({ schemaVersion: 1, entries: created }, null, 2), { flag: 'wx' })
}
process.stdout.write(JSON.stringify({ inventory: inventoryPath ? 'provided' : 'empty assumption',
  create: created.map(entry => entry.source), skip: skipped.map(entry => entry.source), rejected }, null, 2) + '\n')
