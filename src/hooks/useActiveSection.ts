import { useEffect, useState } from 'react';

/**
 * Tracks which of the given page sections is currently being read, for
 * highlighting an in-page navigation. Falls back to the first section (or the
 * one last selected) when IntersectionObserver is unavailable.
 */
export function useActiveSection(ids: readonly string[], enabled: boolean): [string, (id: string) => void] {
  const [activeId, setActiveId] = useState(ids[0] ?? '');
  const key = ids.join('|');

  useEffect(() => {
    setActiveId(ids[0] ?? '');
    if (!enabled || typeof IntersectionObserver === 'undefined') return undefined;
    const targets = ids.map(id => document.getElementById(id)).filter((target): target is HTMLElement => Boolean(target));
    if (!targets.length) return undefined;
    const visible = new Set<string>();
    const pickActive = () => {
      const atPageEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const next = atPageEnd && window.scrollY > 0 && visible.has(ids[ids.length - 1]) ? ids[ids.length - 1] : ids.find(id => visible.has(id));
      if (next) setActiveId(next);
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      }
      pickActive();
    }, { rootMargin: '-15% 0px -55% 0px' });
    targets.forEach(target => observer.observe(target));
    window.addEventListener('scroll', pickActive, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', pickActive);
    };
    // `key` stands in for the ids array so callers may pass a fresh literal each render.
  }, [key, enabled]);

  return [activeId, setActiveId];
}
