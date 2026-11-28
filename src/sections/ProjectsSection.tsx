import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import SectionHeading from '../components/ui/SectionHeading';
import { projects } from '../data/projects';

export default function ProjectsSection() {
  return (
    <section id="projects" className="section">
      <SectionHeading eyebrow="Projects" title="Featured Projects" />

      <div className="project-grid">
        {projects.map((project) => (
          <Card as="article" className="project-card" key={project.id}>
            <span className="project-label">{project.label}</span>
            <h3>{project.title}</h3>
            <p>{project.desc}</p>

            <div className="chips">
              {project.stack.map((item) => (
                <Badge key={item}>{item}</Badge>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
