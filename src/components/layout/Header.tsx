import { AnimatePresence, m, useMotionValueEvent, useReducedMotion, useScroll } from 'motion/react';
import { ArrowUpRight, Command, Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useLocale } from '../../i18n/useLocale';
import type { MessageKey } from '../../i18n/messages';
import { useTheme } from '../../theme/ThemeContext';
import ThemeSwitcher from '../theme/ThemeSwitcher';

const navigation: readonly { id: string; labelKey: MessageKey }[] = [
  { id: 'home', labelKey: 'navHome' },
  { id: 'about', labelKey: 'navAbout' },
  { id: 'projects', labelKey: 'navProjects' },
  { id: 'contact', labelKey: 'navContact' },
];

export default function Header({ onOpenCommand }: { onOpenCommand: () => void }) {
  const { t, toggleLocale, locale } = useLocale();
  const { resolvedTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const { scrollY, scrollYProgress } = useScroll();
  const [activeSection, setActiveSection] = useState('home');
  const [isScrolled, setIsScrolled] = useState(() => scrollY.get() > 24);
  const [menuOpen, setMenuOpen] = useState(false);
  const currentActiveSection = location.pathname.startsWith('/projects') ? 'projects' : activeSection;

  useMotionValueEvent(scrollY, 'change', (latest) => {
    setIsScrolled(latest > 24);
  });

  useEffect(() => {
    if (location.pathname.startsWith('/projects')) return;

    const sections = navigation
      .map(({ id }) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);
    let frame = 0;

    function updateActiveSection() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const activationLine = window.scrollY + Math.max(130, window.innerHeight * 0.32);
        let nextSection = 'home';

        for (const section of sections) {
          if (section.getBoundingClientRect().top + window.scrollY > activationLine) break;
          nextSection = section.id;
        }

        setActiveSection((current) => current === nextSection ? current : nextSection);
      });
    }

    updateActiveSection();
    window.addEventListener('scroll', updateActiveSection, { passive: true });
    window.addEventListener('resize', updateActiveSection);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', updateActiveSection);
      window.removeEventListener('resize', updateActiveSection);
    };
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  function openSection(id: string) {
    setMenuOpen(false);
    if (location.pathname !== '/') {
      navigate(`/#${id}`);
      return;
    }

    window.history.replaceState(null, '', `#${id}`);
    document.getElementById(id)?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  const navLinks = navigation.map(({ id, labelKey }) => (
    <a
      aria-current={currentActiveSection === id ? 'location' : undefined}
      className={`nav-link${currentActiveSection === id ? ' is-active' : ''}`}
      href={id === 'home' ? '/' : `/#${id}`}
      key={id}
      onClick={(event) => {
        event.preventDefault();
        openSection(id);
      }}
    >
      {t(labelKey)}
    </a>
  ));

  return (
    <>
      <m.div
        aria-hidden="true"
        className="scroll-progress"
        style={{ scaleX: reduceMotion ? 0 : scrollYProgress }}
      />
      <header className={`site-header${isScrolled ? ' is-scrolled' : ''}`}>
        <div className="nav-shell">
          <a
          aria-label={`AE · ${t('navHome')}`}
            className="brand-mark"
            href="/"
            onClick={(event) => {
              event.preventDefault();
              openSection('home');
            }}
          >
            AE<span>.</span>
          </a>

          <nav aria-label={t('primaryNavigation')} className="desktop-nav">
            {navLinks}
          </nav>

          <div className="nav-actions">
            <button
              aria-label={t('openCommandPalette')}
              className="command-trigger"
              onClick={onOpenCommand}
              type="button"
            >
              <Command aria-hidden="true" size={16} />
              <span>{t('commandKeyHint')}</span>
            </button>
            <button
              aria-label={t('switchLanguage')}
              className="icon-control language-control"
              onClick={toggleLocale}
              type="button"
            >
              {locale.toUpperCase()}
            </button>
            <ThemeSwitcher />
            <a className="nav-contact" href="/#contact" onClick={(event) => {
              event.preventDefault();
              openSection('contact');
            }}>
              {t('navContactCta')} <ArrowUpRight aria-hidden="true" size={15} />
            </a>
            <button
              aria-controls="mobile-navigation"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? t('closeMenu') : t('openMenu')}
              className="icon-control mobile-menu-trigger"
              onClick={() => setMenuOpen((open) => !open)}
              type="button"
            >
              {menuOpen ? <X aria-hidden="true" size={20} /> : <Menu aria-hidden="true" size={20} />}
            </button>
          </div>
        </div>
        <AnimatePresence initial={false}>
          {menuOpen && (
            <m.nav
              animate={{ opacity: 1, y: 0 }}
              aria-label={t('primaryNavigation')}
              className="mobile-nav"
              exit={{ opacity: 0, y: -8 }}
              id="mobile-navigation"
              initial={{ opacity: 0, y: -8 }}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
            >
              {navLinks}
              <button
                className="mobile-nav-command"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCommand();
                }}
                type="button"
              >
                <Command aria-hidden="true" size={17} /> {t('openCommandPalette')}
              </button>
              <span className="mobile-nav-theme" data-theme={resolvedTheme}>
                {t('theme')}
              </span>
            </m.nav>
          )}
        </AnimatePresence>
      </header>
    </>
  );
}
