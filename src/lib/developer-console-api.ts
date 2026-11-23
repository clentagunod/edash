import { APP_CONFIG, isDeveloper } from './app-config';
import { auth } from './firebase';
import type { SchoolRegistration } from './school-registry';

export interface DeveloperConsoleSchool extends SchoolRegistration {
  revision?: string;
}

export type DeveloperPreviousRole = 'School Admin' | 'Registrar' | 'Teacher';

export interface DeveloperConsoleUser {
  uid: string;
  revision?: string;
  name?: string;
  email?: string;
  role: string;
  status: string;
  previousRole?: DeveloperPreviousRole;
}

export interface DeveloperRoleChange {
  schoolId: string;
  userId: string;
  developer: boolean;
  previousRole?: DeveloperPreviousRole;
  expectedRole: string;
  expectedSchoolRevision: string;
  expectedUserRevision: string;
}

async function request<T>(action: string, values: Record<string, unknown> = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user || !isDeveloper()) throw new Error('An active Developer account is required.');
  const sourceSchoolId = APP_CONFIG.schoolId;
  if (!sourceSchoolId) throw new Error('Select your school and sign in again.');
  const token = await user.getIdToken();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch('/api/developer-console', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, action, sourceSchoolId }),
      signal: controller.signal,
    });
    let result: { ok?: boolean; data?: T; error?: string };
    try { result = await response.json(); }
    catch { throw new Error('Developer Console is unavailable. Check that its server API is configured.'); }
    if (!response.ok || result?.ok !== true || !result.data) {
      throw new Error(typeof result?.error === 'string' ? result.error : 'The Developer Console request could not be completed.');
    }
    return result.data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('The request timed out. Reload the school or user list to check whether your change was saved.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function developerConsoleListSchools(): Promise<DeveloperConsoleSchool[]> {
  return (await request<{ schools: DeveloperConsoleSchool[] }>('listSchools')).schools;
}

export async function developerConsoleUpdateSchool(school: DeveloperConsoleSchool): Promise<DeveloperConsoleSchool> {
  return (await request<{ school: DeveloperConsoleSchool }>('updateSchool', { schoolId: school.id, school })).school;
}

export async function developerConsoleListUsers(schoolId: string, expectedSchoolRevision?: string): Promise<DeveloperConsoleUser[]> {
  return (await request<{ users: DeveloperConsoleUser[] }>('listUsers', { schoolId, expectedSchoolRevision })).users;
}

export async function developerConsoleSetDeveloperRole(change: DeveloperRoleChange): Promise<DeveloperConsoleUser> {
  return (await request<{ user: DeveloperConsoleUser }>('setDeveloperRole', { ...change })).user;
}
