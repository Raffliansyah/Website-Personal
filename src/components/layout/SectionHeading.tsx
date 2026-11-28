import Reveal from '../ui/Reveal';
import { useLocale } from '../../i18n/useLocale';
import type { MessageKey } from '../../i18n/messages';

interface SectionHeadingProps {
  eyebrow: MessageKey;
  title: MessageKey;
  description?: MessageKey;
  number?: string;
  headingId?: string;
}

export default function SectionHeading({ eyebrow, title, description, number, headingId }: SectionHeadingProps) {
  const { t } = useLocale();

  return (
    <Reveal className="section-heading">
      <div className="section-heading-copy">
        <p className="eyebrow"><span className="eyebrow-dot" />{t(eyebrow)}</p>
        <h2 id={headingId}>{t(title)}</h2>
        {description && <p className="section-description">{t(description)}</p>}
      </div>
      {number && <span aria-hidden="true" className="section-number">{number}</span>}
    </Reveal>
  );
}
