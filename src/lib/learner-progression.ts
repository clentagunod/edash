import { ALL_CURRICULUM_SUBJECTS } from './curriculum-catalog';

/**
 * What a promoted or retained learner keeps in the succeeding school year.
 * The source-year record is never changed; these rules only shape the new one.
 */
const PERIODS = ['bosy', 'mosy', 'eosy'] as const;

export const PROGRESSION_NUTRITION_FIELDS: readonly string[] = PERIODS.flatMap(period =>
  ['Height', 'Weight', 'NutritionalStatus'].map(measure => `${period}${measure}`));
export const PROGRESSION_ASSESSMENT_FIELDS: readonly string[] = PERIODS.flatMap(period =>
  ['CRLA', 'PhilIRI', 'RMA'].map(instrument => `${period}${instrument}`));
// Retired MAPEH components may still hold grades on older records.
const RETIRED_SUBJECT_FIELDS = ['mapeh', 'music', 'arts', 'pe', 'health'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Subject grade fields: every catalog subject plus custom subjects recorded in the term grades. */
export function progressionGradeFields(learner: Record<string, unknown> = {}): string[] {
  const termSubjects = isRecord(learner.gradesByTerm)
    ? Object.values(learner.gradesByTerm).flatMap(term => isRecord(term) ? Object.keys(term) : [])
    : [];
  return [...new Set([...ALL_CURRICULUM_SUBJECTS.map(subject => subject.id), ...RETIRED_SUBJECT_FIELDS, ...termSubjects])];
}

/** Every field the succeeding-year record starts without, so the form never offers to copy it. */
export function progressionResetFields(learner: Record<string, unknown> = {}): Set<string> {
  return new Set([...PROGRESSION_NUTRITION_FIELDS, ...PROGRESSION_ASSESSMENT_FIELDS, ...progressionGradeFields(learner),
    'gradesByTerm', 'teacherComments', 'attendance']);
}

/** Shown in the migration form so staff can see what carries over before they confirm. */
export const PROGRESSION_KEPT = [
  'Learner name, LRN, sex and birthdate',
  'Guardian and contact details',
  'Program tagging (4Ps, IP, SNED, ARAL, Muslim and school programs)',
  'Additional school-defined fields',
] as const;
export const PROGRESSION_RESET = [
  'Nutritional status (height, weight and status for baseline, midline and endline)',
  'Reading profile (CRLA and Phil-IRI)',
  'Math profile (RMA)',
  'Grades profile (subject and term grades)',
  'Attendance and teacher comments',
] as const;

/**
 * Clears every school-year profile so the new record begins like a new
 * enrollment. Empty values match what a newly added learner stores.
 */
export function resetForSucceedingYear<T extends Record<string, unknown>>(learner: T): T {
  const result: Record<string, unknown> = { ...learner };
  for (const field of [...PROGRESSION_NUTRITION_FIELDS, ...PROGRESSION_ASSESSMENT_FIELDS, ...progressionGradeFields(learner)]) result[field] = '';
  result.gradesByTerm = '';
  // Blank values become three empty comments and empty monthly rows when saved.
  result.teacherComments = '';
  result.attendance = {};
  return result as T;
}
