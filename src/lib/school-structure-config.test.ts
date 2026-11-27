import { describe, expect, it } from 'vitest';
import { defaultSchoolStructureConfig, validateSchoolStructureConfig } from './school-structure-config';
import { analyzeDataQuality, buildLearnerReport, reportCsv, rolloverLearner } from '../../functions/school-operations-core.mjs';

const configuration = () => {
  const config = defaultSchoolStructureConfig();
  config.learnerFields.push({ id: 'custom_transport', label: 'Transport', type: 'select', options: ['Walk', 'Bus'], active: true, required: true });
  config.programs.push({ id: 'reading_club', label: 'Reading club', active: true });
  return config;
};
const learner = { learnerId: '012345678901', firstName: 'Ana', lastName: 'Cruz', gradeLevel: 'Grade 1', section: 'A', guardian: 'Maria Cruz', contact: '09123456789', birthDate: '2018-01-01', extra: { custom_transport: 'Bus' }, programTags: ['reading_club'] };
const sections = [{ gradeLevel: 'Grade 1', section: 'A' }, { gradeLevel: 'Grade 2', section: 'B' }];
describe('tenant school configuration', () => {
  it('supplies independent defaults and retains stable built-in mappings', () => {
    const first = defaultSchoolStructureConfig(); first.programs[0].label = 'Changed';
    expect(defaultSchoolStructureConfig().programs[0].label).toBe('4Ps');
    expect(validateSchoolStructureConfig(configuration())).toMatchObject({ revision: 0, version: 1 });
  });
  it('rejects duplicate and unsafe IDs, invalid options, and reassigned built-ins', () => {
    const config = configuration(); config.programs.push({ ...config.programs[0] });
    expect(() => validateSchoolStructureConfig(config)).toThrow('unique');
    const bad = configuration(); bad.learnerFields[0].id = '__proto__';
    expect(() => validateSchoolStructureConfig(bad)).toThrow('custom field');
    const choices = configuration(); choices.learnerFields[0].options = [];
    expect(() => validateSchoolStructureConfig(choices)).toThrow('choices');
    const builtins = configuration(); builtins.programs[0].legacyField = 'isIP';
    expect(() => validateSchoolStructureConfig(builtins)).toThrow('assignments');
  });
});
describe('quality and reports', () => {
  it('finds missing required custom fields, bad placement and possible duplicates without mutating learners', () => {
    expect(analyzeDataQuality([learner], sections, configuration())).toEqual([]);
    const input = [{ ...learner, extra: {}, section: 'Unknown' }, { ...learner, learnerId: '012345678902' }];
    expect(analyzeDataQuality(input, sections, configuration()).map(issue => issue.code)).toEqual(expect.arrayContaining(['required-field', 'placement', 'possible-duplicate']));
    expect(input[0].extra).toEqual({});
  });
  it('uses configured fields and program filters for detail and grouped reports', () => {
    const template = { fields: ['learnerId', 'extra.custom_transport', 'program.reading_club'], filters: { program: 'reading_club' }, groupBy: '' };
    expect(buildLearnerReport([learner, { ...learner, programTags: [] }], template, configuration())).toEqual({ headers: ['LRN', 'Transport', 'Reading club'], rows: [['012345678901', 'Bus', true]] });
    expect(buildLearnerReport([learner, learner], { ...template, groupBy: 'section' }, configuration())).toEqual({ headers: ['Section', 'Count'], rows: [['A', 2]] });
    expect(() => buildLearnerReport([learner], { ...template, fields: ['__proto__'] }, configuration())).toThrow('valid report');
  });
  it('escapes spreadsheet formulas, embedded quotes and newlines in CSV exports', () => {
    const result = reportCsv({ headers: ['Name', 'Value'], rows: [['=HYPERLINK("bad")', 2], ['Safe\nName', '-formula']] });
    expect(result).toContain('"\'=HYPERLINK(""bad"")"');
    expect(result).toContain('"Safe\nName","\'-formula"');
  });
});
describe('rollover safety', () => {
  it('uses school coverage for junior high completion and senior high transitions', () => {
    const secondarySections = Array.from({ length: 12 }, (_, index) => ({ gradeLevel: `Grade ${index + 1}`, section: 'A' }));
    const source = { ...learner, gradeLevel: 'Grade 7', eosyStatus: 'Promoted' };
    expect(rolloverLearner(source, secondarySections, '2027-2028', {}, 'JHS')).toMatchObject({ gradeLevel: 'Grade 8', section: 'A' });
    expect(rolloverLearner({ ...source, gradeLevel: 'Grade 10' }, secondarySections, '2027-2028', {}, 'JHS')).toBeNull();
    expect(rolloverLearner({ ...source, gradeLevel: 'Grade 10' }, secondarySections, '2027-2028', {}, 'JHS_SHS')).toMatchObject({ gradeLevel: 'Grade 11' });
    expect(rolloverLearner({ ...source, gradeLevel: 'Grade 12' }, secondarySections, '2027-2028', {}, 'SHS')).toBeNull();
    expect(rolloverLearner({ ...source, gradeLevel: 'Grade 10', eosyStatus: 'Retained' }, secondarySections, '2027-2028', {}, 'JHS')).toMatchObject({ gradeLevel: 'Grade 10' });
    expect(rolloverLearner({ ...source, gradeLevel: 'Grade 6' }, secondarySections, '2027-2028', {}, 'JHS')).toBeNull();
  });

  it('promotes finalized learners and resets assessments while carrying identity and custom data', () => {
    const source = { ...learner, schoolYear: '2026-2027', eosyStatus: 'Promoted', math: 99, attendance: { June: 20 } };
    expect(rolloverLearner(source, sections, '2027-2028')).toMatchObject({ gradeLevel: 'Grade 2', section: 'B', extra: learner.extra, programTags: learner.programTags, progressionType: 'promotion', schoolYear: '2027-2028' });
    expect(rolloverLearner(source, sections, '2027-2028')).not.toHaveProperty('math');
    expect(rolloverLearner(source, sections, '2027-2028')).not.toHaveProperty('attendance');
    expect(source.math).toBe(99);
  });
  it('retains grade, skips unfinalized/graduated/archived learners and blocks ambiguous placement', () => {
    expect(rolloverLearner({ ...learner, eosyStatus: 'Retained' }, sections, '2027-2028')).toMatchObject({ gradeLevel: 'Grade 1', section: 'A' });
    expect(rolloverLearner(learner, sections, '2027-2028')).toBeNull();
    expect(rolloverLearner({ ...learner, gradeLevel: 'Grade 6', eosyStatus: 'Promoted' }, sections, '2027-2028')).toBeNull();
    expect(rolloverLearner({ ...learner, eosyStatus: 'Promoted', transferOut: true }, sections, '2027-2028')).toBeNull();
    expect(() => rolloverLearner({ ...learner, eosyStatus: 'Promoted' }, [...sections, { gradeLevel: 'Grade 2', section: 'C' }], '2027-2028')).toThrow('destination section');
    expect(rolloverLearner({ ...learner, eosyStatus: 'Promoted' }, [...sections, { gradeLevel: 'Grade 2', section: 'C' }], '2027-2028', { 'Grade 1::A': 'C' })).toMatchObject({ gradeLevel: 'Grade 2', section: 'C' });
  });
});
