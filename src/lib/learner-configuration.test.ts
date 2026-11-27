import { describe, expect, it, vi } from 'vitest';
import { configuredExtraValue, hasProgramTag, mergeProgramTags } from './learner-configuration';
import { analyzeDataQuality, rolloverLearner } from '../../functions/school-operations-core.mjs';
import { defaultSchoolStructureConfig } from './school-structure-config';
import type { LearnerFieldDefinition } from './school-structure-config';

const field = (type: LearnerFieldDefinition['type'], required = false): LearnerFieldDefinition => ({
  id: 'custom_transport', label: 'Transport', type, required, active: true, options: ['Bus', 'Walk'],
});

describe('configured learner values', () => {
  it('preserves zero and false as entered values and trims text', () => {
    expect(configuredExtraValue(field('number', true), '0')).toBe(0);
    expect(configuredExtraValue(field('boolean', true), 'false')).toBe(false);
    expect(configuredExtraValue(field('text'), '  Bus  ')).toBe('Bus');
  });
  it('validates required values, numeric values, calendar dates and configured options', () => {
    expect(() => configuredExtraValue(field('text', true), ' ')).toThrow('required');
    expect(() => configuredExtraValue(field('number'), 'Infinity')).toThrow('number');
    expect(() => configuredExtraValue(field('date'), '2026-02-30')).toThrow('valid date');
    expect(() => configuredExtraValue(field('select'), 'Taxi')).toThrow('configured option');
    expect(configuredExtraValue(field('date'), '2028-02-29')).toBe('2028-02-29');
  });
  it('keeps retired and unknown memberships while replacing editable selections', () => {
    const definitions = [
      { id: 'program_bus', label: 'Bus riders', active: true },
      { id: 'program_retired', label: 'Retired program', active: false },
    ];
    expect(mergeProgramTags(['program_bus', 'program_retired', 'program_legacy'], definitions, []))
      .toEqual(['program_retired', 'program_legacy']);
    expect(mergeProgramTags([], definitions, ['program_bus', 'program_unknown']))
      .toEqual(['program_bus']);
  });
  it('filters custom memberships without treating unrecognized filters as all learners', () => {
    const learner = { programTags: ['program_bus'], is4Ps: true };
    expect(hasProgramTag(learner, 'program_bus')).toBe(true);
    expect(hasProgramTag(learner, 'program_missing')).toBe(false);
    expect(hasProgramTag(learner, '4Ps', { '4Ps': 'is4Ps' })).toBe(true);
  });
  it('flags custom calendar dates that JavaScript would otherwise roll into another month', () => {
    const config = defaultSchoolStructureConfig();
    config.learnerFields = [field('date')];
    const issues = analyzeDataQuality([{ learnerId: '123456789012', firstName: 'Ana', lastName: 'Cruz', gradeLevel: 'Grade 1', section: 'A', guardian: 'Guardian', contact: '09123456789', extra: { custom_transport: '2026-02-30' } }], [{ gradeLevel: 'Grade 1', section: 'A' }], config);
    expect(issues).toEqual([expect.objectContaining({ code: 'invalid-field' })]);
  });
  it('recomputes rollover ages without copying a stale source-year age', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-25T12:00:00Z'));
    try {
      expect(rolloverLearner({ learnerId: '123456789012', firstName: 'Ana', lastName: 'Cruz', birthDate: '2018-12-01', age: 99, eosyStatus: 'Promoted', gradeLevel: 'Grade 1', section: 'A' }, [{ gradeLevel: 'Grade 2', section: 'B' }], '2027-2028').age).toBe(7);
    } finally { vi.useRealTimers(); }
  });
});
