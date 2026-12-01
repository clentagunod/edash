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

  const [restored, setRestored] = useState(0);

  useEffect(() => () => { mounted.current = false; }, []);
  // A successful selection navigates away without resetting its state. Back
  // restores this page from the back/forward cache with that state intact, so
  // reset it there; otherwise every card stays disabled on "Opening…".
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      opening.current = false;
      setOpeningId('');
      setAlert('');
      setRestored(value => value + 1); // The stored school may have just changed.
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);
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
  }, [schools, restored]);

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
