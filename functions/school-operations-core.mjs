import { schoolGradeLevels } from '../shared/school-type.mjs';

export const REPORT_FIELDS = {
  learnerId: 'LRN', name: 'Learner name', firstName: 'First name', middleName: 'Middle name', lastName: 'Last name',
  birthDate: 'Birthdate', age: 'Age', gender: 'Gender', gradeLevel: 'Grade level', section: 'Section',
  guardian: 'Guardian', contact: 'Contact', enrollmentStatus: 'Enrollment status', eosyStatus: 'EOSY status',
  is4Ps: '4Ps', isIP: 'IP', isSNED: 'SNED', isARAL: 'ARAL', isMuslim: 'Muslim',
};
const CORE_LEARNER_FIELDS = ['learnerId', 'firstName', 'middleName', 'lastName', 'suffix', 'birthDate', 'age', 'gender', 'gradeLevel', 'section', 'guardian', 'contact'];
const displayName = learner => [learner.firstName, learner.middleName, learner.lastName, learner.suffix].filter(Boolean).join(' ');
export function matchesProgram(learner, program) {
  return program?.legacyField ? learner[program.legacyField] === true : Array.isArray(learner.programTags) && learner.programTags.includes(program?.id);
}
export function reportColumns(config) {
  return { ...REPORT_FIELDS, ...Object.fromEntries(config.learnerFields.map(f => [`extra.${f.id}`, f.label])), ...Object.fromEntries(config.programs.map(p => [`program.${p.id}`, p.label])) };
}
function fieldValue(learner, field, config) {
  if (field === 'name') return displayName(learner);
  if (field.startsWith('extra.')) return learner.extra?.[field.slice(6)] ?? '';
  if (field.startsWith('program.')) return matchesProgram(learner, config.programs.find(p => p.id === field.slice(8)));
  return learner[field] ?? '';
}
export function buildLearnerReport(learners, template, config) {
  const columns = reportColumns(config);
  if (!Array.isArray(template.fields) || !template.fields.length || template.fields.some(field => !Object.hasOwn(columns, field))) throw new Error('Choose valid report fields.');
  if (template.groupBy && !Object.hasOwn(columns, template.groupBy)) throw new Error('Choose a valid grouping field.');
  const headers = template.groupBy ? [columns[template.groupBy], 'Count'] : template.fields.map(field => columns[field]);
  if (new Set(headers).size !== headers.length) throw new Error('Report column labels must be distinct. Select one column for each label or rename the custom field.');
  const filters = template.filters || {};
  const program = filters.program ? config.programs.find(p => p.id === filters.program || p.legacyField === filters.program || p.label === filters.program) : null;
  if (filters.program && !program) throw new Error('Choose a configured program filter.');
  const selected = learners.filter(learner => (!filters.gradeLevel || learner.gradeLevel === filters.gradeLevel)
    && (!filters.section || learner.section === filters.section) && (!program || matchesProgram(learner, program)));
  if (template.groupBy) {
    const groups = new Map();
    for (const learner of selected) { const key = String(fieldValue(learner, template.groupBy, config)); groups.set(key, (groups.get(key) || 0) + 1); }
    return { headers, rows: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => [key, count]) };
  }
  return { headers, rows: selected.map(learner => template.fields.map(field => fieldValue(learner, field, config))) };
}
export function reportCsv(report) {
  const cell = value => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [report.headers, ...report.rows].map(row => row.map(cell).join(',')).join('\r\n');
}
export function analyzeDataQuality(learners, sections, config) {
  const issues = [], names = new Map();
  for (const learner of learners) {
    const add = (code, message, severity = 'review') => issues.push({ learnerId: String(learner.learnerId || ''), name: displayName(learner), code, message, severity });
    if (!/^\d{12}$/.test(String(learner.learnerId || ''))) add('invalid-lrn', 'LRN must contain 12 digits.');
    if (!String(learner.firstName || '').trim() || !String(learner.lastName || '').trim()) add('missing-name', 'First and last name are required.');
    if (!sections.some(s => s.gradeLevel === learner.gradeLevel && s.section === learner.section)) add('placement', 'Grade and section are not configured for this year.');
    if (!learner.guardian || /^(n\/?a|none)$/i.test(String(learner.guardian).trim())) add('missing-guardian', 'Guardian details need completion.');
    if (!learner.contact || /^(n\/?a|none)$/i.test(String(learner.contact).trim())) add('missing-contact', 'Contact details need completion.');
    for (const key of ['middleName', 'suffix', 'gender', 'birthDate']) if (learner[key] == null || String(learner[key]).trim() === '') add(`blank-${key}`, `${REPORT_FIELDS[key] || key} is blank.`, 'inclusive');
    if (learner.birthDate) {
      const date = new Date(`${learner.birthDate}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(learner.birthDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== learner.birthDate || date.getTime() > Date.now()) add('birthdate', 'Birthdate is invalid or in the future.');
      const key = `${displayName(learner).toLowerCase().replace(/\s+/g, ' ').trim()}|${learner.birthDate}`;
      if (names.has(key)) add('possible-duplicate', `Same name and birthdate as LRN ${names.get(key)}. Review before changing either record.`);
      else names.set(key, learner.learnerId);
    }
    for (const field of config.learnerFields.filter(f => f.active)) {
      const value = learner.extra?.[field.id];
      const empty = value == null || value === '';
      if (empty && field.required) add('required-field', `${field.label} is required.`);
      if (!empty && ((field.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value)))
        || (field.type === 'boolean' && typeof value !== 'boolean') || (field.type === 'select' && !field.options.includes(value))
        || (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || !Number.isFinite(Date.parse(String(value)))
          || new Date(String(value)).toISOString().slice(0, 10) !== String(value))))) add('invalid-field', `${field.label} has an invalid value.`);
    }
    const profiles = ['bosyCRLA','mosyCRLA','eosyCRLA','bosyPhilIRI','mosyPhilIRI','eosyPhilIRI','bosyRMA','mosyRMA','eosyRMA'];
    const missingProfiles = profiles.filter(key => learner[key] == null || learner[key] === '').map(key => key.replace(/^(bosy|mosy|eosy)/, (period, p) => `${p.toUpperCase()} `));
    if (missingProfiles.length) add('missing-profiles', `Profile records missing: ${missingProfiles.join(', ')}.`, 'inclusive');
    const ignored = new Set(['transferType','transferIn','transferOut','transferSchoolId','transferSchool','transferSchoolAddress','transferSchoolZipCode','transferDate','transferReason','transferNotes','documentStatus','documentStatusCustom','documentStatusDates']);
    const blankChecks = CORE_LEARNER_FIELDS.filter(key => !ignored.has(key) && (learner[key] == null || (typeof learner[key] === 'string' && !learner[key].trim())));
    if (blankChecks.length) add('blank-information', `Blank information: ${blankChecks.join(', ')}.`, 'inclusive');
  }
  return issues;
}
/** Carry identity and enrollment only; past assessment/attendance data stays in its year. */
export function rolloverLearner(learner, sections, targetYear, placements = {}, schoolType = 'ES') {
  const grades = schoolGradeLevels(schoolType);
  if (learner.transferOut || ['TRANSFERRED_OUT', 'DROPPED_OUT'].includes(learner.enrollmentStatus)) return null;
  const retained = learner.eosyStatus === 'Retained';
  if (!retained && learner.eosyStatus !== 'Promoted') return null;
  const index = grades.indexOf(learner.gradeLevel);
  if (index < 0 || (!retained && index === grades.length - 1)) return null;
  const grade = retained ? learner.gradeLevel : grades[index + 1];
  const choices = sections.filter(section => section.gradeLevel === grade);
  const selected = retained ? '' : placements[`${learner.gradeLevel}::${learner.section}`];
  const placement = selected ? choices.find(section => section.section === selected)
    : choices.find(section => section.section === learner.section) || (choices.length === 1 ? choices[0] : null);
  if (!placement) throw new Error(`LRN ${learner.learnerId}: choose a destination section for ${grade} before rolling over learners.`);
  const fields = ['learnerId', 'firstName', 'middleName', 'lastName', 'name', 'suffix', 'birthDate', 'gender', 'guardian', 'contact', 'extra', 'programTags', 'is4Ps', 'isIP', 'isSNED', 'isARAL', 'isMuslim'];
  const result = Object.fromEntries(fields.filter(field => learner[field] !== undefined).map(field => [field, learner[field]]));
  if (learner.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(learner.birthDate)) {
    const birth = new Date(`${learner.birthDate}T00:00:00Z`);
    const today = new Date().toISOString().slice(0, 10);
    const age = +today.slice(0, 4) - +learner.birthDate.slice(0, 4) - (today.slice(5) < learner.birthDate.slice(5) ? 1 : 0);
    if (Number.isFinite(birth.getTime()) && birth.toISOString().slice(0, 10) === learner.birthDate && age >= 0 && age <= 120) result.age = age;
  }
  return { ...result, gradeLevel: grade, section: placement.section, schoolYear: targetYear, enrollmentStatus: 'ACTIVE', eosyStatus: '', progressionSourceSchoolYear: learner.schoolYear || '', progressionType: retained ? 'retention' : 'promotion' };
}
