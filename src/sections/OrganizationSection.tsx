import { m, useReducedMotion } from 'motion/react';
import { AudioLines, Image, Tent } from 'lucide-react';
import { usePublishedOrganizations } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import SectionHeading from '../components/layout/SectionHeading';

export default function OrganizationSection() {
  const organizations = usePublishedOrganizations();
  const { locale, t } = useLocale();
  const reduceMotion = useReducedMotion();

  if (!organizations.length) return null;

  return (
    <section aria-labelledby="community-title" className="page-section community-section section-shell" id="community">
      <SectionHeading description="communityBody" eyebrow="communityEyebrow" headingId="community-title" number="06" title="communityTitle" />
      <div className="community-list">
        {organizations.map((organization, index) => (
          <m.article
            className="community-row"
            initial={reduceMotion ? false : { opacity: 1, x: index % 2 ? 14 : -14 }}
            key={organization.id}
            transition={{ duration: reduceMotion ? 0 : 0.5, delay: index * 0.08 }}
            viewport={{ once: true, amount: 0.2 }}
            whileInView={{ opacity: 1, x: 0 }}
          >
            <div className="community-row-icon">{organization.id === 'unas-choir'
              ? <AudioLines aria-hidden="true" size={54} strokeWidth={1} />
              : <Tent aria-hidden="true" size={54} strokeWidth={1} />}</div>
            <div className="community-row-main">
              <span className="eyebrow">{organization.period[locale]}</span>
              <h3>{organization.name}</h3>
              <p>{organization.description[locale]}</p>
            </div>
            <div className="community-row-role">
              <strong>{organization.role[locale]}</strong>
            </div>
            {organization.photos?.length ? <div aria-label={t('communityMediaLabel')} className="community-photos">
              {organization.photos.map(photo => <img key={photo.src} alt={photo.alt[locale]} src={photo.src} loading="lazy" />)}
            </div> : <div aria-hidden="true" className="community-media-ready"><Image size={17} /><span>{t('communityMediaLabel')}</span></div>}
          </m.article>
        ))}
      </div>
    </section>
  );
}
