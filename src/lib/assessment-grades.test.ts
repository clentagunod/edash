import { describe, expect, it } from 'vitest';
import { assessmentGrades, readingInstrumentForGrade } from './assessment-grades';

describe('assessment grade coverage', () => {
  it('uses Phil-IRI throughout junior and senior high and retains CRLA for the lower elementary grades', () => {
    for (const grade of [1, 2, 3]) expect(readingInstrumentForGrade(`Grade ${grade}`)).toBe('CRLA');
    for (let grade = 4; grade <= 12; grade++) expect(readingInstrumentForGrade(`Grade ${grade}`)).toBe('Phil-IRI');
    expect(readingInstrumentForGrade('Kinder')).toBeNull();
    expect(readingInstrumentForGrade('Grade 13')).toBeNull();
  });

  it('keeps secondary assessment choices within the school grade coverage', () => {
    const grades = ['Grade 7', 'Grade 8', 'Grade 9', 'Grade 10'];
    expect(assessmentGrades(grades, 'CRLA')).toEqual([]);
    expect(assessmentGrades(grades, 'Phil-IRI')).toEqual(grades);
    expect(assessmentGrades(grades, 'RMA')).toEqual(grades);
    expect(assessmentGrades(['Kinder', 'Grade 1', 'Grade 12'], 'RMA')).toEqual(['Grade 1', 'Grade 12']);
  });
});
