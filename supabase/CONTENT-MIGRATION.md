# Content migration readiness

The source inventory below records fields, not personal values. No real content
is included in the fixture runner. Only the profile v1 writer exists today.
Other target names describe proposed contracts, not available API fields.

| Source and field | Intended kind and field | Locale / requirement | Support and review gate |
| --- | --- | --- | --- |
| src/sections/HeroSection.tsx h1 | profile `shared.name` | Shared, required | Supported for drafts. Verify display name and owner consent. |
| Hero badge and profile-box role | profile `en.headline`, `id.headline` | Both required | Supported after the owner reconciles the differing labels and approves both translations. Plain text, max 240 characters. |
| Hero introductory paragraph | profile `en.intro`, `id.intro` | Both required | Supported as plain text up to 4,000 characters. Verify employer/vendor phrasing, enterprise claims and technology list. Do not synthesize missing translations. |
| Hero CTA href/label, card tech and decorative code | site navigation and optional profile presentation | Labels bilingual, allowlisted target shared | Deferred. Keep UI-only decoration out of seed. |
| src/sections/AboutSection.tsx label, heading, narrative | about label, title, body | Bilingual, body required for About | Deferred. Verify degree and professional claims. |
| About stats strong and label | about/statistics value and localized label | Shared value, bilingual label, optional | Deferred. Verify dates, counting rules, project/technology totals and permission to display GPA. |
| src/data/experience.ts id, organization, period | experience source key, organization, normalized dates | Shared; key and core dates required | Deferred. Confirm employer, vendor and client distinctions, dates and current status. Preserve source key for dedup. |
| Experience role, description, stack | experience role, summary, technology reference | Role and summary bilingual. Stack shared and optional. | Deferred. Verify responsibilities and confidential claims. Resolve technologies after taxonomy exists. |
| src/data/projects.ts id, label, title, desc, stack | project source key/slug, badge, title, summary and skill references | Key/slug shared, title/summary bilingual required, label and stack optional | Deferred. Review case-study and enterprise confidentiality; reserve stable slug and map pinned relationships only after schema support. |
| src/data/skills.ts exported tech list/groups | skill and skill category stable key/name/category/order | Shared key/order, bilingual label where applicable | Deferred. Deduplicate synonyms and confirm proficiency claims. |
| About degree text | education credential, institution, period and summary | Shared institution/dates, bilingual credential/summary | No independent education record found in active modules. Deferred pending verified source evidence. |
| src/data/organizations.ts id, name, period, role, desc, tags | organization source key, name, period, role, summary and tags | Shared identity/dates; bilingual role/summary and labels | Deferred. Verify roles and dates. |
| src/data/certifications.ts id, title, description | certification source key, credential title and summary | Shared key, bilingual title/summary | Deferred. Verify issuer, award date and evidence before mapping optional metadata. |
| src/data/contact.ts emailHref/linkedinHref; inline phone/social links in sections | contact channels and social links | Shared destinations, bilingual labels, optional | Deferred. Get consent for each channel, allowlist protocol, discard placeholders. No contact values in fixture/report. |
| Hero profile.webp import and alt | profile_photo media asset and localized alt | Shared image, bilingual alt, optional | Metadata only at present. Verify photo rights, EXIF/privacy, checksum and final validation. No provider upload or public delivery. |
| index.html lang/title/favicon; Header/Footer labels/anchors | site default locale, SEO title, navigation/footer and brand asset | Locale and routes shared; SEO and labels bilingual | Deferred. Verify canonical/hreflang, remove placeholder text, preserve legacy anchors. Existing theme preference remains UI configuration. |
| No verified CV input in active modules | cv_version / cv_activation | Shared or distinct EN/ID version; optional | Hold until owner approves PDF and delivery. Initial import inactive. |
| assets/, index.txt, website-demo-image/, other src/assets and public icons | legacy/reference inventory | Optional | Review provenance and allowed usage. Do not import internal banking screenshots, third-party logos, or mock assets without clearance. Preserve repository LICENSE and applicable attribution. |

## Draft-only import

Obtain owner approval for a versioned allowlist. Preserve stable source IDs
and normalized route keys. Dry-run maps fields deterministically, validates
schema/locale and emits duplicate, missing translation, unsafe link, permission,
and conflict reports without writes. For the same source version and mapping,
reuse its operation identity/fingerprint and reject changed content under the
same identity. Reconcile conflicts against the current draft lock/edit version.
Apply supported kinds through the approved scoped writer; do not bypass missing
modules with privileged INSERTs. Media starts private and needs verified object
bytes and permission. Treat CV slots as inactive. Publication is a separate
approval and action-bound operation.

## Outage and withdrawal

Use a versioned evergreen shell containing only separately approved static
text. Withdrawable dynamic content, unpublished/draft rows, private media,
CV bytes and permanent CV URLs stay out of offline fallbacks. Revalidate on
focus/reconnect/back-forward and discard stale responses. If current
eligibility cannot be determined, serve the safe shell or the correct route
503 and omit the affected content. Future Preview must prove no-store,
withdrawal across HTML/JSON and the broker, and real HTTP status behavior.
