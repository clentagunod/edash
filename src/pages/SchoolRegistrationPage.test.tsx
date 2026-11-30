import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SchoolRegistrationPage from './SchoolRegistrationPage';
import { schoolRegistrationApi } from '../lib/school-registration-api';

vi.mock('../lib/school-registration-api', () => ({ schoolRegistrationApi: vi.fn() }));
const api = vi.mocked(schoolRegistrationApi);
const token = 'a'.repeat(64);
const invitation = { schoolName: 'Sample School', schoolId: '001234', contactName: 'Admin',
  email: 'admin@example.com', phone: '+639123456789', division: 'Sample Division' };
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState({}, '', `/register#token=${token}`);
  container = document.createElement('div'); document.body.append(container);
  root = createRoot(container); api.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  window.history.replaceState({}, '', '/');
});
async function render() { await act(async () => root.render(<SchoolRegistrationPage />)); }

describe('Complete school registration page', () => {
  it('shows invitation instructions without contacting the backend when no token is present', async () => {
    window.history.replaceState({}, '', '/register'); await render();
    expect(api).not.toHaveBeenCalled();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('Have an invitation?');
    const privacy = container.querySelector<HTMLAnchorElement>('.enrollment-privacy a');
    expect(privacy?.href).toBe('https://www.edash.online/privacy-policy');
    expect(privacy?.target).toBe('_blank');
  });

  it('verifies the token and displays the complete profile and required Drive confirmation', async () => {
    api.mockResolvedValue(invitation); await render();
    expect(api).toHaveBeenCalledWith('getSchoolInvitation', { token }, expect.any(AbortSignal));
    expect(container.querySelector<HTMLInputElement>('[name="officialSchoolId"]')?.value).toBe('001234');
    expect(container.querySelector<HTMLInputElement>('[name="contactEmail"]')?.value).toBe(invitation.email);
    expect(container.querySelector<HTMLInputElement>('[name="driveSharingConfirmed"]')?.required).toBe(true);
    const schoolType = container.querySelector<HTMLSelectElement>('[name="schoolType"]')!;
    expect(schoolType.value).toBe('');
    expect([...schoolType.options].map(option => option.value)).toEqual(['', 'ES', 'JHS', 'JHS_SHS', 'SHS']);
    expect(container.textContent).toContain('Anyone with the link');
    expect(container.querySelector('[name="firebaseConfig"]')).toBeNull();
    expect(container.querySelector('[name="auditLogApiUrl"]')).toBeNull();
  });

  it('keeps the profile closed when the backend rejects an invitation', async () => {
    api.mockRejectedValue(new Error('This invitation has expired.')); await render();
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('expired');
  });

  it('keeps entered data after a failed save and shows a receipt only after confirmed success', async () => {
    api.mockResolvedValueOnce(invitation); await render();
    const form = container.querySelector('form')!;
    const values = {
      name: 'Sample School', nickname: 'Sample ES', schoolType: 'JHS', officialSchoolId: '001234', region: 'XI',
      divisionOffice: 'Division', district: 'District', schoolAddr: 'School Street', schoolEmail: 'school@example.com',
      contactNumber: '+639123456789', headName: 'Principal', headPosition: 'School Head', headEmail: 'head@example.com',
      headPhoneNumber: '+639123456789', contactName: 'Admin', contactRole: 'School ICT', contactEmail: 'admin@example.com',
      contactPhone: '+639123456789', driveLink: 'https://drive.google.com/drive/folders/assets',
    };
    Object.entries(values).forEach(([name, value]) => { (form.elements.namedItem(name) as HTMLInputElement).value = value; });
    (form.elements.namedItem('driveSharingConfirmed') as HTMLInputElement).checked = true;
    api.mockRejectedValueOnce(new Error('Please retry.'));
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Please retry.');
    expect(container.querySelector<HTMLInputElement>('[name="nickname"]')?.value).toBe('Sample ES');
    api.mockResolvedValueOnce({ registrationId: 'REG-example', status: 'Awaiting setup' });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('REG-example');
    expect(container.textContent).toContain('several days');
    expect(api).toHaveBeenLastCalledWith('submitCompleteSchoolRegistration', expect.objectContaining({
      token, fields: expect.objectContaining({ nickname: 'Sample ES', schoolType: 'JHS' }), privacyAcknowledged: true, driveSharingConfirmed: true,
    }));
  });

  it('marks the school profile as the current registration step', async () => {
    api.mockResolvedValue(invitation); await render();
    expect(container.querySelector('.enrollment-progress [aria-current="step"]')?.textContent).toContain('School profile');
  });

  it('counts the prefilled required fields', async () => {
    api.mockResolvedValue(invitation); await render();
    expect(container.querySelector('.enrollment-form-footer')?.textContent).toContain('6 of 20');
  });

  it('marks a section complete once its required fields are filled', async () => {
    api.mockResolvedValue(invitation); await render();
    const form = container.querySelector('form')!;
    const nickname = form.elements.namedItem('nickname') as HTMLInputElement;
    const schoolType = form.elements.namedItem('schoolType') as HTMLSelectElement;
    await act(async () => {
      nickname.value = 'Sample ES'; nickname.dispatchEvent(new Event('input', { bubbles: true }));
      schoolType.value = 'ES'; schoolType.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('a[href="#section-school"]')?.classList.contains('is-complete')).toBe(true);
    expect(container.querySelector('.enrollment-form-footer')?.textContent).toContain('8 of 20');
  });

  it('labels form sections with icons instead of numbers', async () => {
    api.mockResolvedValue(invitation); await render();
    const legends = [...container.querySelectorAll('legend')];
    expect(legends).toHaveLength(5);
    expect(legends.every(legend => legend.querySelector('svg'))).toBe(true);
    expect(legends.map(legend => legend.textContent).join(' ')).not.toMatch(/\d/);
  });

  it('copies the registration reference', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.mockResolvedValue({ registrationId: 'REG-copy' }); await render();
    const copy = container.querySelector<HTMLButtonElement>('.enrollment-copy')!;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith('REG-copy');
    expect(copy.textContent).toBe('Copied');
  });

  it('hides the copy button when the clipboard is unavailable', async () => {
    api.mockResolvedValue({ registrationId: 'REG-plain' }); await render();
    expect(container.textContent).toContain('REG-plain');
    expect(container.querySelector('.enrollment-copy')).toBeNull();
  });
});
