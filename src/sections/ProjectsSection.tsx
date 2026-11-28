import { useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Award, Code2, Layers3 } from 'lucide-react';
import { Link } from 'react-router';
import { usePublishedProjects } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import Reveal from '../components/ui/Reveal';
import ProjectCard from '../components/projects/ProjectCard';
import ProjectCover from '../components/projects/ProjectCover';

export default function ProjectsSection() {
  const projects = usePublishedProjects();
  const { locale, t } = useLocale();
  const reduced = useReducedMotion();
  const rail = useRef<HTMLDivElement>(null);
  const featured = projects.find(project => project.featured);
  const ordered = projects.filter(project => !project.featured);

  function advance(direction: -1 | 1) {
    const list = rail.current;
    if (!list) return;
    const end = list.scrollWidth - list.clientWidth;
    const cardWidth = list.firstElementChild?.getBoundingClientRect().width ?? list.clientWidth;
    const distance = cardWidth + (parseFloat(getComputedStyle(list).columnGap) || 0);
    const target = direction === 1 && list.scrollLeft >= end - 4 ? 0
      : direction === -1 && list.scrollLeft <= 4 ? end : list.scrollLeft + direction * distance;
    list.scrollTo({ left: target, behavior: reduced ? 'instant' : 'smooth' });
  }

  return (
    <section aria-labelledby="projects-title" className="page-section projects-section work-exhibition section-shell" id="projects">
      <Reveal className="portfolio-title"><h2 id="projects-title">{t('projectsTitle')}</h2></Reveal>
      <nav className="work-index" aria-label={t('navProjects')}>
        <a href="#project-rail"><Code2 aria-hidden="true" size={18} />{t('navProjects')}</a>
        <a href="#credentials"><Award aria-hidden="true" size={18} />{t('navCredentials')}</a>
        <a href="#skills"><Layers3 aria-hidden="true" size={18} />{t('navSkills')}</a>
      </nav>
      {featured && <Reveal className="feature-editorial">
        <div className="feature-editorial-media"><ProjectCover project={featured} /></div>
        <div className="feature-editorial-copy">
          <p className="eyebrow">{t('featuredLabel')}</p>
          <h3>{featured.name}</h3>
          <p>{featured.summary[locale]}</p>
          {featured.contribution && <p>{featured.contribution[locale]}</p>}
          <div className="feature-pills">{featured.featureKeys.map(key => <span key={key}>{t(key)}</span>)}{featured.features?.map(feature => <span key={feature}>{feature}</span>)}</div>
          <p className="feature-stack">{featured.technologies.join(' · ')}</p>
          <div className="featured-project-actions">
            <Link className="button button--primary" to={`/projects/${featured.slug}`}>{t('viewCaseStudy')} <ArrowUpRight aria-hidden="true" size={16} /></Link>
            {featured.demoUrl && <a className="text-link" href={featured.demoUrl} target="_blank" rel="noreferrer">{t('liveDemo')}</a>}
            {featured.repositoryUrl && <a className="text-link" href={featured.repositoryUrl} target="_blank" rel="noreferrer">{t('github')}</a>}
          </div>
        </div>
      </Reveal>}
      <div className="exhibition-stage">
      <div className="exhibition-controls">
        <div>
          <button className="icon-control" type="button" aria-label={t('previous')} onClick={() => advance(-1)}><ArrowLeft aria-hidden="true" size={17} /></button>
          <button className="icon-control" type="button" aria-label={t('next')} onClick={() => advance(1)}><ArrowRight aria-hidden="true" size={17} /></button>
        </div>
      </div>
      <div
        aria-label={t('navProjects')}
        aria-roledescription={locale === 'id' ? 'galeri' : 'gallery'}
        className="exhibition-rail"
        id="project-rail"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            advance(event.key === 'ArrowRight' ? 1 : -1);
          }
        }}
        ref={rail}
        role="region"
        tabIndex={0}
      >
        {ordered.map((project, index) => <ProjectCard key={project.id} project={project} index={index} />)}
      </div>
      </div>
      <Link className="text-link exhibition-all" to="/projects">{t('viewAllProjects')} <ArrowUpRight aria-hidden="true" size={15} /></Link>
    </section>
  );
}
