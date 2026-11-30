import { useCallback, useEffect, useState } from 'react';
import { getRegisteredSchool, isSchoolRegistryId } from '../lib/school-registry';
import { openSchoolSignIn } from '../lib/school-sign-in';

/** `invalid`: no enabled school has this ID. `unavailable`: the registry or sign-out failed, so retrying may work. */
export type SchoolLoginLinkStatus = 'opening' | 'invalid' | 'unavailable';

/** Opens the sign-in page of the school named in a direct link, without the school directory. */
export function useSchoolLoginLink(schoolId: string) {
  const [status, setStatus] = useState<SchoolLoginLinkStatus>('opening');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setStatus('opening');
    if (!isSchoolRegistryId(schoolId)) { setStatus('invalid'); return; }
    (async () => {
      try {
        const school = await getRegisteredSchool(schoolId);
        if (!current) return;
        if (!school) { setStatus('invalid'); return; }
        // Replace the link in history so Back does not reopen it and switch schools again.
        await openSchoolSignIn(school, 'replace');
      } catch (error) {
        if (!current) return;
        console.error('Could not open the school sign-in link:', error);
        setStatus('unavailable');
      }
    })();
    return () => { current = false; };
  }, [schoolId, attempt]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { status, retry };
}
