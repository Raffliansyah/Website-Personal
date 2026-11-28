import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ThemeContext } from './ThemeContext';
import {
  parseThemePreference,
  persistThemePreference,
  readSystemTheme,
  readThemePreference,
  subscribeToSystemTheme,
  THEME_STORAGE_KEY,
} from './theme';
import type { ThemePreference } from './theme';

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, updatePreference] = useState(readThemePreference);
  const systemTheme = useSyncExternalStore(subscribeToSystemTheme, readSystemTheme);
  const resolvedTheme = preference === 'system' ? systemTheme : preference;

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    function syncPreference(event: StorageEvent) {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;

      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }

      updatePreference(parseThemePreference(event.newValue));
    }

    window.addEventListener('storage', syncPreference);
    return () => window.removeEventListener('storage', syncPreference);
  }, []);

  function setPreference(nextPreference: ThemePreference) {
    updatePreference(nextPreference);
    persistThemePreference(nextPreference);
  }

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}
