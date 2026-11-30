import { describe, expect, it } from 'vitest';
import { formProgress } from './form-progress';

function form(): HTMLFormElement {
  const element = document.createElement('form');
  element.innerHTML = `
    <fieldset data-progress-section="school" data-progress-label="School">
      <input name="name" required />
      <input name="email" type="email" required />
      <input name="tagline" />
      <select name="type" required><option value="">Choose</option><option value="ES">Elementary</option></select>
    </fieldset>
    <fieldset data-progress-section="media" data-progress-label="Logo & video">
      <input name="confirmed" type="checkbox" required />
    </fieldset>
    <input name="outside" required />`;
  return element;
}

function set(element: HTMLFormElement, name: string, value: string) {
  (element.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value = value;
}

describe('formProgress', () => {
  it('counts only required controls inside progress sections', () => {
    expect(formProgress(form())).toMatchObject({ filled: 0, required: 4 });
  });

  it('labels each section and reports how many required fields it has', () => {
    expect(formProgress(form()).sections.map(({ id, label, required }) => ({ id, label, required }))).toEqual([
      { id: 'school', label: 'School', required: 3 },
      { id: 'media', label: 'Logo & video', required: 1 },
    ]);
  });

  it('marks a section complete once every required field is filled', () => {
    const element = form();
    set(element, 'name', 'Sample School'); set(element, 'email', 'school@example.com'); set(element, 'type', 'ES');
    expect(formProgress(element).sections[0]).toMatchObject({ filled: 3, complete: true });
  });

  it('does not count a value the browser would reject', () => {
    const element = form();
    set(element, 'email', 'not-an-email');
    expect(formProgress(element).sections[0].filled).toBe(0);
  });

  it('does not count whitespace as a value', () => {
    const element = form();
    set(element, 'name', '   ');
    expect(formProgress(element).sections[0].filled).toBe(0);
  });

  it('counts a required checkbox once it is checked', () => {
    const element = form();
    (element.elements.namedItem('confirmed') as HTMLInputElement).checked = true;
    expect(formProgress(element).sections[1]).toMatchObject({ filled: 1, complete: true });
  });
});
