import { ArrowUp, Mail } from 'lucide-react';
import { usePublishedContact } from '../../data/published';
import { usePublishedProfile } from '../../data/published';
import { useLocale } from '../../i18n/useLocale';
import BrandIcon from '../ui/BrandIcon';
import { useLocation, useNavigate } from 'react-router';

export default function Footer() {
  const contact = usePublishedContact();
  const { t } = useLocale();
  const profile = usePublishedProfile();
  const location = useLocation();
  const navigate = useNavigate();

  function backToTop() {
    if (location.pathname !== '/') {
      navigate('/');
      return;
    }

    window.history.replaceState(null, '', '/');
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  return (
    <footer className="site-footer">
      <div className="footer-main">
        <a aria-label={`${profile?.name ?? 'Portfolio'} · ${t('navHome')}`} className="brand-mark" href="/" onClick={(event) => {
        event.preventDefault();
        backToTop();
        }}>
          AE<span>.</span>
        </a>
        <nav className="footer-links" aria-label={t('primaryNavigation')}>
          <a href="/#about">{t('navAbout')}</a>
          <a href="/#projects">{t('navProjects')}</a>
          <a href="/#contact">{t('navContact')}</a>
        </nav>
        <div aria-label={t('contactEyebrow')} className="footer-socials">
          {contact.emailHref && <a aria-label={t('email')} href={contact.emailHref}><Mail size={17} /></a>}
          {contact.linkedinHref && <a aria-label={t('linkedin')} href={contact.linkedinHref} rel="noreferrer" target="_blank"><BrandIcon name="linkedin" size={17} /></a>}
          {contact.githubHref && <a aria-label={t('github')} href={contact.githubHref} rel="noreferrer" target="_blank"><BrandIcon name="github" size={17} /></a>}
        </div>
        <button className="back-to-top" onClick={backToTop} type="button">
          {t('backToTop')} <ArrowUp aria-hidden="true" size={16} />
        </button>
      </div>
      <div className="footer-meta">
        <span>© {new Date().getFullYear()} {profile?.name ?? 'Portfolio'}</span>
        <span>React · TypeScript · Vite</span>
      </div>
    </footer>
  );
}
