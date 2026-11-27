import { normalizeSchoolType, schoolGradeLevels } from '../../shared/school-type.mjs';

export const CURRICULUM_GRADE_LEVELS = schoolGradeLevels('ES');

export const ELEMENTARY_CURRICULUM_SUBJECTS = [
  { id: 'literacyLanguageCommunication', label: 'Literacy, Language, and Communication' },
  { id: 'socioEmotionalDevelopment', label: 'Socio-Emotional Development' },
  { id: 'valuesDevelopment', label: 'Values Development' },
  { id: 'physicalHealthMotorDevelopment', label: 'Physical Health and Motor Development' },
  { id: 'aestheticCreativeDevelopment', label: 'Aesthetic/Creative Development' },
  { id: 'cognitiveDevelopment', label: 'Cognitive Development' },
  { id: 'filipino', label: 'Filipino' },
  { id: 'english', label: 'English' },
  { id: 'math', label: 'Math' },
  { id: 'science', label: 'Science' },
  { id: 'gmrc', label: 'GMRC' },
  { id: 'language', label: 'Language' },
  { id: 'readingLiteracy', label: 'Reading and Literacy' },
  { id: 'makabansa', label: 'Makabansa' },
  { id: 'aralPan', label: 'Aral Pan' },
  { id: 'eppTle', label: 'EPP/TLE' },
  { id: 'tle', label: 'TLE' },
  { id: 'valuesEducation', label: 'Values Education' },
  { id: 'esp', label: 'ESP' },
  { id: 'musicAndArts', label: 'Music & Arts' },
  { id: 'physicalEducationAndHealth', label: 'Physical Education & Health' },
  { id: 'epp', label: 'EPP' },
  { id: 'motherTongue', label: 'Mother Tongue' },
] as const;

// Keep the stored IDs shared with ES so existing grades and card calculations work.
export const SECONDARY_CURRICULUM_SUBJECTS = [
  { id: 'english', label: 'English' },
  { id: 'filipino', label: 'Filipino' },
  { id: 'math', label: 'Mathematics' },
  { id: 'science', label: 'Science' },
  { id: 'aralPan', label: 'Araling Panlipunan' },
  { id: 'valuesEducation', label: 'Values Education' },
  { id: 'tle', label: 'Technology and Livelihood Education (TLE)' },
  { id: 'musicAndArts', label: 'Music & Arts' },
  { id: 'physicalEducationAndHealth', label: 'Physical Education & Health' },
] as const;

export function defaultCurriculumSubjects(schoolType: unknown): { id: string; label: string }[] {
  const type = normalizeSchoolType(schoolType);
  if (!type) throw new Error('Choose a supported school type.');
  if (type === 'ES') return ELEMENTARY_CURRICULUM_SUBJECTS.map(subject => ({ ...subject }));
  return SECONDARY_CURRICULUM_SUBJECTS.map(subject => ({ ...subject }));
}

export const CURRICULUM_SUBJECTS = defaultCurriculumSubjects('ES');
export const ALL_CURRICULUM_SUBJECTS = [...new Map<string, { id: string; label: string }>([
  ...ELEMENTARY_CURRICULUM_SUBJECTS, ...SECONDARY_CURRICULUM_SUBJECTS,
].map(subject => [subject.id, { ...subject }])).values()];

const BUILT_IN_CURRICULUM_SUBJECT_IDS = new Set<string>([
  ...ELEMENTARY_CURRICULUM_SUBJECTS, ...SECONDARY_CURRICULUM_SUBJECTS,
].map(({ id }) => id));
const RETIRED_CURRICULUM_SUBJECT_IDS = new Set(['mapeh', 'music', 'arts', 'pe', 'health']);
const LEGACY_CURRICULUM_SUBJECT_ALIASES: Record<string, string> = {
  music: 'musicAndArts',
  arts: 'musicAndArts',
  pe: 'physicalEducationAndHealth',
  health: 'physicalEducationAndHealth',
};

export function isCustomCurriculumSubjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-zA-Z0-9]{0,63}$/.test(value) && !BUILT_IN_CURRICULUM_SUBJECT_IDS.has(value);
}

export function normalizeCurriculumSubjectPool(values: unknown, defaults: readonly { id: string; label: string }[] = CURRICULUM_SUBJECTS) {
  if (!Array.isArray(values)) return [...defaults];
  const subjects = new Map<string, { id: string; label: string }>();
  [...defaults, ...values].forEach((subject) => {
    if (!subject || typeof subject !== 'object') return;
    const id = String(subject.id || '').trim();
    const label = String(subject.label || '').trim();
    if (!/^[a-z][a-zA-Z0-9]{0,63}$/.test(id) || !label || RETIRED_CURRICULUM_SUBJECT_IDS.has(id)) return;
    if (!subjects.has(id)) subjects.set(id, { id, label });
  });
  return [...subjects.values()];
}

export function curriculumSubjectIdFromLabel(value: unknown) {
  const label = String(value ?? '').trim().replace(/\s+/g, ' ');
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, '-');
  if (!label || !slug) return null;
  const id = `subject${slug.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`.slice(0, 64);
  return { id, label };
}

export const LEGACY_CURRICULUM_SUBJECT_IDS = [
  'filipino',
  'english',
  'math',
  'science',
  'aralPan',
  'esp',
  'musicAndArts',
  'physicalEducationAndHealth',
  'epp',
  'motherTongue',
] as const;

export function normalizeCurriculumGrade(value: unknown) {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (['kinder', 'kindergarten', 'kg', '0'].includes(text)) return 'Kinder';
  const match = text.match(/^grade\s*(\d+)$/) || text.match(/^(\d+)$/);
  return match ? `Grade ${match[1]}` : String(value ?? '').trim();
}

export function normalizeCurriculumSubjectIds(values: unknown, subjects: readonly { id: string }[] = CURRICULUM_SUBJECTS) {
  if (!Array.isArray(values)) return [];
  const allowedIds = new Set<string>(subjects.map(({ id }) => id));
  return [...new Set(values.flatMap((value) => {
    if (typeof value !== 'string') return [];
    const id = LEGACY_CURRICULUM_SUBJECT_ALIASES[value] || value;
    return allowedIds.has(id) ? [id] : [];
  }))];
}

export function curriculumSubjectIdsForGrade(
  assignments: Record<string, { configured?: boolean; subjectIds?: unknown }> | null | undefined,
  gradeLevel: unknown,
  useLegacyFallback = false,
  subjects: readonly { id: string }[] = CURRICULUM_SUBJECTS,
) {
  if (useLegacyFallback) return normalizeCurriculumSubjectIds(LEGACY_CURRICULUM_SUBJECT_IDS, subjects);
  const assignment = assignments?.[normalizeCurriculumGrade(gradeLevel)];
  return assignment?.configured === true ? normalizeCurriculumSubjectIds(assignment.subjectIds, subjects) : [];
}
