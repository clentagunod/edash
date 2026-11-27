import { schoolGradeLevels } from '../../shared/school-type.mjs';
import { APP_CONFIG } from './app-config';
import {
  defaultCurriculumSubjects,
  normalizeCurriculumSubjectPool as normalizePool,
  normalizeCurriculumSubjectIds as normalizeIds,
  curriculumSubjectIdsForGrade as subjectIdsForGrade,
} from './curriculum-catalog';

export * from './curriculum-catalog';

const schoolType = APP_CONFIG.schoolType;
export const CURRICULUM_GRADE_LEVELS = schoolGradeLevels(schoolType);
export const CURRICULUM_SUBJECTS = defaultCurriculumSubjects(schoolType);

export function normalizeCurriculumSubjectPool(values: unknown) {
  return normalizePool(values, CURRICULUM_SUBJECTS);
}

export function normalizeCurriculumSubjectIds(values: unknown, subjects: readonly { id: string }[] = CURRICULUM_SUBJECTS) {
  return normalizeIds(values, subjects);
}

export function curriculumSubjectIdsForGrade(
  assignments: Record<string, { configured?: boolean; subjectIds?: unknown }> | null | undefined,
  gradeLevel: unknown,
  useLegacyFallback = false,
  subjects: readonly { id: string }[] = CURRICULUM_SUBJECTS,
) {
  return subjectIdsForGrade(assignments, gradeLevel, useLegacyFallback, subjects);
}
