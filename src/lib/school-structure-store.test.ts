import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSchoolStructureConfig } from './school-structure-config';
const mocks = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), admin: true, signedIn: true }));
vi.mock('./app-config', () => ({ APP_CONFIG: { firestore: { collections: { settings: 'settings' } } }, isSchoolAdmin: () => mocks.admin }));
vi.mock('./firebase', () => ({
  auth: { get currentUser() { return mocks.signedIn ? { uid: 'admin' } : null; } },
  db: { collection: () => ({ doc: () => ({ get: mocks.get }) }), runTransaction: (callback: any) => callback({ get: mocks.get, set: mocks.set }) },
}));
import { getSchoolStructureConfig, saveSchoolStructureConfig } from './school-structure-store';
describe('school-specific configuration persistence', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.admin = true; mocks.signedIn = true; mocks.get.mockResolvedValue({ exists: false }); });
  it('initializes absent definitions and saves only with the matching revision', async () => {
    const config = await getSchoolStructureConfig();
    expect(config).toEqual(defaultSchoolStructureConfig());
    expect(await saveSchoolStructureConfig(config)).toMatchObject({ revision: 1 });
    expect(mocks.set).toHaveBeenCalledOnce();
  });
  it('rejects concurrent edits rather than overwriting another administrator', async () => {
    mocks.get.mockResolvedValue({ exists: true, data: () => ({ ...defaultSchoolStructureConfig(), revision: 3 }) });
    await expect(saveSchoolStructureConfig(defaultSchoolStructureConfig())).rejects.toThrow('another device');
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it('rejects non-administrator writes before accessing the database', async () => {
    mocks.admin = false;
    await expect(saveSchoolStructureConfig(defaultSchoolStructureConfig())).rejects.toThrow('administrators');
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it('surfaces unavailable or malformed configuration without substituting empty definitions', async () => {
    mocks.get.mockRejectedValueOnce(new Error('Offline'));
    await expect(getSchoolStructureConfig()).rejects.toThrow('Offline');
    mocks.get.mockResolvedValue({ exists: true, data: () => ({ version: 2 }) });
    await expect(getSchoolStructureConfig()).rejects.toThrow('Unsupported');
  });
});
