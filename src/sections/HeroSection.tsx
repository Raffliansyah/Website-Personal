import ButtonLink from '../components/ui/ButtonLink';
import profilePhoto from '../assets/profile.webp';
import { contact } from '../data/contact';

export default function HeroSection() {
  return (
    <section className="hero">
      <div className="hero-left">
        <div className="badge">Full Stack Developer</div>

        <h1>
          Alfarizky Esah
          <span> Raffliansyah</span>
        </h1>

        <p>
          IT Programmer dengan pengalaman membangun aplikasi enterprise pada
          industri perbankan menggunakan Angular, React, .NET Core, REST API,
          SQL Server, dan Oracle Database.
        </p>

        <div className="hero-actions">
          <ButtonLink href="#contact">
            Contact Me
          </ButtonLink>
          <ButtonLink href="#projects" variant="secondary">
            View Projects
          </ButtonLink>
        </div>

        <div className="socials">
          <a href={contact.emailHref}>Email</a>
          <a
            href={contact.linkedinHref}
            target="_blank"
          >
            LinkedIn
          </a>
          {/* <a
            href="https://raffliansyah.github.io/Website-Personal/#"
            target="_blank"
          >
            Website
          </a> */}
        </div>
      </div>

      <div className="hero-right">
        <div className="circle-bg"></div>

        <div className="profile-box">
          <img src={profilePhoto} alt="Alfarizky Esah Raffliansyah" className="profile-photo" />
          <h3>IT Programmer</h3>
          <p>Angular • React • .NET Core</p>
        </div>

        <div className="code-card">
          <span></span>
          <span></span>
          <span></span>
          <pre>{`const developer = {
  name: "Alfarizky",
  role: "Full Stack Developer",
  focus: "Enterprise Apps",
  tech: ["Angular", "React", ".NET"]
};`}</pre>
        </div>
      </div>
    </section>
  );
}
