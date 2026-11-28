import { Award } from 'lucide-react';
import SectionHeading from '../components/layout/SectionHeading';
import { lazy, Suspense } from 'react';
import { usePublishedCertifications } from '../data/published';
import { useLocale } from '../i18n/useLocale';

const CertificateViewer = lazy(() => import('../components/certificates/CertificateViewer'));

export default function CertificationsSection() {
  const certifications = usePublishedCertifications();
  const { locale, t } = useLocale();

  if (!certifications.length) return null;

  return (
    <section aria-labelledby="credentials-title" className="page-section credentials-section section-shell" id="credentials">
      <SectionHeading description="credentialsBody" eyebrow="credentialsEyebrow" headingId="credentials-title" number="05" title="credentialsTitle" />
      <ul className="credential-index">
        {certifications.filter(item => !item.asset).map(item => (
          <li key={item.id}><Award aria-hidden="true" size={21} /><div>
            <h3>{item.title[locale]}</h3>
            {item.issuer && <p>{item.issuer}</p>}
            {item.issuedAt && <time>{item.issuedAt}</time>}
            {item.credentialId && <p>{item.credentialId}</p>}
          </div></li>
        ))}
      </ul>
      {certifications.some(item => item.asset) ? (
        <Suspense fallback={<p role="status">{t('credentialsTitle')}…</p>}><CertificateViewer /></Suspense>
      ) : (
        <p className="credentials-availability">{t('credentialsEmpty')}</p>
      )}
    </section>
  );
}
