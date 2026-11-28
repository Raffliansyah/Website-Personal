import { lazy, Suspense, useEffect, useState } from 'react';
import { AnimatePresence, LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { useLocale } from './i18n/useLocale';
import Header from './components/layout/Header';
import CommandPalette from './components/layout/CommandPalette';
import HeroSection from './sections/HeroSection';
import TechnologyStrip from './sections/TechnologyStrip';
import AboutSection, { EducationChapter } from './sections/AboutSection';
import OrganizationSection from './sections/OrganizationSection';
import ExperienceSection from './sections/ExperienceSection';
import ProjectsSection from './sections/ProjectsSection';
import SkillsSection from './sections/SkillsSection';
import CertificationsSection from './sections/CertificationsSection';
import ContactSection from './sections/ContactSection';
import Footer from './components/layout/Footer';
import './App.css';
import './styles/editorial.css';
import './styles/portfolio.css';
import './styles/public-rebuild.css';
import './styles/personal-layout.css';

const ProjectsPage = lazy(() => import('./pages/ProjectsPage'));
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetailPage'));
const AdminApp = lazy(() => import('./admin/AdminApp'));

function HomePage() {
  return (
    <>
      <HeroSection />
      <TechnologyStrip />
      <AboutSection />
      <EducationChapter />
      <ExperienceSection />
      <ProjectsSection />
      <SkillsSection />
      <CertificationsSection />
      <OrganizationSection />
      <ContactSection />
    </>
  );
}

function ScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (hash) {
        document.getElementById(hash.slice(1))?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'start',
        });
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);

  return null;
}

function App() {
  const location = useLocation();
  const { t } = useLocale();
  const reduceMotion = useReducedMotion();
  const [commandOpen, setCommandOpen] = useState(false);

  if (location.pathname === '/admin' || location.pathname.startsWith('/admin/')) {
    return <Suspense fallback={<div className="admin-route-loading" aria-busy="true" />}><AdminApp /></Suspense>;
  }

  return (
    <LazyMotion features={domAnimation} strict>
    <div className="page portfolio" onPointerMove={(event) => {
      if (event.pointerType !== 'mouse' || reduceMotion) return;
      event.currentTarget.style.setProperty('--spot-x', `${event.clientX}px`);
      event.currentTarget.style.setProperty('--spot-y', `${event.clientY}px`);
    }} onPointerLeave={(event) => {
      event.currentTarget.style.removeProperty('--spot-x');
      event.currentTarget.style.removeProperty('--spot-y');
    }}>
      <a className="skip-link" href="#main-content">{t('skipToContent')}</a>
      <Header onOpenCommand={() => setCommandOpen(true)} />
      <main id="main-content" className="page-content">
        <AnimatePresence initial={false} mode="wait">
          <m.div
            animate={{ opacity: 1, y: 0 }}
            className="route-content"
            exit={{ opacity: 0, y: reduceMotion ? 0 : -5 }}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 5 }}
            key={location.pathname}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            <ScrollManager />
            <Suspense fallback={<div className="route-loading" aria-busy="true" />}>
              <Routes location={location}>
              <Route element={<HomePage />} path="/" />
              <Route element={<ProjectsPage />} path="/projects" />
              <Route element={<ProjectDetailPage />} path="/projects/:slug" />
              <Route element={<NotFoundPage />} path="*" />
              </Routes>
            </Suspense>
          </m.div>
        </AnimatePresence>
      </main>
      <Footer />
      <CommandPalette onClose={() => setCommandOpen(false)} onOpen={() => setCommandOpen(true)} open={commandOpen} />
    </div>
    </LazyMotion>
  );
}

function NotFoundPage() {
  const { t } = useLocale();

  return (
    <section className="not-found-page section-shell">
      <p className="eyebrow"><span className="eyebrow-dot" />404 / NOT FOUND</p>
      <h1>{t('notFoundTitle')}</h1>
      <p>{t('notFoundBody')}</p>
      <Link className="button button--primary" to="/projects"><ArrowLeft aria-hidden="true" size={16} />{t('backToProjects')}</Link>
    </section>
  );
}

export default App;
