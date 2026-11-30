import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_THEMES, appThemeFromId, appThemeId, isAppTheme, isDarkAppTheme } from './themes';

describe('app themes', () => {
  it('registers the ClentIndustries visual theme and its persistent id', () => {
    const theme = 'ClentIndustries Theme';

    expect(APP_THEMES).toContain(theme);
    expect(isAppTheme(theme)).toBe(true);
    expect(appThemeId(theme)).toBe('clentindustries-theme');
    expect(appThemeFromId('clentindustries-theme')).toBe(theme);
    expect(isDarkAppTheme(theme)).toBe(true);
  });

  it.each([
    ['Darcula', 'darcula', true],
    ['High Contrast', 'high-contrast', true],
    ['Gruvbox Dark', 'gruvbox-dark', true],
    ['Solarized Light', 'solarized-light', false],
    ['Catppuccin Latte', 'catppuccin-latte', false],
  ] as const)('registers %s with id %s (dark: %s)', (theme, id, dark) => {
    expect(isAppTheme(theme)).toBe(true);
    expect(appThemeId(theme)).toBe(id);
    expect(appThemeFromId(id)).toBe(theme);
    expect(isDarkAppTheme(theme)).toBe(dark);
  });
});

describe('theme lists stay in sync', () => {
  const root = join(__dirname, '..', '..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');

  it('lets Firestore rules accept exactly the app themes', () => {
    const list = /prefs\.theme in \[([^\]]+)\]/.exec(read('firestore.rules'))?.[1] ?? '';
    expect(JSON.parse(`[${list}]`)).toEqual([...APP_THEMES]);
  });

  it('ships the same rules in the standalone provisioner', () => {
    expect(read('src/edash_provision/assets/firestore.rules')).toBe(read('firestore.rules'));
  });

  it('offers every theme in the Preferences picker', () => {
    const options = [...read('src/pages/markup/preferences.htm').matchAll(/<option value="([^"]+)">/g)].map((match) => match[1]);
    for (const theme of APP_THEMES) expect(options).toContain(theme);
  });

  it('maps every theme in the early theme script and marks the dark ones', () => {
    const html = read('index.html');
    for (const theme of APP_THEMES) expect(html).toContain(`'${theme}': '${appThemeId(theme)}'`);
    const darkList = /\[([^\]]+)\]\.includes\(__lpsSavedTheme\)/.exec(html)?.[1] ?? '';
    const darkIds = darkList.split(',').map((value) => value.trim().replace(/'/g, ''));
    expect(darkIds.sort()).toEqual(APP_THEMES.filter(isDarkAppTheme).map(appThemeId).sort());
  });

  it('styles every theme except the defaults in themes.css', () => {
    const css = read('src/styles/themes.css');
    for (const theme of APP_THEMES.filter((name) => name !== 'Light' && name !== 'Dark')) {
      expect(css).toContain(`body[data-theme="${appThemeId(theme)}"] {`);
    }
  });
});

