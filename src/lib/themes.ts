export const APP_THEMES = [
  'Light', 'Dark', 'Dracula', 'Monokai', 'Beach', 'Nord', 'Forest', 'ClentIndustries Theme',
  'Darcula', 'High Contrast', 'Solarized Light', 'Gruvbox Dark', 'Catppuccin Latte',
] as const;

const DARK_THEMES: ReadonlySet<AppTheme> = new Set<AppTheme>([
  'Dark', 'Dracula', 'Monokai', 'Nord', 'Forest', 'ClentIndustries Theme', 'Darcula', 'High Contrast', 'Gruvbox Dark',
]);

export type AppTheme = typeof APP_THEMES[number];

export function isAppTheme(theme: unknown): theme is AppTheme {
  return typeof theme === 'string' && (APP_THEMES as readonly string[]).includes(theme);
}

export function isDarkAppTheme(theme: AppTheme): boolean {
  return DARK_THEMES.has(theme);
}

export function appThemeId(theme: AppTheme): string {
  return theme.toLowerCase().replace(/\s+/g, '-');
}

export function appThemeFromId(themeId: string): AppTheme | undefined {
  return APP_THEMES.find((theme) => appThemeId(theme) === themeId);
}
