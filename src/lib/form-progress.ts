export interface FormSectionProgress {
  id: string;
  label: string;
  filled: number;
  required: number;
  complete: boolean;
}

export interface FormProgress {
  sections: FormSectionProgress[];
  filled: number;
  required: number;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** A required control counts once it holds a value the browser would accept on submit. */
function isFilled(control: Control): boolean {
  if (control instanceof HTMLInputElement && (control.type === 'checkbox' || control.type === 'radio')) return control.checked;
  return control.value.trim() !== '' && control.validity.valid;
}

/** Counts filled required controls in each `fieldset[data-progress-section]` of a form. */
export function formProgress(form: HTMLFormElement): FormProgress {
  const sections = [...form.querySelectorAll<HTMLFieldSetElement>('fieldset[data-progress-section]')].map(fieldset => {
    const controls = [...fieldset.querySelectorAll<Control>('input[required], select[required], textarea[required]')];
    const filled = controls.filter(isFilled).length;
    const id = fieldset.dataset.progressSection || fieldset.id;
    return { id, label: fieldset.dataset.progressLabel || id, filled, required: controls.length, complete: filled === controls.length };
  });
  return {
    sections,
    filled: sections.reduce((total, section) => total + section.filled, 0),
    required: sections.reduce((total, section) => total + section.required, 0),
  };
}
