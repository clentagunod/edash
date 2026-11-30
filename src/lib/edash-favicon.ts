/**
 * The browser-tab icon for E-Dash's own pages (homepage / school directory,
 * privacy policy, school registration). School pages show the selected
 * school's logo instead (app-config `updateSchoolFavicon`), so these pages
 * must set the E-Dash logo explicitly or the last school's logo lingers.
 * Only depends on asset-images, so the registration entry (no tenant) can use it.
 */
import { resolveAssetImage } from './asset-images';

export const EDASH_LOGO_URL = '/assets/edash/edash.webp';

const SCHOOL_NEUTRAL_PATH = /^\/(?:(?:index|select-school|privacy-policy)(?:\.html)?)?\/?$/i;

/** True for routes that belong to E-Dash itself rather than a selected school. */
export function isSchoolNeutralPath(pathname: string = window.location.pathname): boolean {
  return SCHOOL_NEUTRAL_PATH.test(pathname);
}

/** Shows the E-Dash logo as the tab icon. Returns a function that restores the previous icon. */
export function showEdashFavicon(doc: Document = document): () => void {
  const existing = doc.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const previousHref = existing?.getAttribute('href') ?? null;
  const favicon = existing || doc.createElement('link');
  favicon.rel = 'icon';
  favicon.removeAttribute('type');
  favicon.removeAttribute('onerror');
  favicon.setAttribute('href', EDASH_LOGO_URL);
  if (!favicon.isConnected) doc.head.append(favicon);
  // Fall back to the PNG logo if the WebP file is not there yet.
  void resolveAssetImage(EDASH_LOGO_URL).then((found) => {
    if (found !== EDASH_LOGO_URL && favicon.getAttribute('href') === EDASH_LOGO_URL) favicon.setAttribute('href', found);
  });
  return () => {
    if (previousHref) favicon.setAttribute('href', previousHref);
  };
}
