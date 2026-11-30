import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetImageCandidates, fetchAssetImage, installAssetImageFallback, preferWebp } from './asset-images';

describe('preferWebp', () => {
  it.each([
    ['/assets/edash/edash.png', '/assets/edash/edash.webp'],
    ['/assets/panag/logo.jpg', '/assets/panag/logo.webp'],
    ['/assets/mapaso/logo.JPEG', '/assets/mapaso/logo.webp'],
    ['/assets/school/logo.png?v=2#top', '/assets/school/logo.webp?v=2#top'],
    [`${window.location.origin}/assets/school/logo.png`, `${window.location.origin}/assets/school/logo.webp`],
  ])('asks for %s as %s', (input, expected) => {
    expect(preferWebp(input)).toBe(expected);
  });

  it.each([
    'https://res.cloudinary.com/demo/image/upload/logo.png',
    'data:image/png;base64,AAAA',
    '/assets/edash/video.mp4',
    '/assets/edash/edash.webp',
    '/images/logo.png',
    '',
  ])('leaves %s unchanged', (input) => {
    expect(preferWebp(input)).toBe(input);
  });
});

describe('assetImageCandidates', () => {
  it('tries WebP first, then the original file, for a .png or .jpg path', () => {
    expect(assetImageCandidates('/assets/panag/logo.jpg')).toEqual(['/assets/panag/logo.webp', '/assets/panag/logo.jpg']);
  });

  it('falls back from a missing .webp to .png, .jpg and .jpeg', () => {
    expect(assetImageCandidates('/assets/edash/edash.webp')).toEqual([
      '/assets/edash/edash.webp', '/assets/edash/edash.png', '/assets/edash/edash.jpg', '/assets/edash/edash.jpeg',
    ]);
  });

  it('only tries the address itself for remote images', () => {
    expect(assetImageCandidates('https://example.org/logo.png')).toEqual(['https://example.org/logo.png']);
  });
});

describe('installAssetImageFallback', () => {
  let cleanup = () => {};
  afterEach(() => { cleanup(); document.body.innerHTML = ''; });

  function failLoad(image: HTMLImageElement) {
    image.dispatchEvent(new Event('error'));
  }

  it('retries the original file when the WebP version is missing, without the page seeing the failure', () => {
    cleanup = installAssetImageFallback(document);
    const image = document.createElement('img');
    image.setAttribute('src', '/assets/edash/edash.webp');
    const pageHandler = vi.fn();
    image.addEventListener('error', pageHandler);
    document.body.append(image);

    failLoad(image);
    expect(image.getAttribute('src')).toBe('/assets/edash/edash.png');
    expect(pageHandler).not.toHaveBeenCalled();

    failLoad(image);
    expect(image.getAttribute('src')).toBe('/assets/edash/edash.jpg');
  });

  it('lets the page handle the error once every candidate has failed', () => {
    cleanup = installAssetImageFallback(document);
    const image = document.createElement('img');
    image.setAttribute('src', '/assets/school/logo.png');
    const pageHandler = vi.fn();
    image.addEventListener('error', pageHandler);
    document.body.append(image);

    failLoad(image);
    expect(image.getAttribute('src')).toBe('/assets/school/logo.png');
    expect(pageHandler).toHaveBeenCalledOnce();
  });

  it('starts over when the page points the image at a different file', () => {
    cleanup = installAssetImageFallback(document);
    const image = document.createElement('img');
    image.setAttribute('src', '/assets/one/logo.webp');
    document.body.append(image);
    failLoad(image);
    image.setAttribute('src', '/assets/two/logo.webp');
    failLoad(image);
    expect(image.getAttribute('src')).toBe('/assets/two/logo.png');
  });

  it('never touches remote images', () => {
    cleanup = installAssetImageFallback(document);
    const image = document.createElement('img');
    image.setAttribute('src', 'https://example.org/logo.webp');
    const pageHandler = vi.fn();
    image.addEventListener('error', pageHandler);
    document.body.append(image);
    failLoad(image);
    expect(image.getAttribute('src')).toBe('https://example.org/logo.webp');
    expect(pageHandler).toHaveBeenCalledOnce();
  });
});

describe('fetchAssetImage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the WebP file when it exists', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('webp', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchAssetImage('/assets/school/logo.png');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/assets/school/logo.webp', undefined);
  });

  it('falls back to the original file when the WebP file is missing', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('png', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await fetchAssetImage('/assets/school/logo.png');
    expect(await response.text()).toBe('png');
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/assets/school/logo.webp', '/assets/school/logo.png']);
  });

  it('throws when no candidate exists', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    await expect(fetchAssetImage('/assets/school/logo.png')).rejects.toThrow();
  });
});
