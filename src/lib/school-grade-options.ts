import { schoolGradeLevels } from '../../shared/school-type.mjs';

// These legacy controls start with static markup. Replace their options before
// the page loads records; configured placement controls may narrow them later.
const GRADE_CONTROLS = [
  'gradeFilter', 'f_gradeLevel', 'dataGrade', 'dropoutGradeFilter',
  'gradesGradeFilter', 'eosyGradeFilter', 'nutritionGradeFilter',
  'transferGradeFilter', 'readingGradeFilter', 'mathGradeFilter',
];

export function initializeSchoolGradeOptions(root: ParentNode, grades: readonly string[] = schoolGradeLevels('ES')) {
  for (const id of GRADE_CONTROLS) {
    const select = root.querySelector<HTMLSelectElement>(`select#${id}`);
    if (!select) continue;
    const selected = select.value;
    const placeholder = [...select.options].find(option => option.value === '');
    const applicable = id === 'mathGradeFilter' ? grades.filter(grade => grade !== 'Kinder') : grades;
    const options = applicable.map(grade => new Option(grade, grade));
    select.replaceChildren(...(placeholder ? [placeholder] : []), ...options);
    select.value = applicable.includes(selected) ? selected : placeholder ? '' : applicable[0] || '';
  }
}
