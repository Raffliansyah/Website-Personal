import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, Expand, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ProjectMedia } from '../../data/projects';
import { useLocale } from '../../i18n/useLocale';

export default function ProjectMediaGallery({ media }: { media: readonly ProjectMedia[] }) {
  const { locale, t } = useLocale();
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const selected = selectedIndex === null ? null : media[selectedIndex];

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
    if (media.length < 2) return;
    setSelectedIndex((current) => current === null ? null : (current + direction + media.length) % media.length);
    setZoom(1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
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
    if (!dialog) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await dialog.requestFullscreen();
  }

  return (
    <section aria-labelledby="project-gallery-title" className="project-media-gallery">
      <div className="section-mini-heading">
        <div>
          <p className="eyebrow">{t('projectMediaTitle')}</p>
          <h2 id="project-gallery-title">{t('projectGallery')}</h2>
        </div>
      </div>
      {media.length ? (
        <div className="project-media-grid">
          {media.map((item, index) => (
            <button
              aria-label={`${t('viewImage')}: ${item.caption[locale]}`}
              className={`project-media-thumb project-media-thumb--${item.viewport ?? 'desktop'}`}
              key={item.id}
              onClick={() => setSelectedIndex(index)}
              type="button"
            >
              <img alt={item.alt[locale]} loading="lazy" src={item.thumbnail ?? item.src} />
              <span>{item.caption[locale]}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="project-gallery-pending">
          <span className="pending-index">MEDIA / 00</span>
          <p>{t('projectGalleryPending')}</p>
        </div>
      )}
      <dialog
        aria-label={t('projectGallery')}
        className="media-dialog"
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
              <span>{selected.caption[locale]}</span>
              <div className="media-viewer-actions">
                <button aria-label={t('zoomOut')} className="icon-control" onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))} type="button"><Minus size={17} /></button>
                <button aria-label={t('resetZoom')} className="icon-control" onClick={() => setZoom(1)} type="button"><RotateCcw size={16} /></button>
                <button aria-label={t('zoomIn')} className="icon-control" onClick={() => setZoom((value) => Math.min(2.4, value + 0.2))} type="button"><Plus size={17} /></button>
                <button aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')} className="icon-control" onClick={() => void toggleFullscreen()} type="button"><Expand size={16} /></button>
                <button aria-label={t('close')} className="icon-control" onClick={close} type="button"><X size={18} /></button>
              </div>
            </div>
            <div className="media-viewer-stage">
              {media.length > 1 && <button aria-label={t('previous')} className="viewer-arrow" onClick={() => move(-1)} type="button"><ChevronLeft size={22} /></button>}
              <AnimatePresence mode="wait">
                <m.img
                  alt={selected.alt[locale]}
                  animate={{ opacity: 1, scale: zoom }}
                  className="media-viewer-image"
                  exit={{ opacity: 0 }}
                  initial={{ opacity: reduceMotion ? 1 : 0 }}
                  key={selected.id}
                  src={selected.src}
                  transition={{ duration: reduceMotion ? 0 : 0.2 }}
                />
              </AnimatePresence>
              {media.length > 1 && <button aria-label={t('next')} className="viewer-arrow" onClick={() => move(1)} type="button"><ChevronRight size={22} /></button>}
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
