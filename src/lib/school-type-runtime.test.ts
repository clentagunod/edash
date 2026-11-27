import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSchoolType, schoolGradeLevels, SCHOOL_TYPES } from '../../shared/school-type.mjs';

const school = vi.hoisted(() => ({ type: undefined as unknown }));
vi.mock('./school-registry', () => ({
  getActiveSchool: () => ({ id: 'test-school', name: 'Test School', nickname: 'Test', schoolType: school.type, firebaseConfig: {} }),
  getStoredSchool: () => null,
}));

afterEach(() => { school.type = undefined; vi.resetModules(); });

describe('central school type configuration', () => {
  it.each([
    [undefined, 'ES', 'Kinder', 'Grade 6', 7],
    ['ES', 'ES', 'Kinder', 'Grade 6', 7],
    ['HS', 'JHS', 'Grade 7', 'Grade 10', 4],
    ['JHS+SHS', 'JHS_SHS', 'Grade 7', 'Grade 12', 6],
    ['SHS', 'SHS', 'Grade 11', 'Grade 12', 2],
  ])('applies registry tag %s to app settings and academic configuration', async (input, type, first, last, count) => {
    school.type = input;
    vi.resetModules();
    const { APP_CONFIG } = await import('./app-config');
    const { CURRICULUM_GRADE_LEVELS, CURRICULUM_SUBJECTS, normalizeCurriculumSubjectPool } = await import('./curriculum-subjects');
    expect(APP_CONFIG.schoolType).toBe(type);
    expect(APP_CONFIG.gradeLevels).toHaveLength(count as number);
    expect(APP_CONFIG.gradeLevels[0]).toBe(first);
    expect(APP_CONFIG.gradeLevels.at(-1)).toBe(last);
    expect(CURRICULUM_GRADE_LEVELS).toEqual(APP_CONFIG.gradeLevels);
    expect(Object.keys(APP_CONFIG.firestore.settingsDefaults.cardPrintingPreferences.gradeTemplates))
      .toEqual(APP_CONFIG.gradeLevels.map(grade => grade.toLowerCase().replace(/\s/g, '')));
    const pool = normalizeCurriculumSubjectPool([]);
    expect(pool).toEqual(CURRICULUM_SUBJECTS);
    if (type !== 'ES') {
      expect(pool).toHaveLength(9);
      expect(pool.some(subject => subject.id === 'literacyLanguageCommunication')).toBe(false);
    }
  });

  it('rejects unsupported tags instead of assigning an assumed grade range', () => {
    expect(SCHOOL_TYPES).toEqual(['ES', 'JHS', 'JHS_SHS', 'SHS']);
    for (const tag of ['IS', 'ES_JHS', 'unknown', false, 7, {}]) {
      expect(normalizeSchoolType(tag)).toBeNull();
      expect(() => schoolGradeLevels(tag)).toThrow('Unsupported schoolType');
    }
    expect(normalizeSchoolType('  ')).toBe('ES');
  });
});
