/** True when the visitor asked the operating system to minimize motion. */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Fades `[data-reveal]` sections in as they scroll into view. Content stays
 * visible without JavaScript, with reduced motion, or without
 * IntersectionObserver: only this function hides it, and only when it can
 * also reveal it. Returns a cleanup function.
 */
export function revealOnScroll(root: ParentNode): () => void {
  const targets = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
    targets.forEach(target => { target.dataset.reveal = 'shown'; });
    return () => {};
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      (entry.target as HTMLElement).dataset.reveal = 'shown';
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  targets.forEach(target => {
    target.dataset.reveal = 'hidden';
    observer.observe(target);
  });
  return () => {
    observer.disconnect();
    targets.forEach(target => { target.dataset.reveal = 'shown'; });
  };
}
