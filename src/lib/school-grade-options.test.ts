import { afterEach, describe, expect, it } from 'vitest';
import { schoolGradeLevels } from '../../shared/school-type.mjs';
import { initializeSchoolGradeOptions } from './school-grade-options';
import { compareGradeLevelLabels } from './grade-level-order';

afterEach(() => { document.body.innerHTML = ''; });

describe('school-specific grade controls', () => {
  it('replaces elementary choices in each legacy workflow and keeps placeholders', () => {
    const ids = ['gradeFilter', 'f_gradeLevel', 'dataGrade', 'dropoutGradeFilter', 'gradesGradeFilter',
      'eosyGradeFilter', 'nutritionGradeFilter', 'transferGradeFilter', 'readingGradeFilter', 'mathGradeFilter'];
    document.body.innerHTML = ids.map(id => `<select id="${id}"><option value="">Select grades</option><option>Kinder</option><option selected>Grade 6</option></select>`).join('');
    initializeSchoolGradeOptions(document, schoolGradeLevels('JHS'));
    for (const select of document.querySelectorAll('select')) {
      expect([...select.options].map(option => option.value)).toEqual(['', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10']);
      expect(select.options[0].textContent).toBe('Select grades');
      expect(select.value).toBe('');
    }
  });

  it('retains valid selected grades and omits Kinder from elementary RMA filters', () => {
    document.body.innerHTML = '<select id="gradeFilter"><option value="">All</option><option selected>Grade 10</option></select><select id="mathGradeFilter"><option value="">All</option></select>';
    initializeSchoolGradeOptions(document, schoolGradeLevels('JHS_SHS'));
    expect(document.querySelector<HTMLSelectElement>('#gradeFilter')!.value).toBe('Grade 10');
    expect([...document.querySelector<HTMLSelectElement>('#mathGradeFilter')!.options].map(option => option.value)).toEqual(['', ...schoolGradeLevels('JHS_SHS')]);
    initializeSchoolGradeOptions(document, schoolGradeLevels('ES'));
    expect([...document.querySelector<HTMLSelectElement>('#mathGradeFilter')!.options].map(option => option.value)).toEqual(['', ...schoolGradeLevels('ES').filter(grade => grade !== 'Kinder')]);
  });

  it('sorts elementary and secondary grades numerically in a mixed record list', () => {
    expect(['Grade 12', 'Grade 9', 'Grade 10', 'Kinder', 'Grade 6', 'Grade 7'].sort(compareGradeLevelLabels))
      .toEqual(['Kinder', 'Grade 6', 'Grade 7', 'Grade 9', 'Grade 10', 'Grade 12']);
  });
});
