import { afterEach, describe, expect, it } from 'vitest';
import { EDASH_LOGO_URL, isSchoolNeutralPath, showEdashFavicon } from './edash-favicon';

const icon = () => document.querySelector<HTMLLinkElement>('link[rel="icon"]');

describe('E-Dash favicon', () => {
  afterEach(() => { document.head.querySelectorAll('link[rel="icon"]').forEach((link) => link.remove()); });

  it('replaces a school logo in the tab with the E-Dash logo', () => {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.setAttribute('href', '/assets/schools/sample-logo.png');
    link.setAttribute('onerror', 'this.remove()');
    document.head.append(link);
    showEdashFavicon();
    expect(icon()?.getAttribute('href')).toBe(EDASH_LOGO_URL);
    expect(icon()?.hasAttribute('onerror')).toBe(false);
  });

  it('creates the tab icon when the page has none', () => {
    showEdashFavicon();
    expect(icon()?.getAttribute('href')).toBe(EDASH_LOGO_URL);
  });

  it('restores the previous icon when the returned function is called', () => {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.setAttribute('href', '/assets/schools/sample-logo.png');
    document.head.append(link);
    const restore = showEdashFavicon();
    restore();
    expect(icon()?.getAttribute('href')).toBe('/assets/schools/sample-logo.png');
  });

  it.each(['/', '/select-school', '/select-school/', '/select-school.html', '/index.html', '/privacy-policy'])('treats %s as an E-Dash page', (path) => {
    expect(isSchoolNeutralPath(path)).toBe(true);
  });

  it.each(['/login', '/login/sample-school', '/parent', '/parent/sample-school', '/pages/dashboard', '/register-school'])('treats %s as a school page', (path) => {
    expect(isSchoolNeutralPath(path)).toBe(false);
  });
});
