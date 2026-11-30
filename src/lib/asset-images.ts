/**
 * WebP-first images for files in public/assets, with automatic fallback.
 *
 * The site prefers `.webp` for every local `/assets/...` image. Paths that
 * still say `.png`, `.jpg` or `.jpeg` (for example a school logo address
 * saved in the registry) are asked for as `.webp` first, and if that file
 * does not exist the original file is used instead. A `.webp` path whose
 * file is missing falls back to `.png`, `.jpg`, then `.jpeg`. So the site
 * works before, during and after converting images, one file at a time.
 *
 * Remote (https) images and data: URLs are never changed.
 * No imports, so the registration entry (no tenant) can use it too.
 */
const RASTER_EXTENSION = /\.(png|jpe?g)$/i;
const WEBP_EXTENSION = /\.webp$/i;
const FALLBACK_EXTENSIONS = ['.png', '.jpg', '.jpeg'];
const ATTEMPT_ATTRIBUTE = 'data-asset-fallback';

interface SplitUrl { prefix: string; path: string; suffix: string }

/** Splits a same-site `/assets/...` URL (relative or absolute) into its parts, or null for anything else. */
function splitLocalAsset(url: string): SplitUrl | null {
  if (typeof url !== 'string' || !url) return null;
  let prefix = '';
  let rest = url;
  if (/^https?:\/\//i.test(url)) {
    const origin = typeof window === 'undefined' ? '' : window.location.origin;
    if (!origin || !url.startsWith(`${origin}/`)) return null;
    prefix = origin;
    rest = url.slice(origin.length);
  }
  if (!rest.startsWith('/assets/')) return null;
  const queryAt = rest.search(/[?#]/);
  const path = queryAt === -1 ? rest : rest.slice(0, queryAt);
  const suffix = queryAt === -1 ? '' : rest.slice(queryAt);
  return { prefix, path, suffix };
}

/** The `.webp` version of a local `/assets` .png/.jpg/.jpeg image; any other URL is returned unchanged. */
export function preferWebp(url: string): string {
  const parts = splitLocalAsset(url);
  if (!parts || !RASTER_EXTENSION.test(parts.path)) return url;
  return `${parts.prefix}${parts.path.replace(RASTER_EXTENSION, '.webp')}${parts.suffix}`;
}

/** URLs to try, in order, for an image reference (WebP first for local assets). */
export function assetImageCandidates(url: string): string[] {
  const parts = splitLocalAsset(url);
  if (!parts) return url ? [url] : [];
  const build = (path: string) => `${parts.prefix}${path}${parts.suffix}`;
  if (RASTER_EXTENSION.test(parts.path)) return [build(parts.path.replace(RASTER_EXTENSION, '.webp')), url];
  if (WEBP_EXTENSION.test(parts.path)) return [url, ...FALLBACK_EXTENSIONS.map((extension) => build(parts.path.replace(WEBP_EXTENSION, extension)))];
  return [url];
}

const resolved = new Map<string, Promise<string>>();

function loads(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });
}

/**
 * The first candidate that actually loads (remembered per URL). For places that
 * cannot react to an <img> error themselves, such as the tab icon.
 */
export function resolveAssetImage(url: string): Promise<string> {
  const candidates = assetImageCandidates(url);
  if (candidates.length < 2 || typeof Image === 'undefined') return Promise.resolve(candidates[0] ?? url);
  const known = resolved.get(url);
  if (known) return known;
  const lookup = (async () => {
    for (const candidate of candidates) if (await loads(candidate)) return candidate;
    return candidates[candidates.length - 1];
  })();
  resolved.set(url, lookup);
  return lookup;
}

/** Fetches the first candidate that responds OK; throws the last failure if none do. */
export async function fetchAssetImage(url: string, init?: RequestInit): Promise<Response> {
  let failure: unknown = new Error('Image not found.');
  for (const candidate of assetImageCandidates(url)) {
    try {
      const response = await fetch(candidate, init);
      if (response.ok) return response;
      failure = new Error(`Image request failed (${response.status}).`);
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') throw error;
      failure = error;
    }
  }
  throw failure;
}

/**
 * Listens once, document-wide, for local <img> load errors and retries the next
 * candidate before the page's own error handling (such as hiding the image or
 * showing a fallback icon) sees the failure. Returns a cleanup function.
 */
export function installAssetImageFallback(doc: Document = document): () => void {
  const onError = (event: Event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    const failed = image.getAttribute('src') || '';
    // The original address this image asked for (kept across retries), so the order stays stable.
    let requested = image.getAttribute(ATTEMPT_ATTRIBUTE) || failed;
    let candidates = assetImageCandidates(requested);
    if (!candidates.includes(failed)) {
      // The page pointed this <img> at a different image since the last retry.
      requested = failed;
      candidates = assetImageCandidates(failed);
    }
    const attempt = candidates.indexOf(failed) + 1;
    if (attempt <= 0 || attempt >= candidates.length) {
      image.removeAttribute(ATTEMPT_ATTRIBUTE);
      return; // Nothing left to try: let the page's own error handling run.
    }
    image.setAttribute(ATTEMPT_ATTRIBUTE, requested);
    // Keep this failure from reaching handlers that would hide the image.
    event.stopImmediatePropagation();
    image.setAttribute('src', candidates[attempt]);
  };
  doc.addEventListener('error', onError, true);
  return () => doc.removeEventListener('error', onError, true);
}
