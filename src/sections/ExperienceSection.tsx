import { m, useReducedMotion } from 'motion/react';
import { ChevronDown, BriefcaseBusiness, Building2 } from 'lucide-react';
import { usePublishedExperience } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import SectionHeading from '../components/layout/SectionHeading';
import BrandIcon from '../components/ui/BrandIcon';
import { usePublishedProjects } from '../data/published';
import { Link } from 'react-router';

export default function ExperienceSection() {
  const experience = usePublishedExperience();
  const projects = usePublishedProjects();
  const { locale, t } = useLocale();
  const reduceMotion = useReducedMotion();

  if (!experience.length) return null;

  return (
    <section aria-labelledby="experience-title" className="page-section experience-section section-shell" id="experience">
      <SectionHeading description="experienceBody" eyebrow="experienceEyebrow" headingId="experience-title" number="02" title="experienceTitle" />
      <div className="experience-timeline">
        <m.span
          aria-hidden="true"
          className="timeline-progress"
          initial={{ scaleY: 0 }}
          transition={{ duration: reduceMotion ? 0 : 1.1, ease: [0.2, 0.75, 0.25, 1] }}
          viewport={{ once: true, amount: 0.1 }}
          whileInView={{ scaleY: 1 }}
        />
        {experience.map((item, index) => (
          <m.article
            className="experience-item"
            initial={reduceMotion ? false : { opacity: 1, x: -18 }}
            key={item.id}
            transition={{ duration: reduceMotion ? 0 : 0.55, delay: index * 0.1 }}
            viewport={{ once: true, amount: 0.22 }}
            whileInView={{ opacity: 1, x: 0 }}
          >
            <div className="experience-marker">
              <span>{String(index + 1).padStart(2, '0')}</span>
              <i aria-hidden="true" />
            </div>
            <div className="experience-period">{item.period[locale]}</div>
            <details className="experience-card" name="career" open={index === 0}>
              <summary>
              <div className="experience-card-top">
                <span className="experience-kind">
                  {item.kind === 'client-placement' ? <BriefcaseBusiness aria-hidden="true" size={15} /> : <Building2 aria-hidden="true" size={15} />}
                  {item.kind === 'client-placement' ? t('professionalProject') : t('internshipLabel')}
                </span>
                <ChevronDown aria-hidden="true" className="experience-direction" size={19} />
              </div>
              <h3>{item.role[locale]}</h3>
              {item.kind === 'client-placement' ? (
                <div className="employment-attribution">
                  <p><span>{t('clientLabel')}</span><strong>{item.client}</strong></p>
                  <p><span>{t('employmentLabel')}</span><strong>{item.employment[locale]}</strong></p>
                </div>
              ) : (
                <p className="experience-organization">{item.organization}</p>
              )}
              </summary>
              <div className="experience-expanded">
              <p className="experience-description">{item.description[locale]}</p>
              <div className="skill-project-links">
                {projects.filter(project => (item.kind === 'client-placement' ? ['orms', 'ams-fast'] : ['digital-archive']).includes(project.id))
                  .map(project => <Link key={project.id} to={`/projects/${project.slug}`}>{project.name}</Link>)}
              </div>
              <div aria-label={t('stackLabel')} className="experience-stack" role="list">
                {item.stack.map((technology) => (
                  <span key={technology} role="listitem">
                    <BrandIcon fallback="backend" name={technology} size={14} />
                    {technology}
                  </span>
                ))}
              </div>
              </div>
            </details>
          </m.article>
        ))}
      </div>
    </section>
  );
}
