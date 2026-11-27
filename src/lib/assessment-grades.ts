/** Assessment eligibility follows the learner's grade, including secondary levels. */
export function assessmentGradeNumber(value: unknown): number | null {
  const match = String(value ?? '').trim().match(/^(?:grade\s*)?(\d+)$/i);
  const grade = match ? Number(match[1]) : NaN;
  return Number.isInteger(grade) && grade >= 1 && grade <= 12 ? grade : null;
}

export function readingInstrumentForGrade(value: unknown): 'CRLA' | 'Phil-IRI' | null {
  const grade = assessmentGradeNumber(value);
  return grade === null ? null : grade <= 3 ? 'CRLA' : 'Phil-IRI';
}

export function assessmentGrades(grades: readonly string[], instrument: 'CRLA' | 'Phil-IRI' | 'RMA'): string[] {
  return grades.filter(grade => instrument === 'RMA'
    ? assessmentGradeNumber(grade) !== null
    : readingInstrumentForGrade(grade) === instrument);
}
