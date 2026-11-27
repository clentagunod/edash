/** Central registry codes describe grade coverage, independently of a school's name. */
export const SCHOOL_TYPES = Object.freeze(['ES', 'JHS', 'JHS_SHS', 'SHS']);
export const SCHOOL_TYPE_LABELS = Object.freeze({
  ES: 'Elementary School (Kinder–Grade 6)',
  JHS: 'Junior High School (Grades 7–10)',
  JHS_SHS: 'Junior and Senior High School (Grades 7–12)',
  SHS: 'Senior High School (Grades 11–12)',
});

const aliases = Object.freeze({
  ES: 'ES', ELEMENTARY: 'ES', ELEMENTARY_SCHOOL: 'ES',
  HS: 'JHS', JHS: 'JHS', JUNIOR_HIGH: 'JHS', JUNIOR_HIGH_SCHOOL: 'JHS',
  JHS_SHS: 'JHS_SHS', HS_SHS: 'JHS_SHS', SECONDARY: 'JHS_SHS',
  SHS: 'SHS', SENIOR_HIGH: 'SHS', SENIOR_HIGH_SCHOOL: 'SHS',
});

/** Untagged legacy schools remain elementary; unknown tags must be corrected. */
export function normalizeSchoolType(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return 'ES';
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase().replace(/[+\s-]+/g, '_');
  return Object.hasOwn(aliases, key) ? aliases[key] : null;
}

const coverage = Object.freeze({ ES: [0, 6], JHS: [7, 10], JHS_SHS: [7, 12], SHS: [11, 12] });

export function schoolGradeLevels(value) {
  const type = normalizeSchoolType(value);
  if (!type) throw new Error('Unsupported schoolType. Use ES, JHS, JHS_SHS, or SHS.');
  const [first, last] = coverage[type];
  return Array.from({ length: last - first + 1 }, (_, index) => index + first === 0 ? 'Kinder' : `Grade ${index + first}`);
}
