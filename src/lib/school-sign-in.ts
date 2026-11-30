import { auth } from './firebase';
import { clearTenantSession } from './tenant-session';
import { getStoredSchool, sameSchoolRegistration, storeActiveSchool, type RegisteredSchool } from './school-registry';

export const SCHOOL_SWITCH_FAILURE = 'We could not safely switch school workspaces. Please try again or contact the E-Dash administrator.';

/**
 * Makes `school` the active tenant and loads its sign-in page with a full reload,
 * so Firebase initializes with that school's configuration. A different school's
 * session is signed out and cleared first; if sign-out fails nothing is stored.
 */
export async function openSchoolSignIn(school: RegisteredSchool, navigation: 'assign' | 'replace' = 'assign'): Promise<void> {
  const storedSchool = getStoredSchool();
  if (!storedSchool || !sameSchoolRegistration(storedSchool, school)) {
    await auth.signOut();
    clearTenantSession();
  }
  storeActiveSchool(school);
  window.location[navigation]('/login');
}
