import Card from '../components/ui/Card';
import SectionHeading from '../components/ui/SectionHeading';
import { certifications } from '../data/certifications';

export default function CertificationsSection() {
  return (
    <section className="section certification-section">
      <SectionHeading eyebrow="Certification" title="Certifications" />

      <Card className="cert-grid">
        {certifications.map((certification) => (
          <div key={certification.id}>
            <h3>{certification.title}</h3>
            <p>{certification.description}</p>
          </div>
        ))}
      </Card>
    </section>
  );
}
