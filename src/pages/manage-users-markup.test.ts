import { describe, expect, it } from 'vitest';
import markup from './markup/manage-users.htm?raw';

describe('Admin Console collapsible sections', () => {
  it('keeps academic controls inside School Structure beside the new workspace mount', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const structure = document.querySelector('#adminStructurePanel')!;
    const academic = structure.querySelector('#adminAcademicConfiguration')!;
    expect(structure.querySelector('#adminSchoolStructureRoot')).not.toBeNull();
    expect(academic.querySelector('#adminYearSelect')).not.toBeNull();
    expect(academic.querySelector('#adminGradeConfiguration')).not.toBeNull();
    expect(academic.querySelector('#adminCurriculumConfiguration')).not.toBeNull();
    expect(academic.querySelector('#adminPrintablesPanel')).toBeNull();
    expect(structure.querySelector('#adminPrintablesPanel')).toBeNull();
  });
  it('provides a linked Certificates Preferences tab and React panel mount', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const tab = document.querySelector('#adminCertificatePreferencesTab')!;
    const panel = document.querySelector('#adminCertificatePreferencesPanel')!;
    expect(tab.textContent).toContain('Certificates');
    expect(tab.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
    expect(panel.hidden).toBe(true);
    expect(panel.querySelector('#adminCertificatePreferencesRoot')).not.toBeNull();
  });
  it('groups both preference panels under one Printables destination', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const panel = document.querySelector('#adminPrintablesPanel')!;
    expect(document.querySelector('#adminPrintablesTab')?.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.querySelectorAll('[role="tab"]')).toHaveLength(5);
    expect(panel.querySelector('#adminCardPreferencesPanel')).not.toBeNull();
    expect(panel.querySelector('#adminCertificatePreferencesPanel')).not.toBeNull();
    expect(panel.querySelector('#adminSf10PreferencesRoot')).not.toBeNull();
    expect(panel.querySelector('#adminEnvelopePreferencesRoot')).not.toBeNull();
    expect(panel.querySelector('#adminSignatureLibraryRoot')).not.toBeNull();
    expect(document.querySelectorAll('.admin-section-tabs > [role="tab"]')).toHaveLength(6);
  });
  it('keeps tenant backup collapsed with a hidden summary and separate restore action', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const accordion = document.querySelector<HTMLDetailsElement>('#tenantBackupAccordion')!;
    expect(accordion.open).toBe(false);
    expect(accordion.querySelector('summary')?.textContent).toContain('Tenant database backup');
    expect(accordion.querySelector('#firestoreBackupReview')?.hidden).toBe(true);
    expect(accordion.querySelector('#confirmFirestoreBackupBtn')).not.toBeNull();
    expect(accordion.querySelector('#downloadFirestoreBackupBtn')).not.toBeNull();
    expect(accordion.querySelector('#importStudentsBtn')).toBeNull();
    expect(accordion.querySelector('#importAttendanceBtn')).toBeNull();
    expect(accordion.textContent).toContain('Learner Masterlist');
  });
  it('groups Card Preferences controls into three collapsed accordions', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const accordions = [...document.querySelectorAll('#adminCardPreferencesPanel .admin-card-preference-accordion')];

    expect(accordions).toHaveLength(3);
    expect(accordions.every((accordion) => !accordion.open)).toBe(true);
    expect(accordions[0].querySelector('#adminCardTemplateChooser')).not.toBeNull();
    expect(accordions[1].querySelector('#adminCardGradeTemplates')).not.toBeNull();
    expect(accordions[2].querySelector('#adminCardAttendanceMonths')).not.toBeNull();
    expect(document.querySelector('#saveAdminCardPreferencesBtn')).not.toBeNull();
    expect(accordions.map((accordion) => accordion.querySelector('.admin-accordion-copy strong')?.textContent))
      .toEqual(['Choose a card template', 'Template by grade level', 'Attendance layout']);
    expect(document.querySelector('#adminCardPreferencesPanel')?.textContent).not.toMatch(/\b0[1-3]\s*[·.-]/);
  });

  it('shows the school sign-in link first in access settings, in its own labelled section', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const settings = document.querySelector('#adminAccessPanel > .admin-access-accordion .admin-access-settings')!;
    const first = settings.querySelector('section')!;
    expect(first.getAttribute('aria-labelledby')).toBe('adminSchoolLoginLinkTitle');
    expect(first.querySelector('#adminSchoolLoginLinkTitle')?.textContent).toBe('School sign-in link');
    expect(first.querySelector('#adminSchoolLoginLinkRoot')).not.toBeNull();
  });

  it('separates access configurations from user management and keeps Add User in its section', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const accessAccordions = [...document.querySelectorAll('#adminAccessPanel > .admin-access-accordion')];
    const [settingsAccordion, importsAccordion, usersAccordion] = accessAccordions;

    expect(accessAccordions).toHaveLength(3);
    expect(settingsAccordion.querySelector('#adminParentAccessToggle')).not.toBeNull();
    expect(settingsAccordion.querySelector('#adminParentPortalLinkRoot')?.closest('section')?.getAttribute('aria-labelledby')).toBe('adminParentAccessTitle');
    expect(settingsAccordion.querySelector('#adminPromotionAccessToggle')).not.toBeNull();
    expect(settingsAccordion.querySelector('#adminTrashRetentionSelect')).not.toBeNull();
    expect(importsAccordion.id).toBe('adminImportsAccessAccordion');
    expect(importsAccordion.querySelector('#adminImportAccessToggle')).not.toBeNull();
    const sf2Toggle = importsAccordion.querySelector<HTMLInputElement>('#adminAttendanceImportAccessToggle')!;
    expect(sf2Toggle.disabled).toBe(true);
    expect(sf2Toggle.getAttribute('aria-labelledby')).toBe('adminAttendanceImportAccessTitle');
    expect(importsAccordion.querySelector('#adminAttendanceImportAccessDescription')?.textContent).toContain('assigned sections');
    expect(usersAccordion.querySelector('#addUserBtn')).not.toBeNull();
    expect(usersAccordion.querySelector('#searchInput')).not.toBeNull();
    expect(usersAccordion.querySelector('#usersTableBody')).not.toBeNull();
    expect(document.querySelectorAll('#addUserBtn')).toHaveLength(1);
    expect(accessAccordions.every((accordion) => !accordion.open)).toBe(true);
  });

  it('provides paginated audit log controls in the Audit Log section', () => {
    const document = new DOMParser().parseFromString(markup, 'text/html');

    expect(document.querySelector('#adminAuditPanel .audit-panel-heading h2')?.textContent).toBe('Activity history');
    expect(document.querySelector('#adminAuditPanel .audit-page-size')?.textContent).toBe('10 per page');
    expect(document.querySelector('#adminAuditPanel #auditPreviousPage')).not.toBeNull();
    expect(document.querySelector('#adminAuditPanel #auditNextPage')).not.toBeNull();
    expect(document.querySelector('#adminAuditPanel #auditPageStatus')).not.toBeNull();
    expect(document.querySelector('#adminAuditPanel #auditSearch')?.getAttribute('placeholder'))
      .toBe('Search entries on this page…');
  });
});
