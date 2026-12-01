import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./app-config', () => ({
  canManageLearners: () => true, isTeacher: () => true, paginationPageNumbers: () => [1],
}));
vi.mock('./learner-list', () => ({ debounce: (callback: () => void) => callback }));
vi.mock('./school-year', () => ({ getSelectedSchoolYear: () => '2026-2027', initYearSwitcher: vi.fn() }));
vi.mock('./shell', () => ({
  appDateInputValue: (value: unknown) => String(value || ''), renderShell: vi.fn(), showToast: vi.fn(),
  escapeHtml: (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
}));
vi.mock('./firestore-api', () => ({ fsGetPromotionConfiguration: vi.fn(), fsGetSections: vi.fn() }));
vi.mock('./school-structure-store', () => ({ getSchoolStructureConfig: vi.fn() }));
vi.mock('./sheets-api', () => ({ LPSApi: {
  getSchoolYears: vi.fn(), getPromotionCandidates: vi.fn(), promoteLearner: vi.fn(),
} }));

import { initPromotion, initRetention, loadPromotion, openPromotionForm } from './promotion';
import { fsGetPromotionConfiguration, fsGetSections } from './firestore-api';
import { getSchoolStructureConfig } from './school-structure-store';
import { LPSApi } from './sheets-api';

const learner = () => ({
  learnerId: '123456789012', firstName: 'Alex', lastName: 'Reyes', gradeLevel: 'Grade 1', section: 'A', age: 7,
  eosyStatus: 'Promoted', guardian: 'Original guardian', gender: 'Male',
  is4Ps: true, isIP: false, programTags: ['program_bus', 'program_retired'],
  extra: { busRoute: 'North', legacyNote: 'kept' },
  teacherComments: ['Source comment', '', ''], attendance: { daysPresent: { Aug: '20' } },
  bosyNutritionalStatus: 'Normal', english: '90',
  __studentImportId: 'source-enrollment-import',
});
const form = () => document.querySelector<HTMLFormElement>('#promotionForm')!;
const submit = () => form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '<div id="promotionAccessNotice"></div>';
  vi.mocked(LPSApi.getSchoolYears).mockResolvedValue([{ schoolYear: '2026-2027' }, { schoolYear: '2027-2028' }]);
  vi.mocked(LPSApi.getPromotionCandidates).mockResolvedValue([]);
  vi.mocked(LPSApi.promoteLearner).mockResolvedValue({});
  vi.mocked(fsGetPromotionConfiguration).mockResolvedValue({ canPromoteStudents: true });
  vi.mocked(fsGetSections).mockResolvedValue([
    { gradeLevel: 'Grade 1', section: 'A' }, { gradeLevel: 'Grade 2', section: 'B' },
  ]);
  vi.mocked(getSchoolStructureConfig).mockResolvedValue({
    version: 1, revision: 1, importTemplates: [], reportTemplates: [],
    programs: [
      { id: '4ps', label: '4Ps', legacyField: 'is4Ps', active: true, builtin: true },
      { id: 'ip', label: 'IP', legacyField: 'isIP', active: true, builtin: true },
      { id: 'program_bus', label: 'Bus riders', active: true },
      { id: 'program_retired', label: 'Retired', active: false },
    ],
    learnerFields: [{ id: 'busRoute', label: 'Bus route', type: 'text', required: false, active: true, options: [] }],
  });
});

describe('migrating a learner to the succeeding school year', () => {
  it.each(['promotion', 'retention'] as const)('saves %s edits to details, programs and additional fields', async (mode) => {
    await (mode === 'promotion' ? initPromotion() : initRetention());
    const source = { ...learner(), eosyStatus: mode === 'promotion' ? 'Promoted' : 'Retained' };
    const before = JSON.stringify(source);
    await openPromotionForm(source);
    form().querySelector<HTMLInputElement>('[data-promotion-field="guardian"]')!.value = 'Updated guardian';
    form().querySelector<HTMLInputElement>('#promotionAge')!.value = '8';
    form().querySelector<HTMLInputElement>('[data-promotion-legacy-program="is4Ps"]')!.checked = false;
    form().querySelector<HTMLInputElement>('[data-promotion-legacy-program="isIP"]')!.checked = true;
    form().querySelector<HTMLInputElement>('[data-promotion-program-id="program_bus"]')!.checked = false;
    form().querySelector<HTMLInputElement>('[data-promotion-extra="busRoute"]')!.value = 'South';
    const grade = form().querySelector<HTMLSelectElement>('#promotionGradeLevel')!;
    if (mode === 'promotion') {
      grade.value = 'Grade 2';
      grade.dispatchEvent(new Event('change', { bubbles: true }));
    } else expect(grade.disabled).toBe(true);
    submit();
    await vi.waitFor(() => expect(LPSApi.promoteLearner).toHaveBeenCalledWith('2026-2027', '2027-2028', source.learnerId,
      expect.objectContaining({
        gradeLevel: mode === 'promotion' ? 'Grade 2' : 'Grade 1', age: 8, guardian: 'Updated guardian',
        is4Ps: false, isIP: true,
        // The inactive program is not shown, so its saved tag is kept.
        programTags: ['program_retired'],
        extra: { busRoute: 'South', legacyNote: 'kept' },
      }), mode));
    expect(JSON.stringify(source)).toBe(before);
  });

  it('shows no JSON editors, attendance or comment fields, or fields that start fresh', async () => {
    await initPromotion();
    await openPromotionForm(learner());
    expect(form().querySelector('textarea')).toBeNull();
    expect(form().textContent).not.toContain('JSON');
    for (const field of ['extra', 'programTags', 'attendance', 'teacherComments', 'bosyNutritionalStatus', 'english', '__studentImportId']) {
      expect(form().querySelector(`[data-promotion-field="${field}"]`)).toBeNull();
    }
    expect(form().querySelector('[data-teacher-comment]')).toBeNull();
  });

  it('tells staff what carries over and what starts fresh', async () => {
    await initPromotion();
    await openPromotionForm(learner());
    const summary = document.querySelector('.promotion-carryover')!.textContent;
    expect(summary).toContain('Program tagging');
    expect(summary).toContain('Nutritional status');
    expect(summary).toContain('Reading profile');
    expect(summary).toContain('Attendance and teacher comments');
  });

  it('shows the move from the current placement to the chosen placement', async () => {
    await initPromotion();
    await openPromotionForm(learner());
    expect(document.getElementById('promotionRouteFromYear')!.textContent).toBe('2026-2027');
    expect(document.getElementById('promotionRouteFromPlacement')!.textContent).toBe('Grade 1 · A');
    const grade = form().querySelector<HTMLSelectElement>('#promotionGradeLevel')!;
    grade.value = 'Grade 2';
    grade.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.getElementById('promotionRouteToYear')!.textContent).toBe('2027-2028');
    expect(document.getElementById('promotionRouteToPlacement')!.textContent).toBe('Grade 2 · B');
  });

  it('keeps program tags unchanged when program settings cannot be loaded', async () => {
    vi.mocked(getSchoolStructureConfig).mockRejectedValueOnce(new Error('Offline'));
    await initPromotion();
    await openPromotionForm(learner());
    expect(document.getElementById('promotionPrograms')!.textContent).toContain('could not be loaded');
    submit();
    await vi.waitFor(() => expect(LPSApi.promoteLearner).toHaveBeenCalledWith('2026-2027', '2027-2028', '123456789012',
      expect.objectContaining({ is4Ps: true, programTags: ['program_bus', 'program_retired'] }), 'promotion'));
  });
});

describe('promotion table', () => {
  it('labels each row action with the action and the learner', async () => {
    document.body.innerHTML = '<div id="promotionSummary"></div><span id="promotionResultCount"></span><table><tbody id="promotionTableBody"></tbody></table><span id="promotionPageInfo"></span><div id="promotionPagerBtns"></div>';
    vi.mocked(LPSApi.getPromotionCandidates).mockResolvedValue([learner()]);
    await initRetention().catch(() => undefined);
    await loadPromotion('2026-2027');
    const button = document.querySelector<HTMLButtonElement>('[data-promotion-select]')!;
    expect(button.textContent).toContain('Retain');
    expect(button.getAttribute('aria-label')).toBe('Retain Alex Reyes in the succeeding school year');
  });
});
