import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import ProjectCard from '../components/projects/ProjectCard';
const projectFilters = ['personal', 'professional'] as const;
import { usePublishedProjects } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import type { MessageKey } from '../i18n/messages';

const filterLabels: Record<string, MessageKey> = {
  all: 'projectFilterAll',
  personal: 'projectFilterPersonal',
  professional: 'projectFilterProfessional',
};

export default function ProjectsPage() {
  const projects = usePublishedProjects();
  const { locale, t } = useLocale();
  const [filter, setFilter] = useState<'all' | (typeof projectFilters)[number]>('all');
  const [query, setQuery] = useState('');
  const filteredProjects = useMemo(() => projects.filter((project) => {
    const categoryMatches = filter === 'all' || project.category === filter;
    const searchText = `${project.name} ${project.summary[locale]} ${project.technologies.join(' ')}`.toLocaleLowerCase(locale);
    return categoryMatches && searchText.includes(query.trim().toLocaleLowerCase(locale));
  }), [filter, locale, projects, query]);

  return (
    <div className="projects-page section-shell">
      <header className="projects-page-heading">
        <p className="eyebrow"><span className="eyebrow-dot" />{t('projectsEyebrow')}</p>
        <h1>{t('projectsPageTitle')}</h1>
        <p>{t('projectsPageBody')}</p>
      </header>
      <div className="projects-toolbar">
        <label className="projects-search">
          <Search aria-hidden="true" size={18} />
          <span className="visually-hidden">{t('searchProjects')}</span>
          <input onChange={(event) => setQuery(event.target.value)} placeholder={t('searchProjects')} value={query} />
        </label>
        <div aria-label={t('projectsPageTitle')} className="project-filters" role="group">
          {(['all', ...projectFilters] as const).map((category) => (
            <button
              aria-pressed={filter === category}
              className={`project-filter${filter === category ? ' is-active' : ''}`}
              key={category}
              onClick={() => setFilter(category)}
              type="button"
            >
              {t(filterLabels[category])}
            </button>
          ))}
        </div>
      </div>
      {filteredProjects.length ? (
        <div className="projects-page-grid">
          {filteredProjects.map((project, index) => <ProjectCard index={index} key={project.id} project={project} />)}
        </div>
      ) : (
        <p className="projects-empty">{t('noProjectsFound')}</p>
      )}
    </div>
  );
}
