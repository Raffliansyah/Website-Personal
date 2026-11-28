import { m, useReducedMotion } from 'motion/react';
import { ArrowDown, ArrowUp, CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { usePublishedProjects } from '../../data/published';
import { useLocale } from '../../i18n/useLocale';
import type { MessageKey } from '../../i18n/messages';

const sectionCommands: readonly { id: string; labelKey: MessageKey }[] = [
  { id: 'home', labelKey: 'navHome' },
  { id: 'about', labelKey: 'navAbout' },
  { id: 'experience', labelKey: 'navExperience' },
  { id: 'projects', labelKey: 'navProjects' },
  { id: 'skills', labelKey: 'navSkills' },
  { id: 'credentials', labelKey: 'navCredentials' },
  { id: 'community', labelKey: 'navCommunity' },
  { id: 'contact', labelKey: 'navContact' },
];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
}

export default function CommandPalette({ open, onClose, onOpen }: CommandPaletteProps) {
  const projects = usePublishedProjects();
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo(() => [
    ...sectionCommands.map(({ id, labelKey }) => ({
      id,
      label: t(labelKey),
      destination: id === 'home' ? '/' : `/#${id}`,
      keywords: id,
      type: t('sectionLabel'),
    })),
    {
      id: 'projects-all',
      label: t('projectsPageTitle'),
      destination: '/projects',
      keywords: 'work portfolio',
      type: t('navProjects'),
    },
    ...projects.map((project) => ({
      id: project.id,
      label: project.name,
      destination: `/projects/${project.slug}`,
      keywords: project.technologies.join(' '),
      type: project.category === 'personal' ? t('personalProject') : t('professionalProject'),
    })),
  ], [projects, t]);

  const filteredCommands = commands.filter((command) =>
    `${command.label} ${command.keywords} ${command.type}`.toLocaleLowerCase(locale)
      .includes(query.trim().toLocaleLowerCase(locale)),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) onClose();
        else onOpen();
      }
    }

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [onClose, onOpen, open]);

  function choose(destination: string) {
    onClose();
    if (location.pathname === destination) return;
    navigate(destination);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (filteredCommands.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filteredCommands.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && filteredCommands[activeIndex]) {
      event.preventDefault();
      choose(filteredCommands[activeIndex].destination);
    }
  }

  return (
    <dialog
      aria-labelledby="command-title"
      className="command-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      ref={dialogRef}
    >
      <m.div
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="command-panel"
        initial={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.985 }}
        transition={{ duration: reduceMotion ? 0 : 0.18 }}
      >
        <div className="command-heading">
          <div>
            <p className="eyebrow">{t('commandHint')}</p>
            <h2 id="command-title">{t('commandTitle')}</h2>
          </div>
          <button aria-label={t('close')} className="icon-control" onClick={onClose} type="button">×</button>
        </div>
        <label className="command-search">
          <Search aria-hidden="true" size={18} />
          <span className="visually-hidden">{t('commandPlaceholder')}</span>
          <input
            aria-activedescendant={filteredCommands[activeIndex] ? `command-${filteredCommands[activeIndex].id}` : undefined}
            aria-controls="command-results"
            aria-expanded="true"
            aria-haspopup="listbox"
            autoComplete="off"
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={t('commandPlaceholder')}
            ref={inputRef}
            role="combobox"
            value={query}
          />
          <kbd>ESC</kbd>
        </label>
        <div aria-label={t('commandTitle')} className="command-results" id="command-results" role="listbox">
          {filteredCommands.length ? filteredCommands.map((command, index) => (
            <button
              aria-selected={activeIndex === index}
              className={`command-result${activeIndex === index ? ' is-active' : ''}`}
              id={`command-${command.id}`}
              key={command.id}
              onClick={() => choose(command.destination)}
              onMouseEnter={() => setActiveIndex(index)}
              role="option"
              type="button"
            >
              <span>{command.label}</span>
              <small>{command.type}</small>
              <CornerDownLeft aria-hidden="true" size={15} />
            </button>
          )) : <p className="command-empty">{t('commandEmpty')}</p>}
        </div>
        <div className="command-legend">
          <span><ArrowUp aria-hidden="true" size={13} /><ArrowDown aria-hidden="true" size={13} /> {t('commandHint')}</span>
          <kbd>ENTER</kbd>
        </div>
      </m.div>
    </dialog>
  );
}
