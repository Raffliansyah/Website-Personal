import { ArrowUpRight, Copy, Mail, MapPin, Phone } from 'lucide-react';
import { useState } from 'react';
import { usePublishedContact } from '../data/published';
import { useLocale } from '../i18n/useLocale';
import SectionHeading from '../components/layout/SectionHeading';
import BrandIcon from '../components/ui/BrandIcon';

export default function ContactSection() {
  const contact = usePublishedContact();
  const { locale, t } = useLocale();
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(contact.email);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('error');
    }
  }

  if (!contact.emailHref && !contact.phoneHref && !contact.linkedinHref && !contact.githubHref && !contact.location) return null;

  return (
    <section aria-labelledby="contact-title" className="page-section contact-section section-shell" id="contact">
      <SectionHeading description="contactBody" eyebrow="contactEyebrow" headingId="contact-title" number="07" title="contactTitle" />
      <div className="contact-layout">
        {contact.emailHref && <div className="contact-invitation">
          <h3>{t('contactInvitationTitle')}</h3>
          <a className="button button--primary contact-email-cta" href={contact.emailHref}>
            <Mail aria-hidden="true" size={17} /> {contact.email} <ArrowUpRight aria-hidden="true" size={16} />
          </a>
          <button className="button button--quiet" type="button" onClick={() => void copyEmail()}>
            <Copy size={15} aria-hidden="true" />{locale === 'id' ? 'Salin email' : 'Copy email'}
          </button>
          <span className="contact-copy-status" role="status">{copyStatus === 'copied'
            ? (locale === 'id' ? 'Email disalin.' : 'Email copied.')
            : copyStatus === 'error' ? (locale === 'id' ? 'Email tidak dapat disalin.' : 'Could not copy email.') : ''}</span>
        </div>}
        <div aria-label={t('contactEyebrow')} className="contact-details">
          {contact.phoneHref && <a className="contact-detail" href={contact.phoneHref}>
            <span className="contact-detail-icon"><Phone aria-hidden="true" size={18} /></span>
            <span className="contact-detail-copy"><small>{t('phone')}</small><strong>{contact.phone}</strong></span>
            <ArrowUpRight aria-hidden="true" className="contact-detail-arrow" size={16} />
          </a>}
          {contact.linkedinHref && <a className="contact-detail" href={contact.linkedinHref} rel="noreferrer" target="_blank">
            <span className="contact-detail-icon"><BrandIcon name="linkedin" size={18} /></span>
            <span className="contact-detail-copy"><small>{t('linkedin')}</small><strong>LinkedIn</strong></span>
            <ArrowUpRight aria-hidden="true" className="contact-detail-arrow" size={16} />
          </a>}
          {contact.githubHref && <a className="contact-detail" href={contact.githubHref} rel="noreferrer" target="_blank">
            <span className="contact-detail-icon"><BrandIcon name="github" size={18} /></span>
            <span className="contact-detail-copy"><small>{t('github')}</small><strong>Raffliansyah</strong></span>
            <ArrowUpRight aria-hidden="true" className="contact-detail-arrow" size={16} />
          </a>}
          {contact.location && <div className="contact-detail contact-detail--location">
            <span className="contact-detail-icon"><MapPin aria-hidden="true" size={18} /></span>
            <span className="contact-detail-copy"><small>{t('locationLabel')}</small><strong>{contact.location}</strong></span>
          </div>}
        </div>
      </div>
    </section>
  );
}
