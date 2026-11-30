import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), stored: vi.fn(), store: vi.fn(), signOut: vi.fn(), clearSession: vi.fn(), replace: vi.fn(), assign: vi.fn() }));
// Firebase Auth, the central registry and browser navigation are external; the link flow uses the real code.
vi.mock('../lib/firebase', () => ({ auth: { signOut: mocks.signOut } }));
vi.mock('../lib/tenant-session', () => ({ clearTenantSession: mocks.clearSession }));
vi.mock('../lib/school-registry', async () => ({
  isSchoolRegistryId: (await vi.importActual<typeof import('../lib/school-registry')>('../lib/school-registry')).isSchoolRegistryId,
  getRegisteredSchool: mocks.lookup,
  getStoredSchool: mocks.stored,
  storeActiveSchool: mocks.store,
  sameSchoolRegistration: (a: { id: string; firebaseConfig: { projectId: string } }, b: typeof a) => a.id === b.id && a.firebaseConfig.projectId === b.firebaseConfig.projectId,
}));
import SchoolLoginLinkPage from './SchoolLoginLinkPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function school(id: string, projectId = `project-${id}`) {
  return { id, enabled: true, name: `School ${id}`, nickname: id, logoUrl: '', videoUrl: '', firebaseConfig: { projectId } };
}

describe('school sign-in link', () => {
  let host: HTMLDivElement, root: Root;
  async function open(path: string) {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes><Route path="/login/:schoolId" element={<SchoolLoginLinkPage />} /></Routes>
      </MemoryRouter>,
    ));
  }
  const alertText = () => host.querySelector('[role="alert"]')?.textContent ?? '';

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.lookup.mockResolvedValue(school('school-b'));
    mocks.stored.mockReturnValue(school('school-a'));
    mocks.signOut.mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('location', { ...window.location, origin: window.location.origin, replace: mocks.replace, assign: mocks.assign });
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('signs out and clears the previous school before storing the linked school', async () => {
    await open('/login/school-b');
    expect(mocks.signOut.mock.invocationCallOrder[0]).toBeLessThan(mocks.clearSession.mock.invocationCallOrder[0]);
    expect(mocks.clearSession.mock.invocationCallOrder[0]).toBeLessThan(mocks.store.mock.invocationCallOrder[0]);
    expect(mocks.store).toHaveBeenCalledWith(expect.objectContaining({ id: 'school-b' }));
  });

  it('replaces the link with the sign-in page so Back does not reopen it', async () => {
    await open('/login/school-b');
    expect(mocks.replace).toHaveBeenCalledWith('/login');
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it('opens sign-in without signing out when the link names the school already in use', async () => {
    mocks.lookup.mockResolvedValue(school('school-a'));
    await open('/login/school-a');
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.store).toHaveBeenCalledWith(expect.objectContaining({ id: 'school-a' }));
    expect(mocks.replace).toHaveBeenCalledWith('/login');
  });

  it('signs out when the linked school now uses a different Firebase project', async () => {
    mocks.lookup.mockResolvedValue(school('school-a', 'project-moved'));
    await open('/login/school-a');
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearSession).toHaveBeenCalledTimes(1);
  });

  it('handles a first visit with no stored school', async () => {
    mocks.stored.mockReturnValue(null);
    await open('/login/school-b');
    expect(mocks.store).toHaveBeenCalledWith(expect.objectContaining({ id: 'school-b' }));
    expect(mocks.replace).toHaveBeenCalledWith('/login');
  });

  it('explains an unregistered school link and stores nothing', async () => {
    mocks.lookup.mockResolvedValue(null);
    await open('/login/unknown-school');
    expect(alertText()).toContain('This sign-in link isn’t valid');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/select-school');
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('rejects a malformed school ID without reading the registry', async () => {
    await open('/login/UPPERCASE');
    expect(alertText()).toContain('This sign-in link isn’t valid');
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it('offers a retry after a registry failure and opens sign-in once it succeeds', async () => {
    mocks.lookup.mockRejectedValueOnce(new Error('Offline'));
    await open('/login/school-b');
    expect(alertText()).toContain('couldn’t be opened');
    expect(mocks.store).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>('.school-access-retry')!.click());
    expect(mocks.replace).toHaveBeenCalledWith('/login');
  });

  it('keeps the previous school when signing out fails', async () => {
    mocks.signOut.mockRejectedValue(new Error('Sign-out failed'));
    await open('/login/school-b');
    expect(alertText()).toContain('couldn’t be opened');
    expect(mocks.clearSession).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
