import { useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { usePublishedProjects } from '../data/published';
import { skillCategories } from '../data/skills';
import { usePublishedSkills } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import SectionHeading from '../components/layout/SectionHeading';
import BrandIcon from '../components/ui/BrandIcon';

const experienceLabels = { professional: 'professionalUse', personal: 'personalUse', both: 'bothUse' } as const;

export default function SkillsSection() {
  const skills = usePublishedSkills();
  const projects = usePublishedProjects();
  const { locale, t } = useLocale();
  const reduced = useReducedMotion();
  const [category, setCategory] = useState(skillCategories[0].id);
  const [selectedId, setSelectedId] = useState<string>();
  const visible = skills.filter(skill => skill.category === category);
  const selected = visible.find(skill => skill.id === selectedId) ?? visible[0];

  if (!skills.length) return null;

  return (
    <section aria-labelledby="skills-title" className="page-section skills-section section-shell" id="skills">
      <SectionHeading description="skillsBody" eyebrow="skillsEyebrow" headingId="skills-title" title="skillsTitle" />
      <div className="technology-gallery">
        <div className="technology-filters" role="group" aria-label={t('navSkills')}>
          {skillCategories.map(item => <button key={item.id} type="button" className="project-filter" aria-pressed={category === item.id}
            onClick={() => { setCategory(item.id); setSelectedId(undefined); }}>{t(item.titleKey)}</button>)}
        </div>
        <m.div key={category} className="technology-choices" initial={reduced ? false : { opacity: .55, y: 5 }} animate={{ opacity: 1, y: 0 }}>
          {visible.map(skill => (
            <button key={skill.id} type="button" aria-pressed={skill.id === selected?.id} onClick={() => setSelectedId(skill.id)}>
              <BrandIcon name={skill.icon} fallback={category === 'database' ? 'database' : category === 'devops' ? 'devops' : 'backend'} size={24} />
              {skill.name}
            </button>
          ))}
        </m.div>
        {selected && <div className="technology-detail" aria-live="polite">
          <span className="eyebrow">{t(experienceLabels[selected.experience])}</span>
          <h3>{selected.name}</h3>
          <p>{selected.description[locale]}</p>
          <div className="skill-project-links">
            {projects.filter(project => selected.relatedProjects.includes(project.id) || selected.relatedProjects.includes(project.slug)).map(project => (
              <Link key={project.id} to={`/projects/${project.slug}`}>{project.name}<ArrowUpRight aria-hidden="true" size={14} /></Link>
            ))}
          </div>
        </div>}
      </div>
    </section>
  );
}
