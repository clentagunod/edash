import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isDeveloper: vi.fn(), getIdToken: vi.fn(),
  auth: { currentUser: null as null | { getIdToken: ReturnType<typeof vi.fn> } },
}));
vi.mock('./app-config', () => ({ APP_CONFIG: { schoolId: 'source-school' }, isDeveloper: mocks.isDeveloper }));
vi.mock('./firebase', () => ({ auth: mocks.auth }));

import {
  developerConsoleListSchools, developerConsoleListUsers,
  developerConsoleSetDeveloperRole, developerConsoleUpdateSchool,
} from './developer-console-api';

describe('Developer Console API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDeveloper.mockReturnValue(true);
    mocks.getIdToken.mockResolvedValue('signed-tenant-token');
    mocks.auth.currentUser = { getIdToken: mocks.getIdToken };
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it.each([false, true])('rejects missing Developer access before any request (signed in: %s)', async (signedIn) => {
    mocks.auth.currentUser = signedIn ? { getIdToken: mocks.getIdToken } : null;
    mocks.isDeveloper.mockReturnValue(false);
    await expect(developerConsoleListSchools()).rejects.toThrow('Developer account is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the current tenant token to the same-origin endpoint and keeps disabled schools', async () => {
    const schools = [{ id: 'disabled-school', enabled: false }];
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, data: { schools } }) });
    await expect(developerConsoleListSchools()).resolves.toEqual(schools);
    expect(fetchMock).toHaveBeenCalledWith('/api/developer-console', expect.objectContaining({
      method: 'POST', credentials: 'same-origin',
      headers: { Authorization: 'Bearer signed-tenant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'listSchools', sourceSchoolId: 'source-school' }),
    }));
  });

  it('keeps source and target schools separate when loading users', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, data: { users: [] } }) });
    await developerConsoleListUsers('other-school', '100:1');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      action: 'listUsers', sourceSchoolId: 'source-school', schoolId: 'other-school', expectedSchoolRevision: '100:1',
    });
  });

  it('sends the loaded school revision for conflict detection', async () => {
    const school = { id: 'target-school', enabled: false, revision: '123:456' } as Parameters<typeof developerConsoleUpdateSchool>[0];
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, data: { school } }) });
    await expect(developerConsoleUpdateSchool(school)).resolves.toEqual(school);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ schoolId: school.id, school });
  });

  it('sends an explicit restoration role and the displayed role for stale-change detection', async () => {
    const user = { uid: 'target-user', role: 'Registrar', status: 'Active' };
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, data: { user } }) });
    await expect(developerConsoleSetDeveloperRole({
      schoolId: 'target-school', userId: user.uid, developer: false, previousRole: 'Registrar',
      expectedRole: 'Developer', expectedSchoolRevision: '100:1', expectedUserRevision: '200:2',
    })).resolves.toEqual(user);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      action: 'setDeveloperRole', schoolId: 'target-school', userId: user.uid,
      developer: false, previousRole: 'Registrar', expectedRole: 'Developer',
      expectedSchoolRevision: '100:1', expectedUserRevision: '200:2',
    });
  });

  it('reports server authorization and conflict errors without claiming success', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ ok: false, error: 'The school changed. Reload before saving.' }) });
    await expect(developerConsoleListSchools()).rejects.toThrow('The school changed. Reload before saving.');
  });

  it('reports an absent API when a static host returns HTML', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError(); } });
    await expect(developerConsoleListSchools()).rejects.toThrow('Check that its server API is configured');
  });

  it('explains that a timed-out write may have completed', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const pending = expect(developerConsoleSetDeveloperRole({
      schoolId: 'school', userId: 'user', developer: true,
      expectedRole: 'Teacher', expectedSchoolRevision: '100:1', expectedUserRevision: '200:2',
    })).rejects.toThrow('check whether your change was saved');
    await vi.advanceTimersByTimeAsync(30_000);
    await pending;
  });
});
