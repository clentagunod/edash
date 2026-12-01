import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sampleSchool from '../../school-registration.example.json';

vi.mock('../lib/auth', () => ({ requireAuth: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../lib/app-config', () => ({ isDeveloper: () => true, appDocumentTitle: (title: string) => title }));
vi.mock('../lib/firebase', () => ({ auth: { currentUser: { uid: 'self' }, app: { options: { projectId: 'sample-school' } } } }));
vi.mock('../lib/school-registry', () => ({ getStoredSchool: () => ({ id: 'sample-elementary' }) }));
vi.mock('../lib/shell', () => ({ appPageHref: (name: string) => `/pages/${name}`, renderShell: vi.fn() }));
vi.mock('../lib/developer-console-api', () => ({
  developerConsoleListSchools: vi.fn(), developerConsoleUpdateSchool: vi.fn(),
  developerConsoleListUsers: vi.fn(), developerConsoleSetDeveloperRole: vi.fn(),
}));

import { DeveloperConsoleWorkspace, DeveloperUserManagement } from './DeveloperConsolePage';
import {
  developerConsoleListSchools, developerConsoleUpdateSchool, developerConsoleListUsers,
  developerConsoleSetDeveloperRole, type DeveloperConsoleSchool,
} from '../lib/developer-console-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let container: HTMLDivElement;
const school: DeveloperConsoleSchool = { ...sampleSchool, revision: 'revision-1', schoolInfo: { ...sampleSchool.schoolInfo, motto: 'Keep this metadata' } };
const otherSchool: DeveloperConsoleSchool = { ...school, id: 'other-school', name: 'Other School', enabled: false };

beforeEach(() => {
  vi.mocked(developerConsoleListSchools).mockReset().mockResolvedValue([school, otherSchool]);
  vi.mocked(developerConsoleUpdateSchool).mockReset().mockImplementation(async value => ({ ...value, revision: 'revision-2' }));
  vi.mocked(developerConsoleListUsers).mockReset().mockResolvedValue([]);
  vi.mocked(developerConsoleSetDeveloperRole).mockReset();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); });

function button(text: string) { return [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text)!; }
function changeInput(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function changeSelect(input: HTMLSelectElement, value: string) { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }

describe('Developer Console school information', () => {
  it('saves the selected educational school type in the central registration', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    const schoolType = container.querySelector<HTMLSelectElement>('select[name="schoolType"]')!;
    expect(schoolType.value).toBe('ES');
    act(() => changeSelect(schoolType, 'JHS_SHS'));
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledWith(expect.objectContaining({ schoolType: 'JHS_SHS' }));
  });

  it('edits registration fields while preserving unexposed metadata and revision', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    expect(container.querySelectorAll('fieldset').length).toBe(8); // Includes the Badges section.
    expect((container.querySelector('input[name="schoolInfo.id"]') as HTMLInputElement).value).toBe('001234');
    expect(container.querySelector('#developerSchoolSelect')?.textContent).toContain('Other School (other-school) — Disabled');
    act(() => changeInput(container.querySelector('input[name="schoolInfo.district"]')!, 'New district'));
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledWith(expect.objectContaining({
      id: school.id, revision: 'revision-1', schoolInfo: expect.objectContaining({ district: 'New district', id: '001234', motto: 'Keep this metadata' }),
    }));
    expect(container.textContent).toContain('School information saved.');
    expect(button('Save school information').disabled).toBe(true);
  });

  it('adds and removes badges with a preview of each medal and saves them in catalog order', async () => {
    vi.mocked(developerConsoleListSchools).mockResolvedValue([{ ...school, badges: ['verified'] }, otherSchool]);
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    const badge = (id: string) => container.querySelector<HTMLInputElement>(`input[name="badges"][value="${id}"]`)!;
    expect(container.querySelectorAll('input[name="badges"]')).toHaveLength(15);
    expect(badge('verified').checked).toBe(true);
    expect(badge('top-performer').closest('label')?.querySelector('svg.school-badge-medal')).not.toBeNull();
    expect(badge('top-performer').closest('label')?.textContent).toContain('Completed learner data encoding quickly');
    act(() => badge('top-performer').click());
    act(() => badge('newcomer').click());
    act(() => badge('verified').click());
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledWith(expect.objectContaining({ badges: ['newcomer', 'top-performer'] }));
  });

  it('saves the registration date and workspace name meaning', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    const meaning = container.querySelector<HTMLInputElement>('input[name="projectNameMeaning"]')!;
    expect(meaning.maxLength).toBe(160);
    act(() => changeInput(meaning, 'Electronic Data and Analytics Dashboard'));
    act(() => changeInput(container.querySelector<HTMLInputElement>('input[name="registeredAt"]')!, '2024-06-03'));
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledWith(expect.objectContaining({
      projectNameMeaning: 'Electronic Data and Analytics Dashboard', registeredAt: '2024-06-03',
    }));
  });

  it('retains unsaved school changes when a school switch is declined', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    act(() => changeInput(container.querySelector('input[name="name"]')!, 'Edited school'));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    act(() => changeSelect(container.querySelector('#developerSchoolSelect')!, otherSchool.id));
    expect((container.querySelector('#developerSchoolSelect') as HTMLSelectElement).value).toBe(school.id);
    expect((container.querySelector('input[name="name"]') as HTMLInputElement).value).toBe('Edited school');
    expect(developerConsoleUpdateSchool).not.toHaveBeenCalled();
    act(() => changeSelect(container.querySelector('#developerSchoolSelect')!, otherSchool.id));
    expect((container.querySelector('input[name="name"]') as HTMLInputElement).value).toBe(otherSchool.name);
  });

  it('preserves the draft after a failed save and supports retry', async () => {
    vi.mocked(developerConsoleUpdateSchool).mockRejectedValueOnce(new Error('School changed elsewhere. Reload before saving.'));
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    act(() => changeInput(container.querySelector('input[name="name"]')!, 'Edited school'));
    await act(async () => button('Save school information').click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('School changed elsewhere');
    expect((container.querySelector('input[name="name"]') as HTMLInputElement).value).toBe('Edited school');
    expect(button('Save school information').disabled).toBe(false);
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledTimes(2);
    expect(button('Save school information').disabled).toBe(true);
  });

  it('reloads a fresh registration after confirming draft disposal and keeps the selected school', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    act(() => changeSelect(container.querySelector('#developerSchoolSelect')!, otherSchool.id));
    act(() => changeInput(container.querySelector('input[name="name"]')!, 'Unsaved name'));
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await act(async () => button('Reload schools').click());
    expect(developerConsoleListSchools).toHaveBeenCalledTimes(1);
    vi.mocked(developerConsoleListSchools).mockResolvedValueOnce([school, { ...otherSchool, name: 'Updated remotely', revision: 'fresh-revision' }]);
    await act(async () => button('Reload schools').click());
    expect((container.querySelector('#developerSchoolSelect') as HTMLSelectElement).value).toBe(otherSchool.id);
    expect((container.querySelector('input[name="name"]') as HTMLInputElement).value).toBe('Updated remotely');
    act(() => changeInput(container.querySelector('input[name="nickname"]')!, 'Updated short name'));
    await act(async () => button('Save school information').click());
    expect(developerConsoleUpdateSchool).toHaveBeenCalledWith(expect.objectContaining({ id: otherSchool.id, revision: 'fresh-revision' }));
  });

  it('uses keyboard navigation and retains the school draft across tabs', async () => {
    await act(async () => root.render(<DeveloperConsoleWorkspace />));
    act(() => changeInput(container.querySelector('input[name="name"]')!, 'Edited school'));
    act(() => container.querySelector('#developerSchoolTab')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(container.querySelector('#developerUsersTab')?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.id).toBe('developerUsersTab');
    await act(async () => container.querySelector<HTMLButtonElement>('#developerSchoolTab')!.click());
    expect((container.querySelector('input[name="name"]') as HTMLInputElement).value).toBe('Edited school');
  });
});

describe('Developer Console role assignment', () => {
  it('requires confirmation, protects the current account, and only elevates active staff', async () => {
    const teacher = { uid: 'teacher', name: 'Teacher One', email: 'teacher@test.edu', role: 'Teacher', status: 'Active', revision: 'user-1' };
    vi.mocked(developerConsoleListUsers).mockResolvedValue([
      { ...teacher, uid: 'self', name: 'Current Developer', role: 'Developer' },
      teacher, { ...teacher, uid: 'inactive', name: 'Inactive Teacher', status: 'Inactive' },
    ]);
    vi.mocked(developerConsoleSetDeveloperRole).mockResolvedValue({ ...teacher, role: 'Developer', previousRole: 'Teacher' });
    await act(async () => root.render(<DeveloperUserManagement school={school} onBusy={vi.fn()} />));
    expect(container.textContent).toContain('Your account');
    const actions = [...container.querySelectorAll<HTMLButtonElement>('button')].filter(button => button.textContent === 'Grant Developer access');
    expect(actions[1].disabled).toBe(true);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await act(async () => actions[0].click());
    expect(developerConsoleSetDeveloperRole).not.toHaveBeenCalled();
    await act(async () => actions[0].click());
    expect(developerConsoleSetDeveloperRole).toHaveBeenCalledWith({ schoolId: school.id, userId: teacher.uid, developer: true, expectedRole: 'Teacher', expectedSchoolRevision: school.revision, expectedUserRevision: 'user-1' });
    expect(container.textContent).toContain('Restores Teacher');
  });

  it('restores an explicitly chosen staff role for legacy Developer accounts', async () => {
    const user = { uid: 'legacy', name: 'Legacy Developer', role: 'Developer', status: 'Active', revision: 'user-2' };
    vi.mocked(developerConsoleListUsers).mockResolvedValue([user]);
    vi.mocked(developerConsoleSetDeveloperRole).mockResolvedValue({ ...user, role: 'Registrar' });
    await act(async () => root.render(<DeveloperUserManagement school={school} onBusy={vi.fn()} />));
    act(() => changeSelect(container.querySelector('select')!, 'Registrar'));
    await act(async () => button('Remove Developer access').click());
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Their role will return to Registrar.'));
    expect(developerConsoleSetDeveloperRole).toHaveBeenCalledWith({ schoolId: school.id, userId: user.uid, developer: false, previousRole: 'Registrar', expectedRole: 'Developer', expectedSchoolRevision: school.revision, expectedUserRevision: 'user-2' });
  });

  it('ignores an old school directory response after switching schools', async () => {
    let resolveOld!: (users: unknown[]) => void;
    vi.mocked(developerConsoleListUsers).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
    await act(async () => root.render(<DeveloperUserManagement key={school.id} school={school} onBusy={vi.fn()} />));
    await act(async () => root.render(<DeveloperUserManagement key={otherSchool.id} school={otherSchool} onBusy={vi.fn()} />));
    await act(async () => resolveOld([{ uid: 'old', name: 'Old account', role: 'Teacher', status: 'Active' }]));
    expect(container.textContent).not.toContain('Old account');
    expect(container.textContent).toContain('No school accounts found.');
  });
});
