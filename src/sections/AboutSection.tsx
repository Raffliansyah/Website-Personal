import { GraduationCap, ArrowDownRight } from 'lucide-react';
import { useLocale } from '../i18n/useLocale';
import Reveal from '../components/ui/Reveal';
import { Link } from 'react-router';
import { field, usePortfolio, usePublishedProjects } from '../data/published';
import BrandIcon from '../components/ui/BrandIcon';

export default function AboutSection() {
  const projects = usePublishedProjects();
  const { t } = useLocale();
  const { records } = usePortfolio();
  const about = records.find(row => row.kind === 'about')?.text;
  const featuredProject = projects.find((project) => project.featured);

  if (!about) return null;

  return (
    <section aria-labelledby="about-title" className="page-section bio-chapter section-shell" id="about">
      <Reveal className="about-page-title"><h2 id="about-title">{field(about, 'title')}</h2></Reveal>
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
          <p>{field(about, 'body')}</p>
          <div className="about-background">
            <p className="eyebrow">{t('aboutBackgroundLabel')}</p>
            <p>{field(about, 'professionalBackground')}</p>
          </div>
          <Link className="text-link" to="/#projects">{t('viewProjects')}<ArrowDownRight aria-hidden="true" size={16} /></Link>
        </div>
      </Reveal>
    </section>
  );
}

export function EducationChapter() {
  const { t } = useLocale();
  const { records } = usePortfolio();
  const education = records.filter(row => row.kind === 'education');
  if (!education.length) return null;
  return (
    <section className="education-chapter section-shell" aria-labelledby="education-title">
      <Reveal>
        <h2 id="education-title">{t('educationLabel')}</h2>
        {education.map(({ id, shared, text }) => (
          <div className="bio-education" key={id}>
            <GraduationCap aria-hidden="true" size={23} />
            <div><h3>{field(shared, 'institution') || field(text, 'title')}</h3><p>{[field(shared, 'degree'), field(shared, 'major')].filter(Boolean).join(' · ')}</p><p>{field(text, 'summary') || field(text, 'description')}</p></div>
          </div>
        ))}
      </Reveal>
    </section>
  );
}
