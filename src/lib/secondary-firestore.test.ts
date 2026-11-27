import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => {
  const documents = new Map<string, Record<string, any>>();
  function doc(path: string): any {
    return {
      path, id: path.split('/').at(-1),
      collection: (name: string) => collection(`${path}/${name}`),
      get: async () => ({ exists: documents.has(path), data: () => documents.get(path), ref: doc(path) }),
      set: async (data: Record<string, any>, options?: { merge?: boolean }) => {
        documents.set(path, { ...(options?.merge ? documents.get(path) : {}), ...data });
      },
    };
  }
  function collection(path: string): any {
    return {
      doc: (id: string) => doc(`${path}/${id}`),
      get: async () => ({ docs: [...documents.entries()]
        .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
        .map(([key, value]) => ({ id: key.split('/').at(-1), data: () => value, ref: doc(key) })) }),
    };
  }
  return { documents, db: { collection } };
});
vi.mock('./school-registry', () => ({
  getActiveSchool: () => ({ id: 'junior-high', name: 'Junior High School', nickname: 'JHS', schoolType: 'JHS', firebaseConfig: {} }),
  getStoredSchool: () => null,
}));
vi.mock('./firebase', () => ({
  db: store.db, parentDb: store.db, auth: { currentUser: { uid: 'admin' } },
  getUserCreationAuth: vi.fn(), userCreationAuth: {},
}));
vi.mock('./auth', () => ({ displayNameFromEmail: (email: string) => email }));
vi.mock('./learner-list', () => ({ PROGRAM_FIELD_MAP: {} }));
vi.mock('./sheets-api', () => ({ LPSApi: {} }));

const year = '2026-2027';
const gradePath = `schoolYears/${year}/grades`;
const learnerPath = `schoolYears/${year}/learners`;

beforeEach(async () => {
  vi.resetModules();
  store.documents.clear();
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal('firebase', { firestore: { FieldValue: { serverTimestamp: () => 'timestamp' } } });
  const { setAppUserProfile } = await import('./app-config');
  setAppUserProfile({ uid: 'admin', role: 'Developer' });
});

describe('junior high Firestore workflows', () => {
  it('saves and reloads Grade 7 subjects and grading settings while rejecting unsupported grades', async () => {
    const api = await import('./firestore-api');
    await api.fsSaveGradeSubjectAssignment(year, 'Grade 7', ['english', 'math', 'tle', 'musicAndArts', 'physicalEducationAndHealth']);
    const curriculum = await api.fsGetGradeSubjectAssignments(year);
    expect(curriculum.grades['Grade 7']).toEqual({
      configured: true, subjectIds: ['english', 'math', 'tle', 'musicAndArts', 'physicalEducationAndHealth'],
    });
    expect(curriculum.subjects.some(subject => subject.id === 'motherTongue')).toBe(false);
    await api.fsSetGradeLevelGradingConfiguration(year, 'Grade 7', { gradingType: 'letter', finalGradeMode: 'manual' });
    expect((await api.fsGetGradeLevelGradingConfigurations(year)).gradeLevels.grade7)
      .toMatchObject({ gradeLevel: 'Grade 7', gradingType: 'letter', finalGradeMode: 'manual' });
    await expect(api.fsSaveGradeSubjectAssignment(year, 'Grade 6', ['math'])).rejects.toThrow('supported grade');
    await expect(api.fsSetGradeLevelGradingConfiguration(year, 'Grade 11', { gradingType: 'numerical' })).rejects.toThrow('valid grade');
    await expect(api.fsSaveSection({ schoolYear: year, gradeLevel: 'Kinder', section: 'A' })).rejects.toThrow('supported by this school');
  });

  it('includes Grades 7–10 in enrollment and reporting totals in numeric order', async () => {
    for (const grade of [7, 10, 8]) {
      store.documents.set(`${gradePath}/grade${grade}`, { gradeLevel: `Grade ${grade}` });
      store.documents.set(`${gradePath}/grade${grade}/sections/a`, { gradeLevel: `Grade ${grade}`, section: 'A' });
      store.documents.set(`${learnerPath}/${grade}`, { firstName: `Learner ${grade}`, gradeLevel: `Grade ${grade}`, section: 'A', gender: 'Female', bosyPhilIRI: 'Independent', bosyRMA: 'Developing' });
    }
    const api = await import('./firestore-api');
    const enrollment = await api.fsGetEnrollmentData(year);
    expect(enrollment.gradeTotals.map(row => row.gradeLevel)).toEqual(['Grade 7', 'Grade 8', 'Grade 10']);
    expect(enrollment.grandTotal.total).toBe(3);
    const report = await api.fsGetReportsData(year);
    expect(report.breakdown.map(row => row.gradeLevel)).toEqual(['Grade 7', 'Grade 8', 'Grade 10']);
    expect(report.readingProfiles).toHaveLength(3);
    expect(report.mathProfiles).toHaveLength(3);
    expect((await api.fsGetCardPrintingPreferences()).gradeTemplates)
      .toEqual({ grade7: 'sf9', grade8: 'sf9', grade9: 'sf9', grade10: 'sf9' });
  });

  it('preserves historical subject grades during a partial edit after the school is tagged JHS', async () => {
    const historical = { esp: '88', epp: '89', motherTongue: '90', language: '91', music: '92', arts: '93', pe: '94', health: '95', mapeh: '93' };
    store.documents.set(`${learnerPath}/123`, { learnerId: '123', gradeLevel: 'Grade 7', ...historical });
    const api = await import('./firestore-api');
    await api.fsUpdateLearner(year, '123', { learnerId: '123', gradeLevel: 'Grade 7', english: '85' });
    expect(store.documents.get(`${learnerPath}/123`)).toMatchObject({ ...historical, english: '85' });
  });

  it('uses Phil-IRI for secondary profiles and excludes stale CRLA values from report coverage', async () => {
    store.documents.set(`${learnerPath}/123`, { gradeLevel: 'Grade 7', bosyCRLA: 'Grade Ready' });
    store.documents.set(`${learnerPath}/456`, { gradeLevel: 'Grade 8', bosyCRLA: 'Developing', bosyPhilIRI: 'Independent' });
    const api = await import('./firestore-api');
    const profiles = await api.fsGetReadingProfiles(year);
    expect(profiles.map(row => [row.reference, row.bosy])).toEqual([['Phil-IRI', ''], ['Phil-IRI', 'Independent']]);
    expect((await api.fsGetReportsData(year)).readingProfiles).toEqual([{ label: 'Grade 8', value: 1 }]);
  });
});
