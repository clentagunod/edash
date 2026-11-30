import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/auth', () => ({ loginPageUrl: vi.fn(), requireAuth: vi.fn() }));
vi.mock('../lib/firebase', () => ({ auth: { onAuthStateChanged: vi.fn() } }));
vi.mock('../lib/shell', () => ({ applySavedTheme: vi.fn() }));
vi.mock('../lib/school-registry', () => ({ getStoredSchool: () => null, getRegisteredSchools: vi.fn().mockResolvedValue([]) }));
vi.mock('../lib/firestore-api', () => ({
  fsGetGradeLevelGradingConfigurations: vi.fn(),
  fsGetCardPrintingPreferences: vi.fn(),
  fsGetGradeTermCount: vi.fn(),
  fsGetGradeSubjectAssignments: vi.fn(),
  fsGetLearners: vi.fn(), 
  fsGetPassingThreshold: vi.fn(),
  fsGetRoundType: vi.fn(),
  fsGetSchoolYears: vi.fn(),
  fsGetSections: vi.fn(),
}));
vi.mock('../lib/app-config', () => ({
  APP_CONFIG: { schoolType: 'ES', gradeLevels: ['Kinder', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6'], branding: { schoolName: 'Sample School', schoolLogoUrl: '/sample-logo.png' } },
  appBrandAssetUrl: (url: string) => url,
}));

import PrintCardPage, { AdminCardTemplateChooser } from './PrintCardPage';
import * as firestore from '../lib/firestore-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(globalThis, {
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
});

const mountedRoots: Root[] = [];

afterEach(() => {
  act(() => mountedRoots.splice(0).forEach((root) => root.unmount()));
  document.body.innerHTML = '';
});

describe('Admin Card Preferences template preview', () => {
  it('uses the Card Print template for the preview and opens its full-screen inspector', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: showModal });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) { this.removeAttribute('open'); },
    });

    act(() => root.render(<AdminCardTemplateChooser />));

    expect(container.querySelector('#adminCardTemplate')).toHaveProperty('value', 'sf9');
    expect(container.querySelectorAll('.sf9-report-card')).toHaveLength(2);
    expect(container.querySelectorAll('.sf9-card-front')).toHaveLength(2);
    expect(container.querySelectorAll('.sf9-card-back')).toHaveLength(2);
    expect(container.textContent).toContain('LEARNER’S PERFORMANCE REPORT');
    expect(container.textContent).toContain('ATTENDANCE RECORD');
    expect(container.textContent).toContain('Original numerical template (SF9)');

    act(() => (container.querySelector('.admin-card-inspect-button') as HTMLButtonElement).click());
    expect(showModal).toHaveBeenCalledOnce();

    act(() => (container.querySelector('.admin-card-inspector-actions button') as HTMLButtonElement).click());
    expect(container.querySelector('.admin-card-inspector')?.classList.contains('admin-card-inspector--fullscreen')).toBe(true);
  });
});

describe('Card print studio', () => {
  it.each([
    { grade: 'Grade 4', roundType: 'nearest_integer', incomplete: false, terms: ['91', '90', '91'], final: '91', average: '91' },
    { grade: 'Grade 4', roundType: 'none', incomplete: false, terms: ['90.5', '90', '90.5'], final: '90.33', average: '90.17' },
    { grade: 'Grade 4', roundType: 'nearest_integer', incomplete: true, terms: ['91', '90', ''], final: '', average: '' },
    { grade: 'Grade 7', roundType: 'nearest_integer', incomplete: false, terms: ['91', '90', '91'], final: '91', average: '91' },
    { grade: 'Grade 7', roundType: 'none', incomplete: false, terms: ['90.5', '90', '90.5'], final: '90.33', average: '90.17' },
    { grade: 'Grade 7', roundType: 'nearest_integer', incomplete: true, terms: ['91', '90', ''], final: '', average: '' },
  ])('applies $roundType to $grade MAPEH averages across preview, export and print (incomplete: $incomplete)', async ({ grade, roundType, incomplete, terms, final, average }) => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    vi.mocked(firestore.fsGetSchoolYears).mockResolvedValue([{ schoolYear: '2026-2027', isCurrent: true }] as never);
    vi.mocked(firestore.fsGetLearners).mockResolvedValue([{
      learnerId: '123', firstName: 'Alex', lastName: 'Reyes', gradeLevel: grade,
      gradesByTerm: {
        quarter1: { math: '90', musicAndArts: '90', physicalEducationAndHealth: '91' },
        quarter2: { math: '90', musicAndArts: '90', physicalEducationAndHealth: '90' },
        quarter3: { math: '90', musicAndArts: '90', physicalEducationAndHealth: incomplete ? '' : '91' },
      },
    }] as never);
    vi.mocked(firestore.fsGetSections).mockResolvedValue([]);
    vi.mocked(firestore.fsGetGradeSubjectAssignments).mockResolvedValue({
      grades: { [grade]: { configured: true, subjectIds: ['math', 'musicAndArts', 'physicalEducationAndHealth'] } },
      subjects: [],
    } as never);
    vi.mocked(firestore.fsGetGradeLevelGradingConfigurations).mockResolvedValue({ gradeLevels: {} } as never);
    vi.mocked(firestore.fsGetGradeTermCount).mockResolvedValue(3);
    vi.mocked(firestore.fsGetPassingThreshold).mockResolvedValue(75);
    vi.mocked(firestore.fsGetRoundType).mockResolvedValue(roundType as never);
    vi.mocked(firestore.fsGetCardPrintingPreferences).mockResolvedValue({ activeTemplate: 'sf9', gradeTemplates: {}, attendanceMonths: ['Jun'], attendanceRows: [] } as never);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => root.render(<PrintCardPage />));
    act(() => container.querySelector<HTMLInputElement>('.student-card-learner-check input')!.click());
    act(() => container.querySelector<HTMLButtonElement>('.student-card-learner-select')!.click());

    expect(firestore.fsGetRoundType).toHaveBeenCalled();
    for (const selector of ['.student-card-canvas-stage', '.student-card-export-source', '.student-card-print-only']) {
      const table = container.querySelector(`${selector} .sf9-grade-table`)!;
      expect(table).not.toBeNull();
      const cells = (rowSelector: string) => [...table.querySelectorAll(`${rowSelector} td`)].map((cell) => cell.textContent);
      expect(cells('.sf9-grade-row--mapeh')).toEqual([...terms, final, incomplete ? '' : 'Passed']);
      expect(cells('.sf9-general-average')).toEqual([average, incomplete ? '' : 'Promoted']);
      const components = table.querySelectorAll('.sf9-grade-row--mapeh-component');
      expect([...components[0].querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['90', '90', '90', '', '']);
      expect([...components[1].querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['91', '90', incomplete ? '' : '91', '', '']);
    }
  });

  it('supports precision layout editing, undo/redo, preview mode and panel switching', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    vi.mocked(firestore.fsGetSchoolYears).mockResolvedValue([{ schoolYear: '2026-2027', isCurrent: true }] as never);
    const learner = { learnerId: '123', firstName: 'Alex', lastName: 'Reyes', gradeLevel: 'Grade 4', teacherComments: ['Steady progress', 'Reads confidently', 'Ready for next year'], attendance: { classDays: { Jun: '21' }, daysPresent: { Jun: '20' }, daysAbsent: { Jun: '1' } } };
    vi.mocked(firestore.fsGetLearners).mockResolvedValue([learner] as never);
    vi.mocked(firestore.fsGetSections).mockResolvedValue([]);
    vi.mocked(firestore.fsGetGradeSubjectAssignments).mockResolvedValue({ grades: {}, subjects: [] } as never);
    vi.mocked(firestore.fsGetGradeLevelGradingConfigurations).mockResolvedValue({ gradeLevels: {} } as never);
    vi.mocked(firestore.fsGetGradeTermCount).mockResolvedValue(4);
    vi.mocked(firestore.fsGetPassingThreshold).mockResolvedValue(75);
    vi.mocked(firestore.fsGetRoundType).mockResolvedValue('whole' as never);
    vi.mocked(firestore.fsGetCardPrintingPreferences).mockResolvedValue({ activeTemplate: 'sf9', gradeTemplates: {}, attendanceMonths: ['Jun'], attendanceRows: [{ id: 'classDays', label: 'Class days' }, { id: 'daysPresent', label: 'Present' }, { id: 'daysAbsent', label: 'Absent' }] } as never);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => root.render(<PrintCardPage />));
    const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent === text)!;
    const checkbox = container.querySelector<HTMLInputElement>('.student-card-learner-check input')!;
    act(() => checkbox.click());
    const geometry = () => container.querySelector<HTMLInputElement>('.student-card-layout-inspector input[type="number"]')!;
    expect(geometry().value).toBe('4');
    act(() => button('Center horizontally').click());
    expect(Number(geometry().value)).toBeGreaterThan(4);
    act(() => button('↶ Undo').click());
    expect(geometry().value).toBe('4');
    act(() => button('↷ Redo').click());
    expect(Number(geometry().value)).toBeGreaterThan(4);
    act(() => button('View only').click());
    expect(container.querySelector('fieldset.student-card-layout-inspector')).toHaveProperty('disabled', true);
    expect(button('Reset layout').disabled).toBe(true);
    act(() => button('Edit layout').click());
    act(() => button('Reset layout').click());
    expect(geometry().value).toBe('4');
    act(() => geometry().focus());
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(geometry(), '25.5');
      geometry().dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => geometry().blur());
    expect(geometry().value).toBe('25.5');
    act(() => button('↶ Undo').click());
    expect(geometry().value).toBe('4');
    const widthInput = () => container.querySelectorAll<HTMLInputElement>('.student-card-layout-inspector input[type="number"]')[2];
    const originalWidth = widthInput().value;
    act(() => container.querySelector('.student-card-canvas-resize')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
    expect(Number(widthInput().value)).toBeLessThan(Number(originalWidth));
    expect(geometry().value).toBe('4');
    act(() => container.querySelector('main')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })));
    expect(widthInput().value).toBe(originalWidth);
    act(() => (container.querySelector('.student-card-learner-select') as HTMLButtonElement).click());
    act(() => button('02 / Information').click());
    const panels = container.querySelectorAll<HTMLElement>('.student-card-editor-section');
    expect(panels[0].hidden).toBe(true);
    expect(panels[1].hidden).toBe(false);
    const comments = container.querySelector<HTMLTextAreaElement>('.student-card-attendance-fields textarea')!;
    expect(comments.value).toBe('Steady progress');
    expect(container.querySelector<HTMLInputElement>('[aria-label="Class days Jun"]')!.value).toBe('21');
    expect(container.querySelector<HTMLInputElement>('[aria-label="Class days Jun"]')!.readOnly).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Present Jun"]')!.value).toBe('20');
    expect(container.querySelector<HTMLInputElement>('[aria-label="Absent Jun"]')!.value).toBe('1');
    expect([...container.querySelectorAll('.sf9-comment-box p')].some((element) => element.textContent === 'Ready for next year')).toBe(true);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(comments, 'Printing correction');
      comments.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([...container.querySelectorAll('.sf9-comment-box p')].some((element) => element.textContent === 'Printing correction')).toBe(true);
    const present = container.querySelector<HTMLInputElement>('[aria-label="Present Jun"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(present, '19');
      present.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([...container.querySelectorAll('.sf9-attendance-table tr')].some((row) => row.textContent === 'Present1919')).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Class days Jun"]')!.value).toBe('20');
    const absent = container.querySelector<HTMLInputElement>('[aria-label="Absent Jun"]')!;
    expect(absent.readOnly).toBe(false);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(present, '0.1');
      present.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(absent, '0.2');
      absent.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector<HTMLInputElement>('[aria-label="Class days Jun"]')!.value).toBe('0.3');
    expect([...container.querySelectorAll('.sf9-attendance-table tr')].some((row) => row.textContent === 'Class days0.30.3')).toBe(true);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(absent, '');
      absent.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector<HTMLInputElement>('[aria-label="Class days Jun"]')!.value).toBe('');
    expect(learner.teacherComments[0]).toBe('Steady progress');
    expect(learner.attendance.daysPresent.Jun).toBe('20');
    // Switching paper sizes invalidates history from the previous paper geometry.
    const paperSelect = container.querySelector<HTMLSelectElement>('.student-card-paper-control select')!;
    act(() => { paperSelect.value = 'a5'; paperSelect.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(button('↶ Undo').disabled).toBe(true);
    expect(container.querySelector('.student-card-canvas-caption')?.textContent).toContain('portrait');
    act(() => checkbox.click());
    expect(container.querySelector('.student-card-layout-inspector')).toBeNull();
    expect(container.querySelector('.student-card-canvas-empty')?.textContent).toContain('Choose a learner');
  });
});

describe('Card print studio loading', () => {
  it('shows placeholder learners and a placeholder card while learner records load', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    vi.mocked(firestore.fsGetSchoolYears).mockResolvedValue([{ schoolYear: '2026-2027', isCurrent: true }] as never);
    let finishLearners!: (rows: never) => void;
    vi.mocked(firestore.fsGetLearners).mockImplementationOnce(() => new Promise((resolve) => { finishLearners = resolve as never; }) as never);
    vi.mocked(firestore.fsGetSections).mockResolvedValue([]);
    vi.mocked(firestore.fsGetGradeSubjectAssignments).mockResolvedValue({ grades: {}, subjects: [] } as never);
    vi.mocked(firestore.fsGetGradeLevelGradingConfigurations).mockResolvedValue({ gradeLevels: {} } as never);
    vi.mocked(firestore.fsGetGradeTermCount).mockResolvedValue(3);
    vi.mocked(firestore.fsGetPassingThreshold).mockResolvedValue(75);
    vi.mocked(firestore.fsGetRoundType).mockResolvedValue('none' as never);
    vi.mocked(firestore.fsGetCardPrintingPreferences).mockResolvedValue({ activeTemplate: 'sf9', gradeTemplates: {}, attendanceMonths: ['Jun'], attendanceRows: [] } as never);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => root.render(<PrintCardPage />));

    const list = container.querySelector('.student-card-learner-list')!;
    expect(list.querySelector('[role="status"]')?.textContent).toContain('Loading learners');
    expect(list.querySelectorAll('.print-skeleton-row')).toHaveLength(5);
    const preview = container.querySelector('.print-studio-preview-loading')!;
    expect(preview.querySelector('.print-skeleton-sheet.is-landscape')).not.toBeNull();
    expect(preview.querySelector('[aria-current="step"]')?.textContent).toBe('Loading records');

    await act(async () => finishLearners([] as never));
    expect(container.querySelector('.print-skeleton-row')).toBeNull();
    expect(container.querySelector('.print-studio-preview-loading')).toBeNull();
    expect(container.querySelector('.student-card-empty-preview')?.textContent).toContain('Choose a learner');
  });
});
