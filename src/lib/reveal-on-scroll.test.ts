import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealOnScroll } from './reveal-on-scroll';

type ObserverCallback = (entries: Array<{ isIntersecting: boolean; target: Element }>) => void;

function section(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = '<section data-reveal></section><p>Always visible</p>';
  return root;
}

function stubMotionPreference(reduce: boolean) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reduce })));
}

describe('revealOnScroll', () => {
  let callback: ObserverCallback;
  const observe = vi.fn();
  const unobserve = vi.fn();
  const disconnect = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', vi.fn((handler: ObserverCallback) => {
      callback = handler;
      return { observe, unobserve, disconnect };
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it('hides a section until it scrolls into view', () => {
    stubMotionPreference(false);
    const root = section();
    revealOnScroll(root);
    expect(root.querySelector('section')?.dataset.reveal).toBe('hidden');
  });

  it('shows a section once it intersects the viewport', () => {
    stubMotionPreference(false);
    const root = section();
    const target = root.querySelector('section')!;
    revealOnScroll(root);
    callback([{ isIntersecting: true, target }]);
    expect(target.dataset.reveal).toBe('shown');
    expect(unobserve).toHaveBeenCalledWith(target);
  });

  it('shows every section immediately when reduced motion is requested', () => {
    stubMotionPreference(true);
    const root = section();
    revealOnScroll(root);
    expect(root.querySelector('section')?.dataset.reveal).toBe('shown');
    expect(IntersectionObserver).not.toHaveBeenCalled();
  });

  it('leaves sections visible after cleanup', () => {
    stubMotionPreference(false);
    const root = section();
    const cleanup = revealOnScroll(root);
    cleanup();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(root.querySelector('section')?.dataset.reveal).toBe('shown');
  });
});
