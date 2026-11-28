import { useTheme } from '../../theme/ThemeContext';
import type { ThemePreference } from '../../theme/theme';
import './ThemeSwitcher.css';

const options: readonly { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export default function ThemeSwitcher() {
  const { preference, setPreference } = useTheme();

  return (
    <fieldset className="theme-switcher">
      <legend>Color theme</legend>
      {options.map(({ value, label }) => (
        <label className="theme-switcher-option" key={value}>
          <input
            type="radio"
            name="color-theme"
            value={value}
            checked={preference === value}
            onChange={() => setPreference(value)}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
