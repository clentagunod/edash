import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const shell = vi.hoisted(() => ({ applySavedTheme: vi.fn() }));
vi.mock('../lib/shell', () => shell);

import PrintStudioLoading, { PrintStudioSteps } from './PrintStudioLoading';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('PrintStudioLoading', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    shell.applySavedTheme.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const stepStates = () => [...container.querySelectorAll('.print-studio-steps li')].map((step) => [step.textContent, step.getAttribute('data-state')]);

  it('names the printable being prepared', async () => {
    await act(async () => root.render(<PrintStudioLoading kind="student-card" step="opening" />));
    expect(container.querySelector('h1')?.textContent).toBe('Learner Card (SF9)');
    expect(document.title).toBe('Preparing Learner Card (SF9)');
  });

  it('falls back to a generic title when the printable is unknown', async () => {
    await act(async () => root.render(<PrintStudioLoading kind={null} step="opening" />));
    expect(container.querySelector('h1')?.textContent).toBe('Print studio');
  });

  it('marks earlier steps done, the current step active, and later steps upcoming', async () => {
    await act(async () => root.render(<PrintStudioLoading kind="good-moral" step="access" />));
    expect(stepStates()).toEqual([['Opening studio', 'done'], ['Checking access', 'current'], ['Loading records', 'upcoming']]);
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe('Checking access');
  });

  it('announces what it is doing in a status message', async () => {
    await act(async () => root.render(<PrintStudioLoading kind="enrollment" step="access" />));
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Checking your access…');
    expect(container.querySelector('.print-studio-loading')?.getAttribute('aria-busy')).toBe('true');
  });

  it('applies the saved theme while loading', async () => {
    await act(async () => root.render(<PrintStudioLoading kind="student-card" step="opening" />));
    await vi.waitFor(() => expect(shell.applySavedTheme).toHaveBeenCalledOnce());
  });

  it('shows every step as done except the last while records load', async () => {
    await act(async () => root.render(<PrintStudioSteps step="records" />));
    expect(stepStates().map(([, state]) => state)).toEqual(['done', 'done', 'current']);
  });
});
