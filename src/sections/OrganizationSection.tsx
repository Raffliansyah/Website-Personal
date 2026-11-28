import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import SectionHeading from '../components/ui/SectionHeading';
import { organizations } from '../data/organizations';

export default function OrganizationSection() {
  return (
    <section id="organization" className="section">
      <SectionHeading eyebrow="Organization" title="Organizational Experience" />

      <div className="organization-list">
        {organizations.map((org) => (
          <Card as="article" className="organization-card" key={org.id}>
            <div className="organization-period">{org.period}</div>

            <div>
              <h3>{org.role}</h3>
              <h4>{org.name}</h4>
              <p>{org.desc}</p>

              <div className="chips">
                {org.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
