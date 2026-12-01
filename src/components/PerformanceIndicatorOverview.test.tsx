import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPerformanceConfig, performanceYear, type PerformanceConfig } from '../lib/performance-indicators';
const mocks = vi.hoisted(() => ({ subscribe: vi.fn(), unsubscribe: vi.fn(), config: { schoolType: 'ES' } }));
vi.mock('../lib/app-config', () => ({ APP_CONFIG: mocks.config }));
vi.mock('../lib/performance-indicators-api', () => ({ subscribePerformanceConfig: mocks.subscribe }));
import PerformanceIndicatorOverview from './PerformanceIndicatorOverview';
import DashboardModes from './DashboardModes';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

describe('Performance Indicators dashboard', () => {
  let root: Root, host: HTMLDivElement, config: PerformanceConfig;
  beforeEach(() => {
    mocks.config.schoolType = 'ES';
    vi.clearAllMocks(); config = emptyPerformanceConfig();
    for (let start = 2019; start <= 2025; start++) config.configurations[performanceYear(start)] = { indicators: {
      graduation: { numerator: 40 + start - 2019, denominator: 50 }, dropout: { numerator: 0, denominator: 50 },
    } };
    mocks.subscribe.mockImplementation(onValue => { onValue(config); return mocks.unsubscribe; });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; });
  it('renders all twelve charts, with real zero rates and missing values distinguished', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    expect(host.querySelectorAll('.pi-chart-card')).toHaveLength(12);
    expect(host.querySelector('.pi-chart-metric strong')?.textContent).toBe('92.00%');
    expect(host.querySelectorAll('.pi-chart-metric strong')[6].textContent).toBe('0.00%');
    expect(host.querySelectorAll('.pi-chart-metric strong')[1].textContent).toBe('No data');
    expect(host.querySelectorAll('.pi-chart-card')[0].querySelectorAll('.pi-chart-bar-group')).toHaveLength(5);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });
  it('omits Kinder intake from secondary charts and counts without changing historical records', async () => {
    mocks.config.schoolType = 'JHS_SHS';
    config.configurations['2025-2026'].indicators.kinderIntake = { numerator: 10, denominator: 12 };
    config.configurations['2025-2026'].indicators.graduation!.numeratorLabel = 'Historical graduation source';
    const original = JSON.stringify(config);
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    expect(host.querySelectorAll('.pi-chart-card')).toHaveLength(11);
    expect(host.textContent).not.toContain('Kinder Intake Rate');
    expect(host.textContent).not.toContain('Kindergarten');
    expect(host.textContent).toContain('2 of 11 indicators available');
    expect(host.textContent).toContain('specify entry grade and school year');
    expect(host.textContent).toContain('Historical graduation source');
    expect(host.querySelector('.pi-chart-metric strong')?.textContent).toBe('92.00%');
    expect(JSON.stringify(config)).toBe(original);
  });
  it('moves all charts together between earlier and later windows', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    const earlier = host.querySelector<HTMLButtonElement>('[aria-label="View earlier school years"]')!;
    await act(async () => earlier.click());
    expect(host.querySelector('.pi-timeline-heading strong')?.textContent).toContain('2020-2021');
    expect(host.querySelector('.pi-chart-metric strong')?.textContent).toBe('90.00%');
    await act(async () => earlier.click());
    expect(earlier.disabled).toBe(true);
    expect(host.querySelector('.pi-timeline-heading strong')?.textContent).toContain('2019-2020');
    expect(host.querySelectorAll('.pi-chart-card')[0].querySelectorAll('.pi-bar-year')[0].textContent).toBe('2019–20');
  });
  it('subscribes for public viewers and cleans up the listener on unmount', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview />));
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<div />));
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('shows a helpful empty state without inventing values', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={emptyPerformanceConfig()} />));
    expect(host.textContent).toContain('Your performance history starts here');
    expect(host.querySelector('.pi-chart-card')).toBeNull();
  });
  it('clears cached charts if the server denies the visitor read, and recovers after retry', async () => {
    let rejectRead: (error: Error) => void;
    mocks.subscribe.mockImplementation((onValue, onError) => {
      onValue(config);
      rejectRead = onError;
      return mocks.unsubscribe;
    });
    await act(async () => root.render(<PerformanceIndicatorOverview />));
    expect(host.querySelectorAll('.pi-chart-card')).toHaveLength(12);
    await act(async () => rejectRead(new Error('Missing or insufficient permissions.')));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Missing or insufficient permissions.');
    expect(host.querySelector('.pi-chart-card')).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelectorAll('.pi-chart-card')).toHaveLength(12);
  });
  it('is titled Performance Indicators in the overview and the dashboard tab', async () => {
    document.body.insertAdjacentHTML('beforeend', '<section id="learnerOverviewPanel"></section><section id="performanceIndicatorPanel" hidden></section>');
    await act(async () => root.render(<><PerformanceIndicatorOverview config={config} /><DashboardModes /></>));
    expect(host.querySelector('.pi-overview-heading h2')?.textContent).toBe('Performance Indicators');
    expect(host.querySelector('[data-mode="performance"]')?.textContent).toBe('Performance Indicators');
  });
  it('summarizes how many indicators improved, declined, or held steady in the latest year', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    const summary = host.querySelector('[aria-label="Latest school year summary"]')!;
    expect(summary.querySelector('[data-summary="improved"] strong')?.textContent).toBe('1');
    expect(summary.querySelector('[data-summary="declined"] strong')?.textContent).toBe('0');
    expect(summary.querySelector('[data-summary="steady"] strong')?.textContent).toBe('1');
    expect(summary.querySelector('[data-summary="missing"] strong')?.textContent).toBe('10');
  });
  it('zooms a chart from the side button into a full-screen dialog and restores focus on Escape', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    const zoom = host.querySelector<HTMLButtonElement>('[aria-label="Zoom Graduation Rate chart"]')!;
    expect(zoom).not.toBeNull();
    expect(zoom.closest('.pi-chart-heading')).not.toBeNull();
    await act(async () => zoom.click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Graduation Rate, zoomed');
    expect(dialog.querySelector('h3')?.textContent).toBe('Graduation Rate');
    expect(dialog.querySelectorAll('.pi-chart-bar-group')).toHaveLength(5);
    expect(dialog.querySelector('[aria-label^="Zoom"]')).toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(dialog.querySelector('.graph-fullscreen-close'));
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(zoom);
  });
  it('zooms when the chart itself is clicked and closes from the backdrop', async () => {
    await act(async () => root.render(<PerformanceIndicatorOverview config={config} />));
    await act(async () => host.querySelectorAll<SVGElement>('.pi-bar-chart')[6].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('h3')?.textContent).toBe('Drop Out Rate');
    await act(async () => dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it('keeps a zoomed chart open and current when live data moves the year window', async () => {
    let push: (value: PerformanceConfig) => void;
    mocks.subscribe.mockImplementation(onValue => { push = onValue; onValue(config); return mocks.unsubscribe; });
    await act(async () => root.render(<PerformanceIndicatorOverview />));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Zoom Graduation Rate chart"]')!.click());
    const next: PerformanceConfig = { ...config, configurations: { ...config.configurations, '2026-2027': { indicators: { graduation: { numerator: 49, denominator: 50 } } } } };
    await act(async () => push(next));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector('.pi-chart-metric strong')?.textContent).toBe('98.00%');
    expect(host.querySelectorAll('.pi-chart-card')).toHaveLength(12);
    await act(async () => dialog.querySelector<HTMLButtonElement>('.graph-fullscreen-close')!.click());
    expect(document.activeElement).toBe(host.querySelector('[aria-label="Zoom Graduation Rate chart"]'));
  });
  it('starts in Learner Overview and supports keyboard switching for every viewer', async () => {
    document.body.insertAdjacentHTML('beforeend', '<section id="learnerOverviewPanel">Existing learners</section><section id="performanceIndicatorPanel" hidden></section>');
    await act(async () => root.render(<DashboardModes />));
    expect(document.getElementById('learnerOverviewPanel')?.hidden).toBe(false);
    expect(mocks.subscribe).not.toHaveBeenCalled();
    const learners = host.querySelector<HTMLButtonElement>('[data-mode="learners"]')!;
    await act(async () => learners.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(document.getElementById('learnerOverviewPanel')?.hidden).toBe(true);
    expect(document.getElementById('performanceIndicatorPanel')?.hidden).toBe(false);
    expect(document.activeElement).toBe(host.querySelector('[data-mode="performance"]'));
    await act(async () => (host.querySelector('[data-mode="performance"]') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
    expect(document.getElementById('learnerOverviewPanel')?.hidden).toBe(false);
    expect(mocks.unsubscribe).toHaveBeenCalled();
  });
});
