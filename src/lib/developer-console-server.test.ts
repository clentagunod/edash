import { describe, expect, it, vi } from 'vitest';
import { createDeveloperConsoleHandler, validateDeveloperSchool } from '../../api/developer-console.mjs';
import example from '../../school-registration.example.json';

const DELETE = '__delete_field__';
function merge(existing: any, updates: any): any {
  const result = existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...existing } : {};
  for (const [key, value] of Object.entries(updates)) {
    if (value === DELETE) delete result[key];
    else result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? merge(result[key] || {}, value) : value;
  }
  return result;
}
function database(initial: Record<string, any>) {
  const records = new Map(Object.entries(initial));
  const versions = new Map([...records.keys()].map((key) => [key, 1]));
  const snapshot = (path: string) => ({ id: path.split('/').at(-1), exists: records.has(path),
    data: () => records.get(path), updateTime: { seconds: 100, nanoseconds: versions.get(path) || 0 } });
  const doc = (path: string) => ({ path, get: async () => snapshot(path) });
  const set = vi.fn((ref: { path: string }, data: any) => {
    records.set(ref.path, merge(records.get(ref.path) || {}, data));
    versions.set(ref.path, (versions.get(ref.path) || 0) + 1);
  });
  const db = {
    collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`),
      get: async () => ({ docs: [...records.keys()].filter((path) => path.startsWith(`${name}/`) && path.split('/').length === 2).map(snapshot) }) }),
    runTransaction: vi.fn(async (callback) => callback({ get: async (ref: { path: string }) => snapshot(ref.path), set })),
  };
  return { records, db, set };
}
function fixture({ role = 'Developer', status = 'Active', sourceEnabled = true } = {}) {
  const registry = database({
    'schools/source-school': { ...example, id: 'source-school', enabled: sourceEnabled, name: 'A Source', firebaseConfig: { ...example.firebaseConfig, projectId: 'source-tenant' } },
    'schools/target-school': { ...example, id: 'target-school', enabled: false, name: 'Z Target', schoolInfo: { ...example.schoolInfo, motto: 'Keep learning', custom: 'preserved' }, schoolHead: { ...example.schoolHead, updatedAt: 'server-owned' }, adminMetadata: 'private server detail', firebaseConfig: { ...example.firebaseConfig, projectId: 'target-tenant' } },
  });
  const source = database({ 'users/caller': { role, status }, 'users/local-user': { name: 'Source only', role: 'Teacher', status: 'Active' } });
  const target = database({
    'users/teacher': { name: 'A Teacher', email: 'teacher@example.com', role: 'Teacher', status: 'Active', teacherAssignments: [{ year: '2026-2027', section: 'Rose' }] },
    'users/visitor': { name: 'Guest', role: 'Visitor', status: 'Active' },
    'users/developer': { name: 'B Developer', role: 'Developer', status: 'Active', developerPreviousRole: 'Registrar' },
    'users/legacy': { name: 'C Legacy', role: 'Developer', status: 'Active' },
  });
  const verifyIdToken = vi.fn(async () => ({ uid: 'caller' }));
  const tenant = vi.fn((project: string) => ({ db: project === 'source-tenant' ? source.db : target.db, auth: { verifyIdToken } }));
  const environment = { DEVELOPER_CONSOLE_TENANT_PROJECT_IDS: 'source-tenant,target-tenant' };
  const services = { registryDb: registry.db, tenant, serverTimestamp: () => ({ seconds: 200 }), deleteField: () => DELETE };
  const handler = createDeveloperConsoleHandler({ environment, services });
  const request = async (body: any, overrides: any = {}) => {
    const res = { code: 0, body: null as any, headers: {} as Record<string, string>,
      setHeader(key: string, value: string) { this.headers[key] = value; },
      status(code: number) { this.code = code; return this; }, json(data: any) { this.body = data; return this; } };
    await handler({ method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer verified-token' },
      body: { sourceSchoolId: 'source-school', expectedSchoolRevision: '100:1', expectedUserRevision: '100:1', ...body }, ...overrides }, res);
    return res;
  };
  return { registry, source, target, tenant, verifyIdToken, request, environment };
}

describe('Developer Console server authorization', () => {
  it('requires a POST JSON request with a Firebase bearer token', async () => {
    const f = fixture();
    expect((await f.request({ action: 'listSchools' }, { method: 'GET' })).code).toBe(405);
    expect((await f.request({ action: 'listSchools' }, { headers: { 'content-type': 'text/plain' } })).code).toBe(415);
    expect((await f.request({ action: 'listSchools' }, { headers: { 'content-type': 'application/json' } })).code).toBe(401);
    expect(f.verifyIdToken).not.toHaveBeenCalled();
  });

  it.each([['School Admin', 'Active'], ['Teacher', 'Active'], ['Developer', 'Inactive']])('rejects %s / %s even with a valid token', async (role, status) => {
    const f = fixture({ role, status });
    const res = await f.request({ action: 'listSchools', role: 'Developer' });
    expect(res.code).toBe(403);
    expect(res.body.error).toContain('active Developer');
    expect(f.verifyIdToken).toHaveBeenCalledWith('verified-token', true);
  });

  it('derives the token project from trusted registry data and rejects unpinned projects', async () => {
    const f = fixture();
    f.registry.records.get('schools/source-school').firebaseConfig.projectId = 'evil-project';
    const res = await f.request({ action: 'listSchools', projectId: 'source-tenant' });
    expect(res.code).toBe(403);
    expect(f.verifyIdToken).not.toHaveBeenCalled();
    expect(f.tenant).not.toHaveBeenCalled();
  });

  it('rejects revoked or foreign-project tokens before reading target users', async () => {
    const f = fixture();
    f.verifyIdToken.mockRejectedValue(new Error('private JWT error'));
    const res = await f.request({ action: 'listUsers', schoolId: 'target-school' });
    expect(res.code).toBe(401);
    expect(res.body.error).not.toContain('private JWT');
    expect(f.tenant.mock.calls.map(([id]) => id)).toEqual(['source-tenant']);
  });

  it('allows a Developer from a disabled source to list disabled schools for recovery', async () => {
    const f = fixture({ sourceEnabled: false });
    const res = await f.request({ action: 'listSchools' });
    expect(res.code).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body.data.schools.map((school: any) => school.id)).toEqual(['source-school', 'target-school']);
    expect(res.body.data.schools.every((school: any) => school.enabled === false)).toBe(true);
    expect(res.body.data.schools[1]).toMatchObject({ revision: '100:1' });
    expect(res.body.data.schools[1]).not.toHaveProperty('adminMetadata');
    expect(res.body.data.schools[1].schoolHead).not.toHaveProperty('updatedAt');
  });

  it('fails closed when the server allowlist is absent and masks unexpected service errors', async () => {
    const f = fixture();
    f.environment.DEVELOPER_CONSOLE_TENANT_PROJECT_IDS = '';
    expect((await f.request({ action: 'listSchools' })).code).toBe(503);
    f.environment.DEVELOPER_CONSOLE_TENANT_PROJECT_IDS = 'source-tenant,target-tenant';
    f.tenant.mockImplementation(() => { throw new Error('private key and service account detail'); });
    const res = await f.request({ action: 'listSchools' });
    expect(res.code).toBe(503);
    expect(res.body.error).not.toContain('private key');
  });

  it('rejects oversized, malformed and unsupported requests before using Firebase', async () => {
    const f = fixture();
    expect((await f.request({ action: 'listSchools', padding: 'x'.repeat(50_000) })).code).toBe(413);
    expect((await f.request({ action: 'deleteSchool' })).code).toBe(400);
    expect((await f.request({ action: 'listUsers', schoolId: '../users' })).code).toBe(400);
    expect((await f.request({}, { body: '{ invalid JSON' })).code).toBe(400);
    expect(f.verifyIdToken).not.toHaveBeenCalled();
  });
});

describe('Developer Console school registration updates', () => {
  it('exposes, normalizes and saves school type while rejecting unsupported tags', async () => {
    const f = fixture();
    const list = await f.request({ action: 'listSchools' });
    expect(list.body.data.schools[1].schoolType).toBe('ES');
    const school = { ...list.body.data.schools[1], schoolType: 'JHS+SHS' };
    expect(validateDeveloperSchool(school, school.id, new Set(['target-tenant'])).schoolType).toBe('JHS_SHS');
    expect(() => validateDeveloperSchool({ ...school, schoolType: 'unknown' }, school.id, new Set(['target-tenant']))).toThrow('School type');
    const saved = await f.request({ action: 'updateSchool', schoolId: school.id, school });
    expect(saved.code).toBe(200);
    expect(f.registry.records.get('schools/target-school').schoolType).toBe('JHS_SHS');
  });

  it('saves and lists the workspace name meaning, registration date and badges', async () => {
    const f = fixture();
    const list = await f.request({ action: 'listSchools' });
    const school = { ...list.body.data.schools[1], projectNameMeaning: ' Electronic Data and Analytics Dashboard ',
      registeredAt: '2024-06-03', badges: ['top-performer', 'newcomer'] };
    const saved = await f.request({ action: 'updateSchool', schoolId: school.id, school });
    expect(saved.code).toBe(200);
    expect(saved.body.data.school).toMatchObject({ projectNameMeaning: 'Electronic Data and Analytics Dashboard',
      registeredAt: '2024-06-03', badges: ['newcomer', 'top-performer'] });
    const relisted = await f.request({ action: 'listSchools' });
    expect(relisted.body.data.schools[1].badges).toEqual(['newcomer', 'top-performer']);
  });

  it('clears badges and the registration date when a Developer removes them', async () => {
    const f = fixture();
    const school = { ...(await f.request({ action: 'listSchools' })).body.data.schools[1], registeredAt: '', badges: [] };
    expect((await f.request({ action: 'updateSchool', schoolId: school.id, school })).code).toBe(200);
    expect(f.registry.records.get('schools/target-school')).toMatchObject({ registeredAt: '', badges: [] });
  });

  it('rejects unknown or duplicate badges, impossible dates and an overlong meaning', () => {
    const allowed = new Set([example.firebaseConfig.projectId]);
    for (const override of [
      { badges: ['gold-star'] }, { badges: ['newcomer', 'newcomer'] }, { badges: 'newcomer' },
      { registeredAt: '2024-02-30' }, { registeredAt: '03/06/2024' }, { projectNameMeaning: 'x'.repeat(161) },
    ]) expect(() => validateDeveloperSchool({ ...example, ...override }, example.id, allowed)).toThrow();
  });

  it('updates example fields transactionally, normalizes assets and preserves unexposed fields', async () => {
    const f = fixture();
    const school = { ...example, id: 'target-school', enabled: false, revision: '100:1', name: 'Updated school', logoUrl: 'public/assets/new-logo.png',
      schoolInfo: { ...example.schoolInfo, zipCode: '0012' }, schoolHead: { ...example.schoolHead, name: 'Updated head' },
      firebaseConfig: { ...example.firebaseConfig, projectId: 'target-tenant' }, adminMetadata: 'attacker overwrite' };
    const res = await f.request({ action: 'updateSchool', schoolId: 'target-school', school });
    expect(res.code).toBe(200);
    expect(res.body.data.school).toMatchObject({ enabled: false, name: 'Updated school', logoUrl: '/assets/new-logo.png', revision: '100:2', schoolInfo: { id: '001234', zipCode: '0012' }, schoolHead: { name: 'Updated head' } });
    const stored = f.registry.records.get('schools/target-school');
    expect(stored.adminMetadata).toBe('private server detail');
    expect(stored.schoolInfo.custom).toBe('preserved');
    expect(stored.schoolInfo.motto).toBe('Keep learning');
    expect(stored.schoolHead.updatedAt).toEqual({ seconds: 200 });
    expect(f.registry.db.runTransaction).toHaveBeenCalledOnce();
  });

  it.each(['', '100:0'])('rejects missing or stale revision %s without overwriting data', async (revision) => {
    const f = fixture();
    const school = { ...example, id: 'target-school', revision, firebaseConfig: { ...example.firebaseConfig, projectId: 'target-tenant' } };
    const res = await f.request({ action: 'updateSchool', schoolId: 'target-school', school });
    expect(res.code).toBe(409);
    expect(f.registry.set).not.toHaveBeenCalled();
  });

  it('preserves existing school metadata when a request supplies an empty information map', async () => {
    const f = fixture();
    const school = { ...example, id: 'target-school', revision: '100:1', schoolInfo: {}, firebaseConfig: { ...example.firebaseConfig, projectId: 'target-tenant' } };
    const res = await f.request({ action: 'updateSchool', schoolId: 'target-school', school });
    expect(res.code).toBe(200);
    expect(f.registry.records.get('schools/target-school').schoolInfo).toMatchObject({ custom: 'preserved', motto: 'Keep learning' });
  });

  it('validates stable school IDs, URLs, emails, booleans and pinned Firebase projects', () => {
    const allowed = new Set(['sample-school']);
    for (const override of [
      { id: 'changed-school' }, { enabled: 'true' }, { canUseEduAI: 'yes' }, { colorGradientTag: 'red' },
      { logoUrl: 'javascript:alert(1)' }, { auditLogApiUrl: 'http://insecure.example.com' },
      { schoolInfo: { ...example.schoolInfo, email: 'invalid' } },
      { firebaseConfig: { ...example.firebaseConfig, projectId: 'evil-project' } },
    ]) expect(() => validateDeveloperSchool({ ...example, ...override }, example.id, allowed)).toThrow();
    expect(validateDeveloperSchool({ ...example, firebaseConfig: { ...example.firebaseConfig, storageBucket: '', messagingSenderId: '' } }, example.id, allowed).firebaseConfig)
      .toMatchObject({ storageBucket: '', messagingSenderId: '' });
  });
});

describe('Developer Console school-scoped Developer assignments', () => {
  it('lists only the selected school staff and includes Developer accounts without profile secrets', async () => {
    const f = fixture();
    f.target.records.get('users/teacher').secret = 'not a directory field';
    const res = await f.request({ action: 'listUsers', schoolId: 'target-school' });
    expect(res.code).toBe(200);
    expect(res.body.data.users.map((user: any) => user.uid)).toEqual(['teacher', 'developer', 'legacy']);
    expect(res.body.data.users[1]).toMatchObject({ userId: 'developer', previousRole: 'Registrar' });
    expect(res.body.data.users[0]).not.toHaveProperty('secret');
  });

  it('promotes active staff while retaining their previous role and teacher coverage', async () => {
    const f = fixture();
    const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'teacher', developer: true, expectedRole: 'Teacher', role: 'School Admin' });
    expect(res.code).toBe(200);
    expect(res.body.data.user).toMatchObject({ uid: 'teacher', role: 'Developer', previousRole: 'Teacher' });
    expect(f.target.records.get('users/teacher')).toMatchObject({ developerPreviousRole: 'Teacher', teacherAssignments: [{ year: '2026-2027', section: 'Rose' }] });
    expect(f.source.records.get('users/local-user').role).toBe('Teacher');
  });

  it('restores the server-recorded prior role, ignoring a requested different role', async () => {
    const f = fixture();
    const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'developer', developer: false, expectedRole: 'Developer', previousRole: 'School Admin' });
    expect(res.code).toBe(200);
    expect(res.body.data.user.role).toBe('Registrar');
    expect(f.target.records.get('users/developer')).not.toHaveProperty('developerPreviousRole');
  });

  it('requires an explicit staff role when revoking a manually bootstrapped Developer', async () => {
    const f = fixture();
    expect((await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'legacy', developer: false, expectedRole: 'Developer' })).code).toBe(400);
    expect((await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'legacy', developer: false, expectedRole: 'Developer', previousRole: 'Developer' })).code).toBe(400);
    const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'legacy', developer: false, expectedRole: 'Developer', previousRole: 'School Admin' });
    expect(res.code).toBe(200);
    expect(res.body.data.user.role).toBe('School Admin');
  });

  it('rejects inactive and unmanaged accounts and stale target roles without writes', async () => {
    const f = fixture();
    f.target.records.get('users/teacher').status = 'Inactive';
    expect((await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'teacher', developer: true, expectedRole: 'Teacher' })).code).toBe(400);
    expect((await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'visitor', developer: true, expectedRole: 'Teacher' })).code).toBe(409);
    expect((await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'developer', developer: false, expectedRole: 'Teacher' })).code).toBe(409);
    expect(f.target.set).not.toHaveBeenCalled();
  });

  it('prevents self-demotion even through another school record sharing the same Firebase project', async () => {
    const f = fixture();
    f.registry.records.get('schools/target-school').firebaseConfig.projectId = 'source-tenant';
    const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'caller', developer: false, expectedRole: 'Developer', previousRole: 'School Admin' });
    expect(res.code).toBe(400);
    expect(res.body.error).toContain('your own');
    expect(f.source.set).not.toHaveBeenCalled();
  });

  it.each(['listUsers', 'setDeveloperRole'])('rejects %s when the selected school revision is stale or missing', async (action) => {
    const f = fixture();
    for (const expectedSchoolRevision of [undefined, '', '100:0']) {
      const res = await f.request({ action, schoolId: 'target-school', userId: 'teacher', developer: true, expectedRole: 'Teacher', expectedSchoolRevision });
      expect(res.code).toBe(409);
    }
    expect(f.target.set).not.toHaveBeenCalled();
    expect(f.tenant.mock.calls.every(([project]) => project === 'source-tenant')).toBe(true);
  });

  it('requires an explicitly reviewed target role before changing Developer access', async () => {
    const f = fixture();
    const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'teacher', developer: true });
    expect(res.code).toBe(400);
    expect(f.target.set).not.toHaveBeenCalled();
  });

  it('rejects missing or stale user revisions even when the role is still the reviewed role', async () => {
    const f = fixture();
    f.target.set({ path: 'users/developer' }, { role: 'Registrar' });
    f.target.set({ path: 'users/developer' }, { role: 'Developer', developerPreviousRole: 'Teacher' });
    f.target.set.mockClear();
    for (const expectedUserRevision of [undefined, '', '100:1']) {
      const res = await f.request({ action: 'setDeveloperRole', schoolId: 'target-school', userId: 'developer', developer: false,
        expectedRole: 'Developer', previousRole: 'Registrar', expectedUserRevision });
      expect(res.code).toBe(409);
    }
    expect(f.target.set).not.toHaveBeenCalled();
    expect(f.target.records.get('users/developer').role).toBe('Developer');
  });
});
