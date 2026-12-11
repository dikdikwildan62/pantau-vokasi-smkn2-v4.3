export type ThemeMode = 'default' | 'bright' | 'dark' | 'glossy';

export const THEME_STORAGE_KEY = 'pantauvokasi_theme';

export interface ThemeOptionMeta {
  id: ThemeMode;
  label: string;
  description: string;
  swatches: [string, string, string];
}

export const THEME_OPTIONS: ThemeOptionMeta[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'Bersih, netral, profesional',
    swatches: ['#f8fafc', '#0a2540', '#0d9488'],
  },
  {
    id: 'bright',
    label: 'Bright',
    description: 'Cerah, segar, penuh warna',
    swatches: ['#f5f9ff', '#2563eb', '#047857'],
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Gelap kontras, aksen neon lembut',
    swatches: ['#0b0f19', '#131b2b', '#22d3ee'],
  },
  {
    id: 'glossy',
    label: 'Glossy',
    description: 'Efek kaca transparan & kilau halus',
    swatches: ['#cffafe', '#ffffff', '#1e3a8a'],
  },
];

export function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'default' || value === 'bright' || value === 'dark' || value === 'glossy';
}

export function getSavedTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeMode(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage access restriction errors
  }
  return 'default';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
}

export function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
}
