import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTooltips } from './tooltips';

function pointer(type: 'pointerover' | 'pointerout', target: Element, pointerType = 'mouse', relatedTarget: Element | null = null) {
  const event = new Event(type, { bubbles: true }) as Event & { pointerType: string; relatedTarget: Element | null };
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
  target.dispatchEvent(event);
}

describe('shared tooltip', () => {
  let cleanup: () => void;
  const tooltip = () => document.getElementById('appTooltip') as HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <span id="hint" data-tip="Learner Reference Number">LRN</span>
      <button id="icon" aria-label="Refresh list"><svg></svg></button>
      <button id="text" aria-label="Save changes">Save</button>
      <a id="native" href="#" title="Open the masterlist">Masterlist</a>
      <span id="off" data-tip="off" title="Hidden">Off</span>`;
    cleanup = installTooltips(document);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('shows a data-tip hint after a short hover delay and links it for screen readers', () => {
    const hint = document.getElementById('hint')!;
    pointer('pointerover', hint);
    expect(tooltip().hidden).toBe(true);
    vi.advanceTimersByTime(400);
    expect(tooltip().hidden).toBe(false);
    expect(tooltip().textContent).toBe('Learner Reference Number');
    expect(tooltip().getAttribute('role')).toBe('tooltip');
    expect(hint.getAttribute('aria-describedby')).toBe('appTooltip');
  });

  it('hides on pointer leave and restores the original description', () => {
    const hint = document.getElementById('hint')!;
    hint.setAttribute('aria-describedby', 'existing');
    pointer('pointerover', hint);
    vi.advanceTimersByTime(400);
    expect(hint.getAttribute('aria-describedby')).toBe('existing appTooltip');
    pointer('pointerout', hint);
    expect(tooltip().hidden).toBe(true);
    expect(hint.getAttribute('aria-describedby')).toBe('existing');
  });

  it('uses the aria-label of an icon-only button without repeating it as a description', () => {
    const icon = document.getElementById('icon')!;
    pointer('pointerover', icon);
    vi.advanceTimersByTime(400);
    expect(tooltip().textContent).toBe('Refresh list');
    expect(icon.hasAttribute('aria-describedby')).toBe(false);
  });

  it('does not show for a button that already has visible text', () => {
    pointer('pointerover', document.getElementById('text')!);
    vi.advanceTimersByTime(400);
    expect(tooltip().hidden).toBe(true);
  });

  it('replaces a native title so only one tooltip appears', () => {
    const link = document.getElementById('native')!;
    pointer('pointerover', link);
    vi.advanceTimersByTime(400);
    expect(link.hasAttribute('title')).toBe(false);
    expect(tooltip().textContent).toBe('Open the masterlist');
  });

  it('respects data-tip="off"', () => {
    pointer('pointerover', document.getElementById('off')!);
    vi.advanceTimersByTime(400);
    expect(tooltip().hidden).toBe(true);
  });

  it('never shows for touch input', () => {
    pointer('pointerover', document.getElementById('hint')!, 'touch');
    vi.advanceTimersByTime(400);
    expect(tooltip().hidden).toBe(true);
  });

  it('shows immediately on keyboard focus and hides with Escape', () => {
    const icon = document.getElementById('icon')!;
    icon.focus();
    expect(tooltip().hidden).toBe(false);
    expect(tooltip().textContent).toBe('Refresh list');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(tooltip().hidden).toBe(true);
  });

  it('installs only one tooltip per document and removes it on cleanup', () => {
    const second = installTooltips(document);
    expect(document.querySelectorAll('#appTooltip')).toHaveLength(1);
    second();
    expect(document.querySelectorAll('#appTooltip')).toHaveLength(1);
    cleanup();
    expect(document.getElementById('appTooltip')).toBeNull();
    cleanup = () => {};
  });
});
