import { beforeEach, describe, expect, it, vi } from 'vitest';
import manageUsersMarkup from '../pages/markup/manage-users.htm?raw';

const { mockGetSections, mockRenderProfileAvatar } = vi.hoisted(() => ({ mockGetSections: vi.fn(), mockRenderProfileAvatar: vi.fn() }));

vi.mock('./shell', () => ({
  appPageHref: vi.fn(),
  clearButtonLoading: vi.fn(),
  escapeHtml: (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character])),
  renderProfileAvatar: mockRenderProfileAvatar,
  renderShell: vi.fn(),
  setButtonLoading: vi.fn(),
  showToast: vi.fn(),
}));
vi.mock('./sheets-api', () => ({ LPSApi: { getSections: mockGetSections } }));
vi.mock('./app-config', () => ({
  APP_CONFIG: { schoolId: 'test-school' },
  APP_USER_PROFILE: null,
  storedAppProfile: () => null,
  confirmDiscardChanges: vi.fn(),
  formSnapshot: vi.fn(),
  isSchoolAdmin: vi.fn(),
  normalizeTeacherAssignmentsForStorage: vi.fn((assignments) => assignments),
}));
vi.mock('./auth', () => ({ requireAuth: vi.fn() }));
vi.mock('./demo-data', () => ({ DEMO_USERS: [], isSheetsApiConfigured: vi.fn() }));
vi.mock('./icons', () => ({ Icon: vi.fn() }));
vi.mock('./firestore-api', () => ({ fsGetUsers: vi.fn(), fsSubscribeUsers: vi.fn(), isDirectoryUser: (profile) => profile.role !== 'Developer' }));

import {
  filterTeacherAssignmentSections,
  initAdminSectionTabs,
  loadTeacherAssignmentSections,
  updateTeacherAssignmentSummary,
  MU, filterUsers, renderUsersTable,
} from './manage-users';

describe('Manage Users account roles', () => {
  it('offers only roles managed by account administration', () => {
    const document = new DOMParser().parseFromString(manageUsersMarkup, 'text/html');
    const roles = [...document.querySelectorAll<HTMLSelectElement>('#u_role option')]
      .map((option) => option.value);

    expect(roles).toEqual(['School Admin', 'Registrar', 'Teacher']);
    expect(roles).not.toContain('Visitor');
    expect(roles).not.toContain('Developer');
  });

  it('excludes Developer accounts from directory rows, search, and bulk selection', () => {
    document.body.innerHTML = '<table><tbody id="usersTableBody"></tbody></table>';
    const users = [
      { userId: 'dev', name: 'Hidden Developer', email: 'dev@example.test', role: 'Developer', status: 'Active' },
      { userId: 'admin', name: 'Visible Admin', email: 'admin@example.test', role: 'School Admin', status: 'Active' },
    ];
    MU.users = users;
    expect(filterUsers('')).toEqual([users[1]]);
    expect(filterUsers('Hidden')).toEqual([]);
    renderUsersTable(users);
    expect(document.getElementById('usersTableBody')?.textContent).not.toContain('Hidden');
    expect(document.querySelector('[data-edit="dev"], [data-delete="dev"], input[value="dev"]')).toBeNull();
    expect(document.querySelector('[data-edit="admin"]')).not.toBeNull();
    MU.users = [];
  });

  it('shows each user profile photo beside their name, falling back to initials for missing or unsafe photos', () => {
    document.body.innerHTML = '<table><tbody id="usersTableBody"></tbody></table>';
    mockRenderProfileAvatar.mockClear();
    renderUsersTable([
      { userId: 'ana', name: 'Ana Cruz', email: 'ana@example.test', role: 'Teacher', status: 'Active', photoURL: 'https://images.test/ana.jpg' },
      { userId: 'ben', name: 'Ben Reyes', email: 'ben@example.test', role: 'Registrar', status: 'Active' },
      { userId: 'cy', name: 'Cy Lim', email: 'cy@example.test', role: 'Teacher', status: 'Invited', photoURL: 'javascript:alert(1)' },
    ]);
    const avatars = document.querySelectorAll('#usersTableBody .directory-user-avatar');
    expect(avatars).toHaveLength(3);
    expect(avatars[0].closest('td')?.classList.contains('cell-name')).toBe(true);
    expect(avatars[0].nextElementSibling?.textContent).toBe('Ana Cruz');
    expect(mockRenderProfileAvatar).toHaveBeenCalledWith(avatars[0], 'https://images.test/ana.jpg', 'ana@example.test');
    expect(mockRenderProfileAvatar).toHaveBeenCalledWith(avatars[1], '', 'ben@example.test');
    expect(mockRenderProfileAvatar).toHaveBeenCalledWith(avatars[2], '', 'cy@example.test');
  });
});

describe('Admin Console section navigation', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div role="tablist">
        <button id="adminStructureTab" role="tab" aria-selected="true" aria-controls="adminStructurePanel"></button>
        <button id="adminAccessTab" role="tab" aria-selected="false" aria-controls="adminAccessPanel"></button>
        <button id="adminBackupTab" role="tab" aria-selected="false" aria-controls="adminBackupPanel"></button>
        <button id="adminAuditTab" role="tab" aria-selected="false" aria-controls="adminAuditPanel"></button>
      </div>
      <section id="adminStructurePanel"></section>
      <section id="adminAccessPanel" hidden></section>
      <section id="adminBackupPanel" hidden></section>
      <section id="adminAuditPanel" hidden></section>
    `;
  });

  it('keeps printable tabs independent from workspace navigation', () => {
    document.body.innerHTML = manageUsersMarkup;
    initAdminSectionTabs();
    document.getElementById('adminPrintablesTab')!.click();
    document.getElementById('adminCertificatePreferencesTab')!.click();
    expect(document.getElementById('adminPrintablesPanel')!.hidden).toBe(false);
    expect(document.getElementById('adminCardPreferencesPanel')!.hidden).toBe(true);
    expect(document.getElementById('adminCertificatePreferencesPanel')!.hidden).toBe(false);
    document.getElementById('adminAccessTab')!.click();
    document.getElementById('adminPrintablesTab')!.click();
    expect(document.getElementById('adminCertificatePreferencesPanel')!.hidden).toBe(false);
    document.getElementById('adminCertificatePreferencesTab')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.getElementById('adminCardPreferencesPanel')!.hidden).toBe(false);
  });

  it('navigates between the remaining sections without a Database usage tab', () => {
    initAdminSectionTabs();
    const backupTab = document.getElementById('adminBackupTab') as HTMLButtonElement;
    backupTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(document.getElementById('adminUsageTab')).toBeNull();
    expect(document.getElementById('adminUsagePanel')).toBeNull();
    expect(document.getElementById('adminAuditTab')?.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('adminAuditPanel')?.hasAttribute('hidden')).toBe(false);
    expect(document.getElementById('adminBackupPanel')?.hasAttribute('hidden')).toBe(true);
  });
});

describe('teacher assignment selector', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="u_teacher_year"><option value="2026-2027">2026-2027</option></select>
      <input id="teacherAssignmentSearch" type="search" />
      <button id="teacherAssignmentSelectAll" type="button"></button>
      <span id="teacherAssignmentSummary"></span>
      <div id="u_teacher_section"></div>
    `;
    mockGetSections.mockReset().mockResolvedValue([
      { gradeLevel: 'Grade 2', section: 'B' },
      { gradeLevel: 'Grade 1', section: 'Gold' },
      { gradeLevel: 'Grade 2', section: 'A' },
    ]);
  });

  it('groups sections by grade and preserves selected assignment checkboxes', async () => {
    await loadTeacherAssignmentSections([{ gradeLevel: '1', section: 'Gold' }]);

    const groups = [...document.querySelectorAll('.teacher-assignment-grade-group')];
    expect(groups.map((group) => group.querySelector('.teacher-assignment-grade-heading > span')?.textContent))
      .toEqual(['Grade 1', 'Grade 2']);
    expect(document.querySelector<HTMLInputElement>('.teacher-assignment-option input')?.checked).toBe(true);
    expect(document.getElementById('teacherAssignmentSummary')?.textContent).toBe('1 section selected · 1 grade');
  });

  it('filters the list without changing checked assignments and updates selection counts', async () => {
    await loadTeacherAssignmentSections([{ gradeLevel: 'Grade 2', section: 'B' }]);
    const search = document.getElementById('teacherAssignmentSearch') as HTMLInputElement;
    search.value = 'gold';
    filterTeacherAssignmentSections();

    expect(document.querySelectorAll('.teacher-assignment-option:not([hidden])')).toHaveLength(1);
    expect(document.querySelector('.teacher-assignment-grade-group[hidden]')).not.toBeNull();
    expect(document.querySelector<HTMLInputElement>('.teacher-assignment-option input:checked')?.dataset.grade).toBe('Grade 2');

    const boxes = document.querySelectorAll<HTMLInputElement>('#u_teacher_section input[type="checkbox"]');
    boxes[0].checked = true;
    boxes[0].dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.getElementById('teacherAssignmentSummary')?.textContent).toBe('2 sections selected · 2 grades');
  });
});
