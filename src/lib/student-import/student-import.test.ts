import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseStudentFile } from './parser';
import { inspectStudentColumns, normalizeBirthDate, scanStudentTable } from './normalize';
import type { LearnerFieldDefinition, ProgramDefinition } from '../school-structure-config';
import { matchHeader, normalizeGrade } from './schema';
import { studentTemplate } from './download';
import { type Cell, type ImportOptions, type Table } from './types';

const options: ImportOptions = {
  schoolYear: '2026-2027', gradeLevel: 'Grade 6', section: 'POMELO', dateOrder: 'mdy', headerRows: 0,
  sections: [{ gradeLevel: 'Grade 6', section: 'POMELO' }], today: '2026-10-26',
};
const table = (rows: Cell[][]): Table => ({ name: 'Students', rows, merges: [], errors: [], date1904: false });
const textBuffer = (text: string) => new TextEncoder().encode(text).buffer;
const simpleRows: Cell[][] = [['LRN', 'Name', 'Sex (M/F)', 'Birth date'], ['123456789012', 'DELA CRUZ, JUAN, SANTOS', 'M', '06/15/2014']];

describe('school-configured import mapping', () => {
  const learnerFields: LearnerFieldDefinition[] = [
    { id: 'custom_transport', label: 'Transport', type: 'select', options: ['Bus', 'Walk'], active: true, required: true },
    { id: 'custom_distance', label: 'Distance', type: 'number', options: [], active: true, required: false },
  ];
  const programs: ProgramDefinition[] = [{ id: 'program_scholarship', label: 'Scholarship', active: true }];

  it('discovers unfamiliar headers and maps identity plus custom fields without retaining ignored columns', () => {
    const input = table([['Reference', 'Given', 'Family', 'Travel', 'Unused'], ['123456789012', 'Juan', 'Cruz', 'walk', 'discard']]);
    expect(inspectStudentColumns(input).map(column => column.label)).toEqual(['Reference', 'Given', 'Family', 'Travel', 'Unused']);
    const scan = scanStudentTable(input, { ...options, learnerFields, columnMappings: { Reference: 'learnerId', Given: 'firstName', Family: 'lastName', Travel: 'extra.custom_transport', Unused: '' } });
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ learnerId: '123456789012', firstName: 'Juan', extra: { custom_transport: 'Walk' } });
    expect(scan.students[0]).not.toHaveProperty('Unused');
  });

  it('validates custom field choices, numbers and required values', () => {
    const input = table([['LRN', 'Name', 'Transport', 'Distance'], ['123456789012', 'Cruz, Juan', 'Car', 'far'], ['123456789013', 'Cruz, Ana', '', 2]]);
    const scan = scanStudentTable(input, { ...options, learnerFields });
    expect(scan.students).toEqual([]);
    expect(scan.errors.map(error => error.message).join(' ')).toContain('Expected Bus, Walk');
    expect(scan.errors.map(error => error.message).join(' ')).toContain('Expected a finite number');
    expect(scan.errors.map(error => error.message).join(' ')).toContain('Transport is required');
  });

  it('supports explicit program decisions and round-trips configured nested fields through normalized JSON', () => {
    const scan = scanStudentTable(table([['LRN', 'Name', 'Transport', 'Scholarship'], ['123456789012', 'Cruz, Juan', 'Bus', 'Yes']]), { ...options, learnerFields, programs });
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ extra: { custom_transport: 'Bus' }, programTags: ['program_scholarship'], programTagUpdates: { program_scholarship: true } });
    const parsed = parseStudentFile(textBuffer(JSON.stringify(scan.students)));
    const roundTrip = scanStudentTable(parsed.tables[0], { ...options, learnerFields, programs });
    expect(roundTrip.errors).toEqual([]);
    expect(roundTrip.students[0].extra).toEqual({ custom_transport: 'Bus' });
    expect(roundTrip.students[0].programTags).toEqual(['program_scholarship']);
  });

  it('rejects arbitrary destinations and keeps duplicate field protection for manual mappings', () => {
    const input = table([['LRN', 'Name', 'Private'], ['123456789012', 'Cruz, Juan', 'secret']]);
    expect(() => scanStudentTable(input, { ...options, columnMappings: { Private: '__studentImportId' } })).toThrow('Unsupported destination');
    const scan = scanStudentTable(input, { ...options, columnMappings: { Private: 'learnerId' } });
    expect(scan.errors.some(error => error.message.includes('More than one column'))).toBe(true);
  });
});

describe('student import label detection and normalization', () => {
  it.each(['Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'])('imports learners into configured secondary placement %s', grade => {
    const scan = scanStudentTable(table(simpleRows), { ...options, gradeLevel: grade, sections: [{ gradeLevel: grade, section: options.section }] });
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].gradeLevel).toBe(grade);
  });

  it('recognizes secondary grade aliases and rejects unsupported grade numbers', () => {
    expect(normalizeGrade('G10')).toBe('Grade 10');
    expect(normalizeGrade(12)).toBe('Grade 12');
    expect(normalizeGrade('Grade 13')).toBe('');
    expect(studentTemplate(options.schoolYear, '', '', 'JHS')[0].gradeLevel).toBe('Grade 7');
    expect(studentTemplate(options.schoolYear, '', '', 'SHS')[0].gradeLevel).toBe('Grade 11');
  });

  it('finds the header after a title and flattens SF1 merged parent/child headers', () => {
    const input = table([
      ['School Form 1'], [], [], [],
      ['LRN', null, 'NAME (Last Name, First Name, Middle Name)', null, 'Sex (M/F)', 'BIRTH DATE (mm/dd/yyyy)', 'ADDRESS', null, 'GUARDIAN (if Not Parent)', null, 'Contact Number of Parent or Guardian'],
      [null, null, null, null, null, null, 'Street', 'Barangay', 'Name', 'Relationship', null],
      ['123456789012', null, 'DELA CRUZ, JUAN, SANTOS', null, 'M', '06/15/2014', 'Ignored street', 'Ignored village', 'MARIA DELA CRUZ', 'Mother', '9123456789'],
      [null, null, 'TOTAL MALE'],
    ]);
    input.merges = [
      { s: { r: 4, c: 0 }, e: { r: 5, c: 1 } },
      { s: { r: 4, c: 2 }, e: { r: 5, c: 3 } },
      { s: { r: 4, c: 4 }, e: { r: 5, c: 4 } },
      { s: { r: 4, c: 5 }, e: { r: 5, c: 5 } },
      { s: { r: 4, c: 6 }, e: { r: 4, c: 7 } },
      { s: { r: 4, c: 8 }, e: { r: 4, c: 9 } },
      { s: { r: 4, c: 10 }, e: { r: 5, c: 10 } },
    ];
    const scan = scanStudentTable(input, options);
    expect(scan.errors).toEqual([]);
    expect(scan.headerRow).toBe(5);
    expect(scan.headerEnd).toBe(6);
    expect(scan.students[0]).toMatchObject({
      learnerId: '123456789012', firstName: 'Juan', middleName: 'Santos', lastName: 'Dela Cruz',
      gender: 'Male', birthDate: '2014-06-15', age: 12, guardian: 'Maria Dela Cruz', contact: '09123456789',
      gradeLevel: 'Grade 6', section: 'POMELO',
    });
    expect(scan.ignored).toContain('ADDRESS / Barangay');
    expect(scan.skippedRows).toBe(1);
  });

  it('does not confuse parent names, religion, or mother tongue language with student fields', () => {
    expect(matchHeader("Father's Name (Last Name, First Name, Middle Name)")).toBe('guardian');
    expect(matchHeader('Religion')).toBeUndefined();
    expect(matchHeader('MOTHER TONGUE (Grade 1 to 3 Only)')).toBeUndefined();
    expect(matchHeader('Student LRN')).toBe('learnerId');
  });

  it.each([
    'Guardian', 'Guardian name', 'Parent', 'Parent name', 'NAME OF GUARDIAN', 'Name of Parent',
    'Guardian full name', 'Full name of parent', 'Parent / Guardian', 'Parent or Guardian Name',
    'Name of Parent/Guardian', 'Guardian / Parent Name', "Parent's Name", 'Guardian’s Name',
    'parent_name', '  pArEnT   nAmE  ', 'Legal guardian name', 'Guardian Name (Last, First)',
  ])('imports %s as the learner guardian name', label => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', label],
      ['123456789012', 'Cruz, Juan', '  MARIA   CRUZ  '],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.mappings).toContainEqual({ column: 2, label: label.trim().replace(/\s+/g, ' '), field: 'guardian' });
    expect(scan.students[0]).toMatchObject({ firstName: 'Juan', lastName: 'Cruz', guardian: 'Maria Cruz' });
  });

  it.each([['Parent', 'Name'], ['Guardian', 'Full Name']])('imports merged %s / %s headings with their parent context', (parent, child) => {
    const input = table([
      ['LRN', 'Name', parent, null],
      [null, null, child, 'Relationship'],
      ['123456789012', 'Cruz, Juan', 'MARIA CRUZ', 'Mother'],
    ]);
    input.merges = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 0, c: 3 } },
    ];
    const scan = scanStudentTable(input, options);
    expect(scan.errors).toEqual([]);
    expect(scan.headerEnd).toBe(2);
    expect(scan.mappings).toContainEqual({ column: 2, label: `${parent} / ${child}`, field: 'guardian' });
    expect(scan.ignored).toContain(`${parent} / Relationship`);
    expect(scan.students[0]).toMatchObject({ firstName: 'Juan', guardian: 'Maria Cruz' });
  });

  it.each([
    'Guardian relationship', 'Relationship to guardian', 'Guardian address', 'Parent address',
    'Guardian contact number', 'Parent phone number', 'Contact number of parent or guardian',
    'Student name', 'Learner name', "Mother's Name", "Mother's Maiden Name", "Father's contact number",
    'Father relationship', 'Father address',
  ])('does not treat %s as a guardian name column', label => {
    expect(matchHeader(label)).not.toBe('guardian');
  });

  it('uses the father name when there is no guardian column and ignores the mother name', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', "Father's Name", "Mother's Name"],
      ['123456789012', 'Cruz, Juan', 'PEDRO CRUZ', 'MARIA CRUZ'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.ignored).toContain("Mother's Name");
    expect(scan.students[0]).toMatchObject({ firstName: 'Juan', lastName: 'Cruz', guardian: 'Pedro Cruz' });
    expect(scan.students[0]).not.toHaveProperty('fatherName');
  });

  it.each([
    'Father', 'Father Name', "Father's Name", 'Father’s Full Name', 'Name of Father',
    'Full Name of Father', "Parents Father's Name", 'Parent Father Name',
  ])('imports %s as a fallback guardian source', label => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', label],
      ['123456789012', 'Cruz, Juan', 'PEDRO CRUZ'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.mappings).toContainEqual({ column: 2, label, field: 'guardian', guardianSource: 'father' });
    expect(scan.students[0]).toMatchObject({ firstName: 'Juan', lastName: 'Cruz', guardian: 'Pedro Cruz' });
    expect(scan.students[0]).not.toHaveProperty('fatherName');
  });

  it.each(['before', 'after'])('keeps an explicit guardian when the father column appears %s it', order => {
    const source = order === 'before'
      ? [["Father's Name", 'Guardian'], ['PEDRO CRUZ', 'LINA REYES']]
      : [['Guardian', "Father's Name"], ['LINA REYES', 'PEDRO CRUZ']];
    const scan = scanStudentTable(table([
      ['LRN', 'Name', ...source[0]],
      ['123456789012', 'Cruz, Juan', ...source[1]],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].guardian).toBe('Lina Reyes');
  });

  it.each(['', '   ', null, 'N/A', 'None', 'not available', '-'])('uses the father name for unavailable guardian value %s', guardian => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'Guardian', "Father's Name"],
      ['123456789012', 'Cruz, Juan', guardian, 'PEDRO CRUZ'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].guardian).toBe('Pedro Cruz');
  });

  it.each(['', null, 'N/A'])('keeps N/A when both guardian and father name are unavailable (%s)', father => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'Guardian', "Father's Name"],
      ['123456789012', 'Cruz, Juan', 'N/A', father],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].guardian).toBe('N/A');
  });

  it('validates father spreadsheet errors only when the fallback is used', () => {
    const input = table([
      ['LRN', 'Name', "Father's Name", 'Guardian'],
      ['123456789012', 'Cruz, Juan', '#VALUE!', 'LINA REYES'],
    ]);
    input.errors = [{ row: 2, column: 2, message: 'Spreadsheet error at C2.' }];
    const explicitGuardian = scanStudentTable(input, options);
    expect(explicitGuardian.errors).toEqual([]);
    expect(explicitGuardian.students[0].guardian).toBe('Lina Reyes');
    input.rows[1][3] = '';
    const fatherFallback = scanStudentTable(input, options);
    expect(fatherFallback.students).toEqual([]);
    expect(fatherFallback.errors).toContainEqual({ row: 2, message: "Father's Name: Spreadsheet error at C2." });
  });

  it('blocks duplicate father-name aliases instead of choosing a fallback silently', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', "Father's Name", 'Name of Father'],
      ['123456789012', 'Cruz, Juan', 'PEDRO CRUZ', 'MARIO CRUZ'],
    ]), options);
    expect(scan.errors).toContainEqual(expect.objectContaining({ message: expect.stringContaining('More than one column maps to') }));
  });

  it('blocks conflicting guardian aliases instead of choosing a parent silently', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'Guardian', 'Parent name'],
      ['123456789012', 'Cruz, Juan', 'MARIA CRUZ', 'PEDRO CRUZ'],
    ]), options);
    expect(scan.errors).toContainEqual(expect.objectContaining({ message: expect.stringContaining('More than one column maps to guardian') }));
  });

  it('excludes SF1 totals, the remarks legend, and signatures after the student table', () => {
    const scan = scanStudentTable(table([
      ...simpleRows,
      [1, '<=== TOTAL MALE'],
      [1, '<=== COMBINED'],
      ['List and Code of Indicators under REMARKS column'],
      ['Indicator', 'Required Information'],
      ['Transferred out', 'Signature from a separate table'],
      ['Generated on: Monday, October 26, 2026'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students).toHaveLength(1);
    expect(scan.skippedRows).toBe(6);
  });

  it('normalizes program booleans, age, enums and contacts without keeping unknown fields', () => {
    const scan = scanStudentTable(table([
      ['Learner ID', 'First name', 'Last name', 'DOB', 'age', '4Ps', 'IP (Ethnic Group)', 'BOSY RMA', 'Phone', 'Unknown'],
      ['012345678901', '  JUAN  ', 'DELA CRUZ', '2014-06-15', 10, 'Yes', 'Named group', 'nearly proficient', '+63 912-345-6789', 'Discard me'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ learnerId: '012345678901', age: 12, is4Ps: true, isIP: true, bosyRMA: 'Nearly-Proficient', contact: '09123456789' });
    expect(scan.students[0]).not.toHaveProperty('Unknown');
    expect(scan.warnings.some(issue => issue.message.includes('Age recalculated'))).toBe(true);
  });

  it('blocks duplicate labels rather than silently choosing one', () => {
    const scan = scanStudentTable(table([['LRN', 'Student ID', 'First name', 'Last name'], ['123456789012', '123456789012', 'Juan', 'Cruz']]), options);
    expect(scan.errors[0].message).toContain('More than one column');
  });

  it.each(['CPP', ' cPp ', 'CPP (household ID)', 'CPP [household ID]'])('detects %s as a 4Ps membership column', label => {
    expect(matchHeader(label)).toBe('is4Ps');
    const scan = scanStudentTable(table([
      ['LRN', 'Name', label], ['123456789012', 'Cruz, Juan', 'HH-12345'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.mappings).toContainEqual(expect.objectContaining({ field: 'is4Ps', column: 2 }));
    expect(scan.students[0].is4Ps).toBe(true);
  });

  it.each(['HH-12345', '✓', 'Yes', 'No', 'N/A', 12345, 0, false])('marks a nonempty CPP value %s as 4Ps', value => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'CPP'], ['123456789012', 'Cruz, Juan', value],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].is4Ps).toBe(true);
  });

  it.each(['', '   ', null])('omits blank CPP values %s to preserve existing tagging in update mode', value => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'CPP'], ['123456789012', 'Cruz, Juan', value],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).not.toHaveProperty('is4Ps');
  });

  it('keeps explicit 4Ps yes/no validation and rejects ambiguous CPP/4Ps columns', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', '4Ps'],
      ['123456789012', 'Cruz, Juan', 'No'],
      ['111111111111', 'Cruz, Ana', 'HH-12345'],
    ]), options);
    expect(scan.students[0].is4Ps).toBe(false);
    expect(scan.errors).toContainEqual(expect.objectContaining({ row: 3, message: expect.stringContaining('yes/no') }));
    const ambiguous = scanStudentTable(table([
      ['LRN', 'Name', '4Ps', 'CPP'], ['123456789012', 'Cruz, Juan', 'No', 'HH-12345'],
    ]), options);
    expect(ambiguous.errors[0].message).toContain('More than one column maps to is4Ps');
  });

  it('retains spreadsheet error validation for CPP cells', () => {
    const input = table([['LRN', 'Name', 'CPP'], ['123456789012', 'Cruz, Juan', '#VALUE!']]);
    input.errors = [{ row: 2, column: 2, message: 'Spreadsheet error at C2.' }];
    const scan = scanStudentTable(input, options);
    expect(scan.students).toEqual([]);
    expect(scan.errors).toContainEqual({ row: 2, message: 'CPP: Spreadsheet error at C2.' });
  });

  it('reports invalid and missing LRNs, names, dates and duplicate LRNs by source row', () => {
    const scan = scanStudentTable(table([
      ...simpleRows,
      ['123456789012', 'Cruz, Juan', 'F', '02/31/2014'],
      ['', 'Cruz, Maria', 'F', '06/15/2014'],
      ['111111111111', 'Ambiguous Name', 'M', '06/15/2014'],
    ]), options);
    expect(scan.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ row: 3, message: expect.stringContaining('Invalid calendar date') }),
      expect.objectContaining({ row: 3, message: expect.stringContaining('Duplicate LRN') }),
      expect.objectContaining({ row: 4, message: expect.stringContaining('12-digit LRN') }),
      expect.objectContaining({ row: 5, message: expect.stringContaining('Full name needs') }),
    ]));
  });

  it('omits blank optional values and requires a configured grade/section', () => {
    expect(() => scanStudentTable(table(simpleRows), { ...options, section: '' })).toThrow('Select a grade and section');
    expect(() => scanStudentTable(table(simpleRows), { ...options, gradeLevel: 'Grade 5' })).toThrow('Select a grade and section');
    const valid = scanStudentTable(table(simpleRows), options);
    expect(valid.students[0]).toMatchObject({ guardian: 'N/A', contact: 'N/A' });
    expect(valid.students[0]).not.toHaveProperty('is4Ps');
  });

  it.each([
    ['', null], ['  ', '\t'], ['n / a', 'n/a'], ['NA', 'None'], ['not available', '—'],
  ])('normalizes unavailable guardian/contact values %s / %s to N/A', (guardian, contact) => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'Guardian', 'Contact number'],
      ['123456789012', 'Cruz, Juan', guardian, contact],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ guardian: 'N/A', contact: 'N/A' });
  });

  it('fills each missing contact detail independently and retains provided values', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'Name', 'Guardian', 'Contact number'],
      ['123456789012', 'Cruz, Juan', 'MARIA CRUZ', ''],
      ['111111111111', 'Cruz, Ana', null, '09123456789'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ guardian: 'Maria Cruz', contact: 'N/A' });
    expect(scan.students[1]).toMatchObject({ guardian: 'N/A', contact: '09123456789' });
  });

  it('round-trips generated N/A placeholders through JSON without validation errors', () => {
    const scan = scanStudentTable(table(simpleRows), options);
    const parsed = parseStudentFile(textBuffer(JSON.stringify(scan.students)));
    const reimport = scanStudentTable(parsed.tables[0], options);
    expect(reimport.errors).toEqual([]);
    expect(reimport.students[0]).toMatchObject({ guardian: 'N/A', contact: 'N/A' });
  });

  it('still rejects invalid nonempty contact numbers', () => {
    const scan = scanStudentTable(table([['LRN', 'Name', 'Contact'], ['123456789012', 'Cruz, Juan', 'invalid phone']]), options);
    expect(scan.errors.some(issue => issue.message.includes('phone number'))).toBe(true);
  });

  it('rejects a mismatched school year and future birthdate', () => {
    const scan = scanStudentTable(table([['LRN', 'Name', 'School year', 'DOB'], ['123456789012', 'Cruz, Juan', '2025-2026', '2030-01-01']]), options);
    expect(scan.errors.some(issue => issue.message.includes('differs from selected target'))).toBe(true);
    expect(scan.errors.some(issue => issue.message.includes('future'))).toBe(true);
  });

  it('blocks mapped spreadsheet errors, but ignores errors in discarded columns', () => {
    const input = table([...simpleRows.map(row => [...row, 'ignored'])]);
    input.errors = [{ row: 2, column: 4, message: 'Ignored Excel error' }];
    expect(scanStudentTable(input, options).errors).toEqual([]);
    input.errors.push({ row: 2, column: 3, message: 'Formula has no saved value' });
    expect(scanStudentTable(input, options).errors[0].message).toContain('Formula has no saved value');
  });

  it('rejects datasets with no labels or no learner identity labels', () => {
    expect(() => scanStudentTable(table(simpleRows.slice(1)), options)).toThrow('No LRN');
    expect(() => scanStudentTable(table([['LRN', 'Unrelated'], ['123456789012', 'value']]), options)).toThrow('learner name labels');
  });

  it('skips an isolated LRN label in introductory notes', () => {
    expect(scanStudentTable(table([['LRN'], [], ...simpleRows]), options).headerRow).toBe(3);
  });

  it('assigns the selected school-structure placement instead of the file grade and section', () => {
    const scan = scanStudentTable(table([['LRN', 'First name', 'Last name', 'Grade', 'Section'], ['123456789012', 'Juan', 'Cruz', '5', 'mango']]), {
      ...options, sections: [...options.sections, { gradeLevel: 'Grade 5', section: 'MANGO' }],
    });
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ gradeLevel: 'Grade 6', section: 'POMELO' });
    expect(scan.ignored).toEqual(expect.arrayContaining(['Grade', 'Section']));
    expect(scan.mappings.some(mapping => ['gradeLevel', 'section'].includes(mapping.field))).toBe(false);
  });

  it('ignores invalid or duplicate placement columns and their spreadsheet errors', () => {
    const input = table([
      ['LRN', 'Name', 'Grade', 'Grade level', 'Section'],
      ['123456789012', 'Cruz, Juan', 'Unconfigured grade', 'invalid', 'Unknown section'],
    ]);
    input.errors = [{ row: 2, column: 2, message: 'Spreadsheet placement error' }];
    const scan = scanStudentTable(input, options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ gradeLevel: 'Grade 6', section: 'POMELO' });
  });
});

describe('date formats', () => {
  it.each([
    ['06/15/2014', 'mdy', '2014-06-15'], ['15/06/2014', 'dmy', '2014-06-15'],
    ['2014-06-15', 'mdy', '2014-06-15'], ['15 Jun 2014', 'mdy', '2014-06-15'],
    ['June 15, 2014', 'mdy', '2014-06-15'], [41805, 'mdy', '2014-06-15'],
    ['2024-02-29', 'mdy', '2024-02-29'],
  ])('normalizes %s', (value, order, expected) => {
    expect(normalizeBirthDate(value, order as 'mdy' | 'dmy')).toBe(expected);
  });
  it('respects the Excel 1904 epoch', () => expect(normalizeBirthDate(41805 - 1462, 'mdy', true)).toBe('2014-06-15'));
  it.each(['02/29/2023', '31/06/2014', '06/15/14', 'not a date', 'Junk 15, 2014', 60])('rejects invalid date %s', value => {
    expect(() => normalizeBirthDate(value, 'mdy')).toThrow();
  });
});

describe('file content parsing', () => {
  it('imports the father fallback from an SF1 workbook with merged parent and guardian headings', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['School Form 1'],
      ['LRN', 'NAME (Last Name, First Name, Middle Name)', 'PARENTS', null, 'GUARDIAN (if Not Parent)', null],
      [null, null, "Father's Name (Last Name, First Name, Middle Name)", "Mother's Maiden Name", 'Name', 'Relationship'],
      ['123456789012', 'CRUZ, JUAN', 'CRUZ, PEDRO', 'SANTOS, MARIA', null, null],
      ['123456789013', 'CRUZ, ANA', 'CRUZ, MARIO', 'SANTOS, MARIA', 'LINA REYES', 'Aunt'],
      ['123456789014', 'CRUZ, BEN', 'CRUZ, ROBERTO', 'SANTOS, MARIA', 'N/A', null],
    ]);
    sheet['!merges'] = [
      { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
      { s: { r: 1, c: 1 }, e: { r: 2, c: 1 } },
      { s: { r: 1, c: 2 }, e: { r: 1, c: 3 } },
      { s: { r: 1, c: 4 }, e: { r: 1, c: 5 } },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'SF1');
    const parsed = parseStudentFile(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }));
    const scan = scanStudentTable(parsed.tables[0], options);
    expect(scan.errors).toEqual([]);
    expect([scan.headerRow, scan.headerEnd]).toEqual([2, 3]);
    expect(scan.students.map(student => [student.firstName, student.guardian])).toEqual([
      ['Juan', 'Cruz, Pedro'], ['Ana', 'Lina Reyes'], ['Ben', 'Cruz, Roberto'],
    ]);
    expect(scan.mappings).toContainEqual(expect.objectContaining({ column: 2, field: 'guardian', guardianSource: 'father' }));
    expect(scan.ignored).toEqual(expect.arrayContaining(["PARENTS / Mother's Maiden Name", 'GUARDIAN (if Not Parent) / Relationship']));
    for (const student of scan.students) {
      expect(student).not.toHaveProperty('fatherName');
      expect(student).not.toHaveProperty('motherName');
      expect(student).not.toHaveProperty('guardianSource');
    }
  });

  it.each([
    ['CSV', 'LRN,First name,Last name,Parent\n123456789012,Juan,Cruz,MARIA CRUZ'],
    ['JSON', JSON.stringify([{ LRN: '123456789012', 'First name': 'Juan', 'Last name': 'Cruz', 'Name of Guardian': 'MARIA CRUZ' }])],
  ])('imports guardian aliases from %s file contents', (_format, contents) => {
    const parsed = parseStudentFile(textBuffer(contents));
    const scan = scanStudentTable(parsed.tables[0], options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0]).toMatchObject({ learnerId: '123456789012', firstName: 'Juan', guardian: 'Maria Cruz' });
  });

  it.each([',', ';', '\t', '|'])('reads delimited data using %s separators', delimiter => {
    const parsed = parseStudentFile(textBuffer(`LRN${delimiter}First name${delimiter}Last name\n012345678901${delimiter}Juan${delimiter}Cruz`));
    expect(scanStudentTable(parsed.tables[0], options).students[0]).toMatchObject({ learnerId: '012345678901', firstName: 'Juan' });
  });

  it('round-trips the downloadable JSON template', () => {
    const students = studentTemplate(options.schoolYear, options.gradeLevel, options.section);
    const parsed = parseStudentFile(textBuffer(JSON.stringify({ schoolId: 'school-a', students })));
    expect(parsed.schoolId).toBe('school-a');
    const scan = scanStudentTable(parsed.tables[0], options);
    expect(scan.errors).toEqual([]);
    const { anecdotalRecords, ...requiredAndProvidedFields } = students[0];
    expect(anecdotalRecords).toBe('');
    expect(scan.students[0]).toMatchObject(requiredAndProvidedFields);
    // Blank optional values stay omitted so merge imports preserve existing records.
    expect(scan.students[0].anecdotalRecords).toBeUndefined();
  });

  it('recognizes Anecdotal Records and preserves multi-line saved information', () => {
    const scan = scanStudentTable(table([
      ['LRN', 'First name', 'Last name', 'Anecdotal Records'],
      ['123456789012', 'Juan', 'Cruz', 'Verified observation.\nFollow-up completed.'],
    ]), options);
    expect(scan.errors).toEqual([]);
    expect(scan.students[0].anecdotalRecords).toBe('Verified observation.\nFollow-up completed.');
  });

  it('accepts JSON Lines and header/data matrices', () => {
    expect(parseStudentFile(textBuffer('{"LRN":"123456789012","Name":"Cruz, Juan"}\n{"LRN":"111111111111","Name":"Cruz, Maria"}')).tables[0].rows.length).toBe(3);
    expect(scanStudentTable(parseStudentFile(textBuffer(JSON.stringify(simpleRows))).tables[0], options).errors).toEqual([]);
  });

  it.each(['xls', 'xlsx', 'ods', 'xml', 'html'])('reads %s by content without a filename', bookType => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(simpleRows), 'Students');
    const buffer = XLSX.write(workbook, { type: 'array', bookType: bookType as XLSX.BookType });
    expect(scanStudentTable(parseStudentFile(buffer).tables[0], options).errors).toEqual([]);
  });

  it('keeps worksheets separate', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(simpleRows), 'First');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(simpleRows), 'Second');
    expect(parseStudentFile(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })).tables.map(sheet => sheet.name)).toEqual(['First', 'Second']);
  });

  it('rejects malformed JSON, nested student values, full tenant backups, and empty files', () => {
    expect(() => parseStudentFile(textBuffer('{bad}'))).toThrow('Invalid JSON');
    expect(() => parseStudentFile(textBuffer('{"format":"edash-tenant-firestore-backup"}'))).toThrow('tenant backup');
    expect(() => parseStudentFile(new ArrayBuffer(0))).toThrow('empty');
    const parsed = parseStudentFile(textBuffer('[{"LRN":"123456789012","First name":{"nested":"Juan"},"Last name":"Cruz"}]'));
    expect(scanStudentTable(parsed.tables[0], options).errors.some(error => error.message.includes('scalar value'))).toBe(true);
  });
});
