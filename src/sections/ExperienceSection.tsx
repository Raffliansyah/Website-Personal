import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import SectionHeading from '../components/ui/SectionHeading';
import { experience } from '../data/experience';

export default function ExperienceSection() {
  return (
    <section id="experience" className="section">
      <SectionHeading eyebrow="Experience" title="Work Experience" />

      <div className="experience-list">
        {experience.map((entry) => (
          <Card as="article" className="experience-item" key={entry.id}>
            <div className="year">{entry.period}</div>
            <div className="experience-content">
              <h3>{entry.role}</h3>
              <h4>{entry.organization}</h4>
              <p>{entry.description}</p>
              <div className="chips">
                {entry.stack.map((item) => (
                  <Badge key={item}>{item}</Badge>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
