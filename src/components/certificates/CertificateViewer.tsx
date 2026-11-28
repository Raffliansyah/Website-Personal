import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { ArrowDownToLine, ArrowUpRight, ChevronLeft, ChevronRight, Expand, FileBadge, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { usePublishedCertifications } from '../../data/published';
import type { Certification, CertificateAsset } from '../../data/certifications';
import { useLocale } from '../../i18n/useLocale';

export default function CertificateViewer() {
  const certifications = usePublishedCertifications().filter((item): item is Certification & { asset: CertificateAsset } => Boolean(item.asset));
  const { locale, t } = useLocale();
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const selected = selectedIndex === null ? null : certifications[selectedIndex];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) {
      dialog.showModal();
      setZoom(1);
    } else if (!selected && dialog.open) {
      dialog.close();
    }
  }, [selected]);

  useEffect(() => {
    function syncFullscreen() {
      setFullscreen(document.fullscreenElement === dialogRef.current);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  function close() {
    setSelectedIndex(null);
    setZoom(1);
  }

  function move(direction: -1 | 1) {
    if (certifications.length < 2) return;
    setSelectedIndex((current) => current === null ? null : (current + direction + certifications.length) % certifications.length);
    setZoom(1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(1);
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(-1);
    }
  }

  async function toggleFullscreen() {
    const dialog = dialogRef.current;
    if (!dialog || !document.fullscreenEnabled) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await dialog.requestFullscreen();
    } catch { /* The document remains available in the dialog. */ }
  }

  return (
    <>
      {certifications.length ? (
        <div className="credential-grid">
          {certifications.map((certificate, index) => (
            <m.article
              className="credential-card"
              key={certificate.id}
              initial={reduceMotion ? false : { opacity: 1, y: 14 }}
              transition={{ duration: reduceMotion ? 0 : 0.45, delay: index * 0.06 }}
              viewport={{ once: true, amount: 0.2 }}
              whileInView={{ opacity: 1, y: 0 }}
            >
              <div className="credential-card-art">
                {certificate.asset.thumbnail || certificate.asset.type !== 'application/pdf'
                  ? <img alt="" loading="lazy" src={certificate.asset.thumbnail ?? certificate.asset.src} />
                  : <FileBadge aria-hidden="true" size={38} />}
              </div>
              <div className="credential-card-copy">
                <span className="eyebrow">{certificate.issuer}</span>
                <h3>{certificate.title[locale]}</h3>
                {certificate.issuedAt && <p>{certificate.issuedAt}</p>}
                <button className="text-link" onClick={() => setSelectedIndex(index)} type="button">
                  {t('viewCertificate')} <ArrowUpRight aria-hidden="true" size={15} />
                </button>
              </div>
            </m.article>
          ))}
        </div>
      ) : (
        <div className="credentials-empty">
          <div aria-hidden="true" className="empty-credential-mark"><FileBadge size={29} strokeWidth={1.4} /></div>
          <div>
            <strong>{t('credentialsEmpty')}</strong>
            <p>{t('credentialsEmptyHint')}</p>
          </div>
        </div>
      )}
      <dialog
        aria-label={t('credentialsTitle')}
        className="media-dialog certificate-dialog"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={close}
        onKeyDown={handleKeyDown}
        ref={dialogRef}
      >
        {selected && (
          <div className="media-viewer">
            <div className="media-viewer-toolbar">
              <span>{selected.title[locale]} · {selected.issuer}</span>
              <div className="media-viewer-actions">
                {selected.asset.type !== 'application/pdf' && (
                  <>
                    <button aria-label={t('zoomOut')} className="icon-control" onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))} type="button"><Minus size={17} /></button>
                    <button aria-label={t('resetZoom')} className="icon-control" onClick={() => setZoom(1)} type="button"><RotateCcw size={16} /></button>
                    <button aria-label={t('zoomIn')} className="icon-control" onClick={() => setZoom((value) => Math.min(2.4, value + 0.2))} type="button"><Plus size={17} /></button>
                    <button aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')} className="icon-control" onClick={() => void toggleFullscreen()} type="button"><Expand size={16} /></button>
                  </>
                )}
                <button aria-label={t('close')} className="icon-control" onClick={close} type="button"><X size={18} /></button>
              </div>
            </div>
            <div className={`certificate-viewer-stage${selected.asset.type === 'application/pdf' ? ' is-pdf' : ''}`}>
              {selected.asset.type === 'application/pdf' ? (
                <div className="pdf-native-viewer">
                  <FileBadge aria-hidden="true" size={44} />
                  <p>{selected.title[locale]}</p>
                  <a className="button button--primary" href={selected.asset.src} rel="noreferrer" target="_blank">
                    {t('openPdf')} <ArrowUpRight aria-hidden="true" size={16} />
                  </a>
                </div>
              ) : (
                <>
                  {certifications.length > 1 && <button aria-label={t('previous')} className="viewer-arrow" onClick={() => move(-1)} type="button"><ChevronLeft size={22} /></button>}
                  <AnimatePresence mode="wait">
                    <m.img
                      alt={selected.asset.alt?.[locale] || selected.title[locale]}
                      animate={{ opacity: 1, scale: zoom }}
                      className="certificate-viewer-image"
                      exit={{ opacity: 0 }}
                      initial={{ opacity: reduceMotion ? 1 : 0 }}
                      key={selected.id}
                      src={selected.asset.src}
                      transition={{ duration: reduceMotion ? 0 : 0.2 }}
                    />
                  </AnimatePresence>
                  {certifications.length > 1 && <button aria-label={t('next')} className="viewer-arrow" onClick={() => move(1)} type="button"><ChevronRight size={22} /></button>}
                </>
              )}
            </div>
            <div className="certificate-viewer-footer">
              {selected.asset.caption?.[locale] && <span>{selected.asset.caption[locale]}</span>}
              {selected.credentialId && <span>{selected.credentialId}</span>}
              {selected.verificationUrl && <a className="text-link" href={selected.verificationUrl} rel="noreferrer" target="_blank">{t('viewCertificate')} <ArrowUpRight size={15} /></a>}
              {selected.asset.downloadable && (
                <a className="text-link" download href={selected.asset.src}>
                  {t('download')} <ArrowDownToLine aria-hidden="true" size={15} />
                </a>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
