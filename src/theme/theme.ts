export type ResolvedTheme = 'light' | 'dark';
export type ThemePreference = ResolvedTheme | 'system';

export const THEME_STORAGE_KEY = 'portfolio-v2-theme';
const SYSTEM_THEME_QUERY = '(prefers-color-scheme: dark)';

export function parseThemePreference(value: string | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function readThemePreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function persistThemePreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // The current tab can still apply the preference.
  }
}

function getSystemThemeQuery(): MediaQueryList | undefined {
  try {
    return window.matchMedia(SYSTEM_THEME_QUERY);
  } catch {
    return undefined;
  }
}

export function readSystemTheme(): ResolvedTheme {
  return getSystemThemeQuery()?.matches === false ? 'light' : 'dark';
}

export function subscribeToSystemTheme(onChange: () => void) {
  const query = getSystemThemeQuery();
  if (!query) return () => {};

  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
