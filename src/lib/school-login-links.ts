import { isSchoolRegistryId } from './school-registry';

/** Use the registry document ID here; schoolInfo.id is for printed records. */
export function schoolLoginPath(schoolId: string): string {
  if (!isSchoolRegistryId(schoolId)) throw new Error('A valid school registry ID is required.');
  return `/login/${encodeURIComponent(schoolId)}`;
}

export function schoolLoginUrl(schoolId: string, origin: string = window.location.origin): string {
  return new URL(schoolLoginPath(schoolId), origin).href;
}
