import { m, useReducedMotion } from 'motion/react';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router';
import type { PortfolioProject } from '../../data/projects';
import { useLocale } from '../../i18n/useLocale';
import BrandIcon from '../ui/BrandIcon';
import ProjectCover from './ProjectCover';

interface ProjectCardProps {
  project: PortfolioProject;
  index?: number;
}

export default function ProjectCard({ project, index = 0 }: ProjectCardProps) {
  const { locale, t } = useLocale();
  const reduceMotion = useReducedMotion();
  const label = project.category === 'personal' ? t('personalProject') : t('professionalProject');

  return (
    <m.article
      className={`project-card${project.featured ? ' project-card--featured' : ''}`}
      initial={reduceMotion ? false : { opacity: 1, y: 18 }}
      transition={{ duration: reduceMotion ? 0 : 0.55, delay: Math.min(index * 0.06, 0.24) }}
      viewport={{ once: true, amount: 0.12 }}
      whileInView={{ opacity: 1, y: 0 }}
      whileHover={reduceMotion ? undefined : { y: -5 }}
    >
      <Link aria-label={`${t('viewCaseStudy')}: ${project.name}`} className="project-card-art-link" to={`/projects/${project.slug}`}>
        <ProjectCover compact project={project} />
      </Link>
      <div className="project-card-content">
        <div className="project-card-meta">
          <span className={`project-type project-type--${project.category}`}>{label}</span>
          {project.confidential && (
            <span className="confidential-note">
              <LockKeyhole aria-hidden="true" size={13} /> {t('confidentialLabel')}
            </span>
          )}
        </div>
        <h3><Link to={`/projects/${project.slug}`}>{project.name}</Link></h3>
        <p>{project.summary[locale]}</p>
        {project.contribution && <p className="project-contribution">{project.contribution[locale]}</p>}
        <div aria-label={t('architectureLabel')} className="project-tech-list" role="list">
          {project.technologies.slice(0, project.featured ? 7 : 4).map((technology) => (
            <span className="project-tech" key={technology} role="listitem">
              <BrandIcon fallback="backend" name={technology} size={14} />
              {technology}
            </span>
          ))}
          {project.technologies.length > (project.featured ? 7 : 4) && (
            <span className="project-tech-extra" role="listitem">+{project.technologies.length - (project.featured ? 7 : 4)}</span>
          )}
        </div>
        <Link className="text-link" to={`/projects/${project.slug}`}>
          {t('viewCaseStudy')} <ArrowUpRight aria-hidden="true" size={16} />
        </Link>
      </div>
    </m.article>
  );
}
