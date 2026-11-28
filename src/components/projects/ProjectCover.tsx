import { ArrowUpRight, AudioLines, Boxes, Layers3, ScanLine } from 'lucide-react';
import type { PortfolioProject } from '../../data/projects';
import { useLocale } from '../../i18n/useLocale';

export default function ProjectCover({ project, compact = false }: { project: PortfolioProject; compact?: boolean }) {
  const { locale, t } = useLocale();
  const artwork = project.id === 'orms' ? ScanLine
    : project.id === 'ams-fast' ? Layers3
    : project.id === 'digital-archive' ? Boxes : AudioLines;
  const Glyph = artwork;
  const media = project.media.find(item => item.cover) ?? project.media.find(item => item.viewport !== 'mobile') ?? project.media[0];
  if (project.featured || media) {
    return (
      <div className="moneywise-preview">
        {media ? <img alt={media.alt[locale]} src={media.thumbnail ?? media.src} loading="lazy" /> : (
          <div><strong>{project.name}</strong><p>{locale === 'id' ? 'Pratinjau aplikasi belum tersedia.' : 'Application preview unavailable.'}</p></div>
        )}
      </div>
    );
  }

  return (
    <div
      aria-label={t('illustrativeCover')}
      className={`project-cover project-cover--${project.id}${compact ? ' is-compact' : ''}`}
      role="img"
    >
      <div className="cover-topline">
        <span>{t('coverEyebrow')}</span>
        <ArrowUpRight aria-hidden="true" size={17} />
      </div>
      <div className="cover-artwork" aria-hidden="true">
        <span className="cover-orbit cover-orbit--one" />
        <span className="cover-orbit cover-orbit--two" />
        <span className="cover-orbit cover-orbit--three" />
        <span className="cover-signal"><Glyph size={34} strokeWidth={1.2} /></span>
      </div>
      <div className="cover-caption">
        <span>{project.category === 'personal' ? t('personalProject') : t('confidentialLabel')}</span>
        <strong>{project.name}</strong>
        <span>{t('caseStudyLabel')}</span>
      </div>
    </div>
  );
}
