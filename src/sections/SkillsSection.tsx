import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import SectionHeading from '../components/ui/SectionHeading';
import { techStack } from '../data/skills';

export default function SkillsSection() {
  return (
    <section id="skills" className="section skill-section">
      <SectionHeading eyebrow="Tech Stack" title="Skills & Tools" />

      <Card className="skill-box">
        {techStack.map((skill) => (
          <Badge key={skill}>{skill}</Badge>
        ))}
      </Card>
    </section>
  );
}
