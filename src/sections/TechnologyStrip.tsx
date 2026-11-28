import { useRef, useState } from 'react';
import { useInView } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import BrandIcon from '../components/ui/BrandIcon';
import { usePublishedSkills } from '../data/published';
import { useLocale } from '../i18n/useLocale';

const stack = ['angular', 'react', 'typescript', 'javascript', 'csharp', 'dotnet', 'java', 'spring-boot',
  'sql-server', 'oracle', 'postgresql', 'docker', 'git'];

export default function TechnologyStrip() {
  const skills = usePublishedSkills();
  const { locale, t } = useLocale();
  const ref = useRef<HTMLElement>(null);
  const visible = useInView(ref);
  const [paused, setPaused] = useState(false);
  const showcased = stack.flatMap(id => skills.filter(skill => skill.id === id || skill.icon === id));
  if (!showcased.length) return null;
  return (
    <section ref={ref} className="technology-strip" aria-label={t('skillMarqueeLabel')}>
      <div className="technology-shell section-shell">
        <button className="icon-control technology-pause" type="button" aria-pressed={paused}
          aria-label={locale === 'id' ? (paused ? 'Lanjutkan logo' : 'Jeda logo') : (paused ? 'Resume logos' : 'Pause logos')}
          onClick={() => setPaused(value => !value)}>
          {paused ? <Play aria-hidden="true" size={15} /> : <Pause aria-hidden="true" size={15} />}
        </button>
        <div className="technology-window" data-paused={paused || !visible}>
          <div className="technology-ribbon">
            {[0, 1].map(copy => (
              <ul key={copy} aria-hidden={copy === 1}>
                {showcased.map(skill => (
                  <li key={skill.id} title={skill.description[locale]}>
                    <BrandIcon name={skill.icon} fallback={skill.category === 'database' ? 'database' : 'backend'} size={21} />
                    {skill.name}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
