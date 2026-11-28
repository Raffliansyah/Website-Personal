import Header from './components/layout/Header';
import HeroSection from './sections/HeroSection';
import AboutSection from './sections/AboutSection';
import OrganizationSection from './sections/OrganizationSection';
import ExperienceSection from './sections/ExperienceSection';
import ProjectsSection from './sections/ProjectsSection';
import SkillsSection from './sections/SkillsSection';
import CertificationsSection from './sections/CertificationsSection';
import ContactSection from './sections/ContactSection';
import Footer from './components/layout/Footer';
import './App.css';

function App() {
  return (
    <main className="page">
      <Header />
      <HeroSection />
      <AboutSection />
      <OrganizationSection />
      <ExperienceSection />
      <ProjectsSection />
      <SkillsSection />
      <CertificationsSection />
      <ContactSection />
      <Footer />
    </main>
  );
}

export default App;
