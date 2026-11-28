import { GraduationCap, ArrowDownRight } from 'lucide-react';
import { profile } from '../data/profile';
import { useLocale } from '../i18n/useLocale';
import Reveal from '../components/ui/Reveal';
import { Link } from 'react-router';
import { projects } from '../data/projects';
import BrandIcon from '../components/ui/BrandIcon';

export default function AboutSection() {
  const { locale, t } = useLocale();
  const featuredProject = projects.find((project) => project.featured);

  return (
    <section aria-labelledby="about-title" className="page-section bio-chapter section-shell" id="about">
      <Reveal className="about-page-title"><h2 id="about-title">{locale === 'id' ? 'Tentang Saya' : 'About Me'}</h2></Reveal>
      <Reveal className="bio-introduction">
        <div className="bio-focus">
          <p className="eyebrow">{t('technicalFocusLabel')}</p>
          <div className="about-tech-list">
            {featuredProject?.technologies.slice(0, 6).map((technology) => (
              <span className="project-tech" key={technology}>
                <BrandIcon fallback="backend" name={technology} size={16} />
                {technology}
              </span>
            ))}
          </div>
        </div>
        <div className="bio-copy">
          <p>{t('aboutSummary')}</p>
          <div className="about-background">
            <p className="eyebrow">{t('aboutBackgroundLabel')}</p>
            <p>{t('aboutBackground')}</p>
          </div>
          <Link className="text-link" to="/#projects">{t('viewProjects')}<ArrowDownRight aria-hidden="true" size={16} /></Link>
        </div>
      </Reveal>
    </section>
  );
}

export function EducationChapter() {
  const { locale, t } = useLocale();
  return (
    <section className="education-chapter section-shell" aria-labelledby="education-title">
      <Reveal>
        <h2 id="education-title">{t('educationLabel')}</h2>
        <div className="bio-education">
          <GraduationCap aria-hidden="true" size={23} />
          <div><h3>{profile.education.institution}</h3><p>{profile.education.degree[locale]} · {profile.education.field[locale]}</p></div>
          <a href="#experience" className="text-link" aria-label={t('navExperience')}><ArrowDownRight aria-hidden="true" size={17} /></a>
        </div>
      </Reveal>
    </section>
  );
}
