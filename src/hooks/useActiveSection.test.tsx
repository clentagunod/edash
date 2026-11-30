import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useActiveSection } from './useActiveSection';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

type ObserverCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
let observerCallback: ObserverCallback | null = null;
const observed: Element[] = [];
const disconnect = vi.fn();

class FakeIntersectionObserver {
  constructor(callback: ObserverCallback) { observerCallback = callback; }
  observe(target: Element) { observed.push(target); }
  unobserve() {}
  disconnect() { disconnect(); }
}

const IDS = ['first', 'second', 'third'];

function Probe({ enabled }: { enabled: boolean }) {
  const [active] = useActiveSection(IDS, enabled);
  return createElement('div', null,
    createElement('output', null, active),
    ...IDS.map(id => createElement('section', { id, key: id })));
}

describe('useActiveSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    observerCallback = null;
    observed.length = 0;
    disconnect.mockReset();
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  const active = () => container.querySelector('output')!.textContent;
  const section = (id: string) => container.querySelector(`#${id}`)!;

  it('starts on the first section', async () => {
    await act(async () => root.render(createElement(Probe, { enabled: true })));
    expect(active()).toBe('first');
    expect(observed.map(target => target.id)).toEqual(IDS);
  });

  it('marks the earliest section that is in the reading band', async () => {
    await act(async () => root.render(createElement(Probe, { enabled: true })));
    act(() => observerCallback!([{ target: section('second'), isIntersecting: true }, { target: section('third'), isIntersecting: true }]));
    expect(active()).toBe('second');
    act(() => observerCallback!([{ target: section('second'), isIntersecting: false }]));
    expect(active()).toBe('third');
  });

  it('does not observe while disabled and disconnects on unmount', async () => {
    await act(async () => root.render(createElement(Probe, { enabled: false })));
    expect(observerCallback).toBeNull();
    await act(async () => root.render(createElement(Probe, { enabled: true })));
    expect(observerCallback).not.toBeNull();
    await act(async () => root.render(null));
    expect(disconnect).toHaveBeenCalled();
  });

  it('keeps the first section when IntersectionObserver is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    await act(async () => root.render(createElement(Probe, { enabled: true })));
    expect(active()).toBe('first');
  });
});
