import { ArrowLeft, ArrowUpRight, LockKeyhole } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router';
import { usePortfolio, usePublishedProjects } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import BrandIcon from '../components/ui/BrandIcon';
import ProjectCover from '../components/projects/ProjectCover';
const ProjectMediaGallery = lazy(() => import('../components/projects/ProjectMediaGallery'));

export default function ProjectDetailPage() {
  const projects = usePublishedProjects();
  const { slug } = useParams();
  const { locale, t } = useLocale();
  const project = projects.find((item) => item.slug === slug);
  const { status } = usePortfolio();

  if (status === 'loading' || status === 'unavailable') {
    return <p className="section-shell" role="status">{status === 'loading' ? (locale === 'id' ? 'Memuat proyek…' : 'Loading projects…') : (locale === 'id' ? 'Proyek belum dapat dimuat.' : 'Projects are temporarily unavailable.')}</p>;
  }

  if (!project) {
    return (
      <section className="not-found-page section-shell">
        <p className="eyebrow"><span className="eyebrow-dot" />404 / NOT FOUND</p>
        <h1>{t('notFoundTitle')}</h1>
        <p>{t('notFoundBody')}</p>
        <Link className="button button--primary" to="/projects"><ArrowLeft aria-hidden="true" size={16} />{t('backToProjects')}</Link>
      </section>
    );
  }

  return (
    <article className="project-detail-page section-shell">
      <Link className="back-link" to="/projects"><ArrowLeft aria-hidden="true" size={16} />{t('backToProjects')}</Link>
      <header className="project-detail-heading">
        <div className="project-detail-heading-copy">
          <p className="eyebrow"><span className="eyebrow-dot" />{t('caseStudyLabel')}</p>
          <h1>{project.name}</h1>
          <p className="project-detail-summary">{project.summary[locale]}</p>
          {project.confidential && <p className="confidential-footnote"><LockKeyhole aria-hidden="true" size={14} />{t('confidentialLabel')}</p>}
        </div>
        <div className="project-detail-cover"><ProjectCover project={project} /></div>
      </header>
      <div className="project-detail-grid">
        <section className="project-detail-overview">
          <p className="eyebrow">{t('scopeLabel')}</p>
          <h2>{t('projectOverviewTitle')}</h2>
          <p>{project.overview[locale]}</p>
          {project.contribution && <p className="project-detail-contribution"><strong>{t('roleLabel')}</strong>{project.contribution[locale]}</p>}
          {(project.demoUrl || project.repositoryUrl) && (
            <div className="project-detail-links">
              {project.demoUrl && <a className="text-link" href={project.demoUrl} rel="noreferrer" target="_blank">{t('liveDemo')} <ArrowUpRight aria-hidden="true" size={15} /></a>}
              {project.repositoryUrl && <a className="text-link" href={project.repositoryUrl} rel="noreferrer" target="_blank">{t('repository')} <ArrowUpRight aria-hidden="true" size={15} /></a>}
            </div>
          )}
        </section>
        <section aria-labelledby="project-stack-title" className="project-detail-stack">
          <p className="eyebrow">{t('architectureLabel')}</p>
          <h2 id="project-stack-title">{t('architectureLabel')}</h2>
          <div className="project-detail-tech">
            {project.technologies.map((technology) => (
              <span className="project-tech" key={technology}>
                <BrandIcon fallback="backend" name={technology} size={16} />{technology}
              </span>
            ))}
          </div>
        </section>
      </div>
      {project.media.length > 0 && (
        <Suspense fallback={<p role="status">{t('projectGallery')}…</p>}>
          <ProjectMediaGallery media={project.media} />
        </Suspense>
      )}
      {(project.featureKeys.length > 0 || Boolean(project.features?.length)) && (
        <section aria-label={t('moneywiseFeatures')}>
          <div className="feature-pills">
            {project.featureKeys.map(key => <span key={key}>{t(key)}</span>)}{project.features?.map(feature => <span key={feature}>{feature}</span>)}
          </div>
        </section>
      )}
    </article>
  );
}
