import { describe, expect, it } from 'vitest';
import { progressionResetFields, resetForSucceedingYear } from './learner-progression';

const source = {
  learnerId: '123456789012', firstName: 'Ana', lastName: 'Cruz', guardian: 'Parent', contact: '0917',
  is4Ps: true, isSNED: false, programTags: ['program_bus'], extra: { busRoute: 'North' },
  bosyHeight: '120', bosyWeight: '22', bosyNutritionalStatus: 'Normal', eosyNutritionalStatus: 'Wasted',
  bosyCRLA: 'Grade Ready', mosyPhilIRI: 'Instructional', eosyRMA: 'Low Emerging',
  english: '90', mapeh: '88', customSubject: '87',
  gradesByTerm: { quarter1: { english: '90', customSubject: '87' } },
  teacherComments: ['Good', 'Better', 'Best'], attendance: { daysPresent: { Aug: '20' } },
};

describe('resetForSucceedingYear', () => {
  it('clears nutritional status, reading, math and grades profiles, attendance and comments', () => {
    expect(resetForSucceedingYear(source)).toMatchObject({
      bosyHeight: '', bosyWeight: '', bosyNutritionalStatus: '', eosyNutritionalStatus: '',
      bosyCRLA: '', mosyPhilIRI: '', eosyRMA: '',
      english: '', mapeh: '', customSubject: '', gradesByTerm: '',
      teacherComments: '', attendance: {},
    });
  });

  it('keeps identity, contact, program tags and additional fields', () => {
    expect(resetForSucceedingYear(source)).toMatchObject({
      learnerId: '123456789012', firstName: 'Ana', lastName: 'Cruz', guardian: 'Parent', contact: '0917',
      is4Ps: true, isSNED: false, programTags: ['program_bus'], extra: { busRoute: 'North' },
    });
  });

  it('never changes the source record', () => {
    const before = JSON.stringify(source);
    resetForSucceedingYear(source);
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe('progressionResetFields', () => {
  it('includes custom subjects found in the term grades so the form never offers to copy them', () => {
    const fields = progressionResetFields(source);
    expect(fields.has('customSubject')).toBe(true);
    expect(fields.has('bosyNutritionalStatus')).toBe(true);
    expect(fields.has('guardian')).toBe(false);
    expect(fields.has('programTags')).toBe(false);
  });
});
