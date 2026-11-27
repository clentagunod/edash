import { describe, expect, it } from 'vitest';
import {
  CURRICULUM_GRADE_LEVELS,
  CURRICULUM_SUBJECTS,
  LEGACY_CURRICULUM_SUBJECT_IDS,
  curriculumSubjectIdsForGrade,
  curriculumSubjectIdFromLabel,
  isCustomCurriculumSubjectId,
  normalizeCurriculumGrade,
  normalizeCurriculumSubjectIds,
  normalizeCurriculumSubjectPool,
  defaultCurriculumSubjects,
} from './curriculum-catalog';

describe('curriculum subject catalog', () => {
  it('provides a unique shared subject pool and supported elementary grades', () => {
    const subjectIds = CURRICULUM_SUBJECTS.map(({ id }) => id);

    expect(new Set(subjectIds).size).toBe(subjectIds.length);
    expect(CURRICULUM_GRADE_LEVELS).toEqual([
      'Kinder', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6',
    ]);
    expect(LEGACY_CURRICULUM_SUBJECT_IDS.every((id) => subjectIds.includes(id))).toBe(true);
    expect(CURRICULUM_SUBJECTS.map(({ label }) => label)).toEqual(expect.arrayContaining([
      'Literacy, Language, and Communication',
      'GMRC',
      'Reading and Literacy',
      'EPP/TLE',
      'Values Education',
      'Music & Arts',
      'Physical Education & Health',
    ]));
  });

  it('normalizes grade aliases and only retains unique known subject IDs', () => {
    expect(normalizeCurriculumGrade(' Kindergarten ')).toBe('Kinder');
    expect(normalizeCurriculumGrade('grade 4')).toBe('Grade 4');
    expect(normalizeCurriculumSubjectIds(['math', 'math', 'unknown'])).toEqual(['math']);
    expect(normalizeCurriculumSubjectIds('math')).toEqual([]);
  });

  it('creates stable IDs and recognizes subjects added to the shared pool', () => {
    const addedSubject = curriculumSubjectIdFromLabel('  Digital Citizenship  ');
    expect(addedSubject).toEqual({ id: 'subjectDigitalCitizenship', label: 'Digital Citizenship' });
    expect(isCustomCurriculumSubjectId(addedSubject.id)).toBe(true);
    expect(isCustomCurriculumSubjectId('math')).toBe(false);
    expect(isCustomCurriculumSubjectId('')).toBe(false);
    const pool = normalizeCurriculumSubjectPool([addedSubject]);
    expect(pool).toContainEqual(addedSubject);
    expect(normalizeCurriculumSubjectIds([addedSubject.id], pool)).toEqual([addedSubject.id]);
    expect(curriculumSubjectIdsForGrade({
      Kinder: { configured: true, subjectIds: [addedSubject.id] },
    }, 'Kinder', false, pool)).toEqual([addedSubject.id]);
    expect(curriculumSubjectIdFromLabel('---')).toBeNull();
  });

  it('fails closed for unconfigured grades and preserves the non-Firestore legacy fields', () => {
    expect(curriculumSubjectIdsForGrade({}, 'Grade 1')).toEqual([]);
    expect(curriculumSubjectIdsForGrade({
      'Grade 1': { configured: false, subjectIds: ['math'] },
      'Grade 2': { configured: true, subjectIds: ['math', 'unknown'] },
    }, 'Grade 1')).toEqual([]);
    expect(curriculumSubjectIdsForGrade({
      'Grade 2': { configured: true, subjectIds: ['math', 'unknown'] },
    }, 'Grade 2')).toEqual(['math']);
    expect(curriculumSubjectIdsForGrade({}, 'Grade 1', true)).toEqual([...LEGACY_CURRICULUM_SUBJECT_IDS]);
  });

  it('returns only each grade level’s independently assigned subjects', () => {
    const assignments = {
      'Grade 5': { configured: true, subjectIds: ['filipino', 'english', 'math'] },
      'Grade 6': { configured: true, subjectIds: ['filipino', 'math', 'science', 'musicAndArts', 'physicalEducationAndHealth'] },
    };

    expect(curriculumSubjectIdsForGrade(assignments, 'Grade 5')).toEqual(['filipino', 'english', 'math']);
    expect(curriculumSubjectIdsForGrade(assignments, 'Grade 6')).toEqual(['filipino', 'math', 'science', 'musicAndArts', 'physicalEducationAndHealth']);
  });

  it('provides the secondary pool with stable grade IDs and both MAPEH components', () => {
    const subjects = defaultCurriculumSubjects('JHS');
    expect(subjects.map(subject => subject.label)).toEqual([
      'English', 'Filipino', 'Mathematics', 'Science', 'Araling Panlipunan', 'Values Education',
      'Technology and Livelihood Education (TLE)', 'Music & Arts', 'Physical Education & Health',
    ]);
    expect(subjects.map(subject => subject.id)).toContain('math');
    expect(subjects.map(subject => subject.id)).not.toContain('mapeh');
    const pool = normalizeCurriculumSubjectPool([{ id: 'subjectResearch', label: 'Research' }], subjects);
    expect(pool).toHaveLength(subjects.length + 1);
    expect(pool.some(subject => subject.id === 'motherTongue')).toBe(false);
    expect(normalizeCurriculumSubjectIds(['music', 'arts', 'pe', 'health'], pool))
      .toEqual(['musicAndArts', 'physicalEducationAndHealth']);
  });

  it('retains a saved subject when the central school type changes', () => {
    const pool = normalizeCurriculumSubjectPool([
      { id: 'motherTongue', label: 'Mother Tongue' },
      { id: 'subjectRobotics', label: 'Robotics' },
    ], defaultCurriculumSubjects('JHS'));
    expect(pool).toContainEqual({ id: 'motherTongue', label: 'Mother Tongue' });
    expect(pool).toContainEqual({ id: 'subjectRobotics', label: 'Robotics' });
    expect(isCustomCurriculumSubjectId('motherTongue')).toBe(false);
    expect(() => defaultCurriculumSubjects('IS')).toThrow('supported school type');
  });
});
