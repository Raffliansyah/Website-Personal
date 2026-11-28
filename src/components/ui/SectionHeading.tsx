import Badge from './Badge';

interface SectionHeadingProps {
  title: string;
  eyebrow?: string;
  description?: string;
  as?: 'h2' | 'h3';
  id?: string;
  className?: string;
}

export default function SectionHeading({
  title,
  eyebrow,
  description,
  as: Heading = 'h2',
  id,
  className,
}: SectionHeadingProps) {
  return (
    <div className={className ? `ui-section-heading ${className}` : 'ui-section-heading'}>
      {eyebrow && <Badge variant="accent" className="ui-section-heading__eyebrow">{eyebrow}</Badge>}
      <Heading id={id} className="ui-section-heading__title">{title}</Heading>
      {description && <p className="ui-section-heading__description">{description}</p>}
    </div>
  );
}
