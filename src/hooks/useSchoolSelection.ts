import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRegisteredSchools, getStoredSchool, type RegisteredSchool } from '../lib/school-registry';
import { openSchoolSignIn, SCHOOL_SWITCH_FAILURE } from '../lib/school-sign-in';
import type { SchoolDirectoryStatus } from '../components/SchoolDirectory';

/** Loads the public school directory and opens a school's sign-in without mixing tenant sessions. */
export function useSchoolSelection() {
  const [schools, setSchools] = useState<RegisteredSchool[]>([]);
  const [status, setStatus] = useState<SchoolDirectoryStatus>('loading');
  const [alert, setAlert] = useState('');
  const [openingId, setOpeningId] = useState('');
  const [attempt, setAttempt] = useState(0);
  const opening = useRef(false);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);
  useEffect(() => {
    let current = true;
    setStatus('loading');
    setAlert('');
    getRegisteredSchools().then(registered => {
      if (!current) return;
      setSchools(registered);
      setStatus('ready');
    }, error => {
      if (!current) return;
      console.error('Could not load registered schools:', error);
      setStatus('error');
    });
    return () => { current = false; };
  }, [attempt]);

  // Only a school still present in the active directory may be marked as last used.
  const lastUsedId = useMemo(() => {
    const stored = getStoredSchool();
    return stored && schools.some(school => school.id === stored.id) ? stored.id : '';
  }, [schools]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);

  const select = useCallback(async (school: RegisteredSchool) => {
    if (opening.current) return;
    opening.current = true;
    setAlert('');
    setOpeningId(school.id);
    try {
      await openSchoolSignIn(school);
    } catch (error) {
      console.error('School workspace selection failed:', error);
      opening.current = false;
      if (!mounted.current) return;
      setAlert(SCHOOL_SWITCH_FAILURE);
      setOpeningId('');
    }
  }, []);

  return { schools, status, alert, openingId, lastUsedId, retry, select };
}
