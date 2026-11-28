import { useEffect, useRef, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../../theme/ThemeContext';
import type { ThemePreference } from '../../theme/theme';
import { useLocale } from '../../i18n/useLocale';

const options: readonly {
  value: ThemePreference;
  labelKey: 'lightTheme' | 'darkTheme' | 'systemTheme';
  Icon: typeof Sun;
}[] = [
  { value: 'light', labelKey: 'lightTheme', Icon: Sun },
  { value: 'dark', labelKey: 'darkTheme', Icon: Moon },
  { value: 'system', labelKey: 'systemTheme', Icon: Monitor },
];

export default function ThemeSwitcher() {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const controlRef = useRef<HTMLDivElement>(null);
  const activeOption = options.find((option) => option.value === preference) ?? options[2];
  const ActiveIcon = preference === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        controlRef.current?.querySelector<HTMLButtonElement>('.theme-control-trigger')?.focus();
      }
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !controlRef.current?.contains(event.target)) setOpen(false);
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  return (
    <div className="theme-control" ref={controlRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('theme')}: ${t(activeOption.labelKey)}`}
        className="icon-control theme-control-trigger"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <ActiveIcon aria-hidden="true" size={18} />
      </button>
      {open && (
        <div aria-label={t('theme')} className="theme-menu" role="menu">
          {options.map(({ value, labelKey, Icon }) => (
            <button
              aria-checked={preference === value}
              className="theme-menu-option"
              key={value}
              onClick={() => {
                setPreference(value);
                setOpen(false);
              }}
              role="menuitemradio"
              type="button"
            >
              <Icon aria-hidden="true" size={16} />
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
