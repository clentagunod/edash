import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { formProgress, type FormProgress } from '../lib/form-progress';

/** Tracks filled required fields per section; call `refresh` from the form's input and change events. */
export function useFormProgress(form: RefObject<HTMLFormElement>, active: boolean) {
  const [progress, setProgress] = useState<FormProgress | null>(null);
  const refresh = useCallback(() => {
    if (form.current) setProgress(formProgress(form.current));
  }, [form]);
  useLayoutEffect(() => {
    if (active) refresh();
    else setProgress(null);
  }, [active, refresh]);
  return { progress, refresh };
}
