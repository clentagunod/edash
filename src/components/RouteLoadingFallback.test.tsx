import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const shell = vi.hoisted(() => ({ applySavedTheme: vi.fn(), renderShell: vi.fn() }));
vi.mock('../lib/shell', () => shell);

import RouteLoadingFallback from './RouteLoadingFallback';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('RouteLoadingFallback', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    shell.applySavedTheme.mockReset();
    shell.renderShell.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.history.replaceState(null, '', '/');
  });

  it('opens a print studio URL on the studio loading screen without the app shell', async () => {
    window.history.replaceState(null, '', '/pages/print-card?schoolYear=2026-2027');
    await act(async () => root.render(<RouteLoadingFallback pageLoading />));
    expect(container.querySelector('.print-studio-loading h1')?.textContent).toBe('Learner Card (SF9)');
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe('Opening studio');
    expect(container.querySelector('#sidebarMount')).toBeNull();
    expect(shell.renderShell).not.toHaveBeenCalled();
  });

  it('keeps other pages inside the app shell', async () => {
    window.history.replaceState(null, '', '/pages/student-card');
    await act(async () => root.render(<RouteLoadingFallback pageLoading />));
    expect(container.querySelector('.print-studio-loading')).toBeNull();
    expect(container.querySelector('#sidebarMount')).not.toBeNull();
    expect(container.querySelector('.app-route-loading')?.textContent).toContain('Loading page');
    await vi.waitFor(() => expect(shell.renderShell).toHaveBeenCalledOnce());
  });

  it('uses the standalone state for non-page routes, even at a studio-like path', async () => {
    window.history.replaceState(null, '', '/pages/print-card');
    await act(async () => root.render(<RouteLoadingFallback pageLoading={false} />));
    expect(container.querySelector('.print-studio-loading')).toBeNull();
    expect(container.querySelector('.app-loading')).not.toBeNull();
  });
});
