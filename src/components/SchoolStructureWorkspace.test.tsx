import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSchoolStructureConfig } from '../lib/school-structure-config';

const mocks = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), years: vi.fn(), learners: vi.fn(), sections: vi.fn(), preview: vi.fn(), queue: vi.fn(), subscribe: vi.fn(), retry: vi.fn(), results: vi.fn(), quality: vi.fn(), report: vi.fn() }));
vi.mock('../lib/school-structure-store', () => ({ getSchoolStructureConfig: mocks.get, saveSchoolStructureConfig: mocks.save }));
vi.mock('../lib/firestore-api', () => ({ fsGetSchoolYears: mocks.years, fsGetLearners: mocks.learners, fsGetSections: mocks.sections }));
vi.mock('../lib/school-operations', () => ({ analyzeDataQuality: mocks.quality, buildLearnerReport: mocks.report, getSchoolJobRows: mocks.results, previewRollover: mocks.preview, runSchoolRollover: mocks.queue, reportCsv: () => 'csv', retrySchoolJob: mocks.retry, subscribeSchoolJobs: mocks.subscribe }));
import SchoolStructureWorkspace from './SchoolStructureWorkspace';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let root: Root;
let container: HTMLDivElement;
let academic: HTMLDivElement;
function button(label: string) { return [...container.querySelectorAll<HTMLButtonElement>('button')].find(element => element.textContent?.trim() === label)!; }
async function click(label: string) { await act(async () => button(label).click()); }
function input(label: string) { return [...container.querySelectorAll('label')].find(element => element.textContent?.startsWith(label))!.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!; }
async function set(label: string, value: string) {
  await act(async () => {
    const control = input(label);
    const setter = Object.getOwnPropertyDescriptor(control instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(control, value); control.dispatchEvent(new Event(control instanceof HTMLInputElement ? 'input' : 'change', { bubbles: true }));
  });
}
async function submit() { await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue(defaultSchoolStructureConfig());
  mocks.save.mockImplementation(async value => ({ ...value, revision: value.revision + 1 }));
  mocks.years.mockResolvedValue([{ schoolYear: '2026-2027', isCurrent: true }, { schoolYear: '2025-2026' }]);
  mocks.learners.mockResolvedValue([{ learnerId: '123456789012', firstName: 'Juan' }]);
  mocks.sections.mockResolvedValue([{ gradeLevel: 'Grade 6', section: 'Mango' }]);
  mocks.subscribe.mockImplementation(onChange => { onChange([]); return vi.fn(); });
  mocks.preview.mockResolvedValue({ sections: 4, learners: 15, conflicts: [] });
  mocks.queue.mockResolvedValue('job-1');
  mocks.quality.mockReturnValue([{ learnerId: '123456789012', name: 'Juan Cruz', code: 'MISSING_GUARDIAN', message: 'Missing guardian name' }]);
  mocks.report.mockReturnValue({ headers: ['LRN'], rows: [['123456789012']] });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  container = document.createElement('div'); document.body.append(container);
  academic = document.createElement('div'); academic.id = 'adminAcademicConfiguration'; document.body.append(academic);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); academic.remove(); vi.restoreAllMocks(); });
async function render() { await act(async () => root.render(<SchoolStructureWorkspace />)); }

describe('School Structure workspace', () => {
  it('organizes categories while retaining the original academic controls', async () => {
    await render();
    expect(academic.hidden).toBe(false);
    await click('Learner fieldsAdditional information collected by your school');
    expect(academic.hidden).toBe(true);
    await click('Academic setupYears, sections, grading and curriculum');
    expect(academic.hidden).toBe(false);
  });

  it('saves typed custom fields explicitly and preserves drafts after a failed save', async () => {
    await render(); await click('Learner fieldsAdditional information collected by your school');
    await set('Field label', 'Transportation mode'); await set('Field type', 'select'); await set('Choices, separated by commas', 'Walk, Bus');
    await submit();
    expect(mocks.save).not.toHaveBeenCalled();
    mocks.save.mockRejectedValueOnce(new Error('Another administrator saved changes. Reload configuration.'));
    await click('Save school configuration');
    expect(container.textContent).toContain('Another administrator saved changes');
    expect(container.textContent).toContain('Walk, Bus');
    await click('Save school configuration');
    expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({ learnerFields: [expect.objectContaining({ label: 'Transportation mode', type: 'select', options: ['Walk', 'Bus'], active: true })] }));
    expect(button('Save school configuration').disabled).toBe(true);
  });

  it('does not expose save actions after configuration fails to load', async () => {
    mocks.get.mockRejectedValueOnce(new Error('Permission denied'));
    await render(); await click('Program taggingBuilt-in and school-defined programs');
    expect(container.textContent).toContain('Permission denied');
    expect(button('Save school configuration')).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled();
    await click('Retry configuration');
    expect(container.textContent).toContain('Add program');
  });

  it('invalidates the rollover preview after placement options change and blocks conflicts', async () => {
    await render(); await click('Year rolloverReview and carry records into a new year');
    await click('Preview rollover');
    expect(container.textContent).toContain('4 sections');
    await set('Destination school year', '2028-2029');
    expect(button('Confirm rollover')).toBeUndefined();
    mocks.preview.mockResolvedValueOnce({ sections: 4, learners: 15, conflicts: ['Grade 2 requires a destination section'] });
    await click('Preview rollover');
    expect(button('Confirm rollover').disabled).toBe(true);
    expect(mocks.queue).not.toHaveBeenCalled();
    await click('Preview rollover'); await click('Confirm rollover');
    expect(mocks.queue).toHaveBeenCalledWith({ sourceYear: '2026-2027', targetYear: '2028-2029', includeLearners: false });
  });

  it('scans selected-year data and displays review issues without modifying learners', async () => {
    await render(); await click('Data qualityFind incomplete or inconsistent records');
    await set('School year', '2025-2026'); await click('Scan learner records');
    expect(mocks.learners).toHaveBeenCalledWith('2025-2026');
    expect(mocks.sections).toHaveBeenCalledWith('2025-2026');
    expect(container.textContent).toContain('Missing guardian name');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('previews and queues explicit promoted destination sections when the next grade has multiple classes', async () => {
    mocks.sections.mockResolvedValue([
      { gradeLevel: 'Grade 1', section: 'Acacia' },
      { gradeLevel: 'Grade 2', section: 'Mango' },
      { gradeLevel: 'Grade 2', section: 'Narra' },
    ]);
    await render(); await click('Year rolloverReview and carry records into a new year');
    await act(async () => (input('Include eligible learner records') as HTMLInputElement).click());
    await set('Promoted from Grade 1 / Acacia', 'Narra'); await click('Preview rollover');
    expect(mocks.preview).toHaveBeenCalledWith('2026-2027', '2027-2028', true, expect.objectContaining({ 'Grade 1::Acacia': 'Narra' }));
    await set('Promoted from Grade 1 / Acacia', 'Mango');
    expect(button('Confirm rollover')).toBeUndefined();
    await click('Preview rollover'); await click('Confirm rollover');
    expect(mocks.queue).toHaveBeenCalledWith(expect.objectContaining({ includeLearners: true, placements: expect.objectContaining({ 'Grade 1::Acacia': 'Mango' }) }));
  });







  it('requires saved configuration before running operations with new definitions', async () => {
    await render(); await click('Program taggingBuilt-in and school-defined programs');
    await set('Program name', 'School feeding'); await submit();
    await click('Data qualityFind incomplete or inconsistent records');
    expect(button('Scan learner records').disabled).toBe(true);
    await click('Save school configuration');
    expect(button('Scan learner records').disabled).toBe(false);
  });
});
