import { m, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { ArrowDown, ArrowUpRight, Download, Mail } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router';
import portrait from '../assets/profile.webp';
import { contact } from '../data/contact';
import { profile } from '../data/profile';
import { useLocale } from '../i18n/useLocale';
import BrandIcon from '../components/ui/BrandIcon';

type ProjectedProfile = Readonly<{ name: string; headline: string; intro: string }>;

export default function HeroSection() {
  const { locale, t } = useLocale();
  const [projection, setProjection] = useState<{ locale: string; data: ProjectedProfile }>();
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/public/v1/profile/${locale}`, { signal: controller.signal });
        if (!response.ok) return;
        const body = await response.json();
        const data = body?.data;
        if (body?.locale === locale && body.schemaVersion === 1 && data &&
            typeof data.name === 'string' && typeof data.headline === 'string' && typeof data.intro === 'string' &&
            !controller.signal.aborted) setProjection({ locale, data });
      } catch {
        // The static portfolio is the fallback while the projection is unavailable.
      }
    })();
    return () => controller.abort();
  }, [locale]);
  const published = projection?.locale === locale ? projection.data : undefined;
  const name = published?.name ?? profile.name;
  const nameBreak = name.lastIndexOf(' ');
  const reduced = useReducedMotion();
  const scene = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: scene, offset: ['start start', 'end end'] });
  const drift = useTransform(scrollYProgress, [0, 1], [0, 22]);

  function moveMagneticButton(event: ReactPointerEvent<HTMLAnchorElement>) {
    if (reduced || event.pointerType !== 'mouse') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) * 0.08;
    const y = (event.clientY - bounds.top - bounds.height / 2) * 0.08;
    event.currentTarget.style.setProperty('--magnetic-x', `${x}px`);
    event.currentTarget.style.setProperty('--magnetic-y', `${y}px`);
  }

  function resetMagneticButton(event: ReactPointerEvent<HTMLAnchorElement>) {
    event.currentTarget.style.removeProperty('--magnetic-x');
    event.currentTarget.style.removeProperty('--magnetic-y');
  }

  return (
    <section ref={scene} className="opening-scene" id="home" aria-labelledby="hero-title">
      <div className="opening-sticky section-shell">
        <div className="opening-caption">
          <m.figure
            className="opening-portrait"
            initial={reduced ? false : { opacity: .6 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduced ? 0 : .65 }}
            style={reduced ? undefined : { y: drift }}
          >
            <img src={portrait} alt={locale === 'id' ? `Potret ${name}` : `Portrait of ${name}`} fetchPriority="high" />
          </m.figure>
          <div className="opening-copy">
            <m.div
              className="opening-identity"
              initial={reduced ? false : { opacity: .65, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : .52, delay: reduced ? 0 : .13 }}
            >
              <p className="eyebrow">{published?.headline ?? profile.role[locale]}</p>
              <h1 id="hero-title">
                {nameBreak > 0 && <span>{name.slice(0, nameBreak)}</span>}
                <span>{name.slice(nameBreak + 1)}</span>
              </h1>
            </m.div>
            <p className="opening-summary">{published?.intro ?? profile.introduction[locale]}</p>
            <div className="opening-actions">
              <Link
                className="button button--primary"
                onPointerMove={moveMagneticButton}
                onPointerLeave={resetMagneticButton}
                to="/#projects"
              >
                {t('viewProjects')} <ArrowUpRight aria-hidden="true" size={17} />
              </Link>
              {profile.cv && (
                <a
                  className="button button--quiet"
                  download
                  href={profile.cv.src}
                  onPointerMove={moveMagneticButton}
                  onPointerLeave={resetMagneticButton}
                >
                  {t('downloadCv')}<Download aria-hidden="true" size={16} />
                </a>
              )}
              <div className="hero-socials">
                <a aria-label={t('email')} href={contact.emailHref}><Mail aria-hidden="true" size={16} /></a>
                <a aria-label={t('linkedin')} href={contact.linkedinHref} target="_blank" rel="noreferrer"><BrandIcon name="linkedin" size={16} /></a>
                <a aria-label={t('github')} href={contact.githubHref} target="_blank" rel="noreferrer"><BrandIcon name="github" size={16} /></a>
              </div>
            </div>
          </div>
        </div>
        <div className="opening-foot">
          <span>{profile.location[locale]}</span>
          <a href="#about">{t('scrollExplore')} <ArrowDown aria-hidden="true" size={16} /></a>
        </div>
      </div>
    </section>
  );
}
