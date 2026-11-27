export interface LearnerFieldDefinition {
  id: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'boolean';
  required: boolean; active: boolean; options: string[]; builtin?: boolean;
}
export interface ProgramDefinition { id: string; label: string; active: boolean; legacyField?: string; color?: string; builtin?: boolean }
export interface ImportTemplate {
  id: string; name: string; mappings: Record<string, string>; dateOrder: 'mdy' | 'dmy'; headerRows: number;
}
export interface ReportTemplate {
  id: string; name: string; fields: string[];
  filters: { gradeLevel?: string; section?: string; program?: string }; groupBy: string;
}
export interface SchoolStructureConfig {
  version: 1; revision: number; learnerFields: LearnerFieldDefinition[]; programs: ProgramDefinition[];
  importTemplates: ImportTemplate[]; reportTemplates: ReportTemplate[];
}
export const BUILTIN_PROGRAMS: ProgramDefinition[] = [
  { id: '4ps', label: '4Ps', legacyField: 'is4Ps', active: true, builtin: true },
  { id: 'ip', label: 'IP', legacyField: 'isIP', active: true, builtin: true },
  { id: 'sned', label: 'SNED', legacyField: 'isSNED', active: true, builtin: true },
  { id: 'aral', label: 'ARAL', legacyField: 'isARAL', active: true, builtin: true },
  { id: 'muslim', label: 'Muslim', legacyField: 'isMuslim', active: true, builtin: true },
];
export function defaultSchoolStructureConfig(): SchoolStructureConfig {
  return { version: 1, revision: 0, learnerFields: [], programs: BUILTIN_PROGRAMS.map(p => ({ ...p })), importTemplates: [], reportTemplates: [] };
}
const safeId = (id: unknown) => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) && !['constructor', 'prototype', '__proto__'].includes(id);
const label = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 120;
function unique(items: { id: string }[], name: string) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error(`${name} IDs must be unique.`);
}
/** Reject malformed settings rather than losing definitions during an edit. */
export function validateSchoolStructureConfig(value: SchoolStructureConfig): SchoolStructureConfig {
  if (!value || value.version !== 1 || !Number.isInteger(value.revision) || value.revision < 0) throw new Error('Unsupported school configuration version.');
  for (const key of ['learnerFields', 'programs', 'importTemplates', 'reportTemplates'] as const) {
    if (!Array.isArray(value[key]) || value[key].length > 100) throw new Error(`${key} supports at most 100 definitions.`);
    unique(value[key], key);
  }
  for (const field of value.learnerFields) {
    if (!safeId(field.id) || !/^custom_[a-z0-9_]+$/.test(field.id) || !label(field.label)
      || !['text', 'number', 'date', 'select', 'boolean'].includes(field.type)
      || typeof field.active !== 'boolean' || typeof field.required !== 'boolean'
      || !Array.isArray(field.options) || field.options.length > 100 || field.options.some(option => !label(option))
      || new Set(field.options).size !== field.options.length || (field.type === 'select' && !field.options.length)) throw new Error('Check the custom field ID, label, type and choices.');
  }
  if (value.learnerFields.some(field => !/^custom_[a-z0-9_]+$/.test(field.id))) throw new Error('Built-in learner fields cannot be changed in school structure.');
  for (const program of value.programs) {
    const builtin = BUILTIN_PROGRAMS.find(item => item.id === program.id);
    if (!safeId(program.id) || !label(program.label) || typeof program.active !== 'boolean'
      || (program.color !== undefined && !/^#[0-9a-f]{6}$/i.test(program.color))
      || (builtin ? program.legacyField !== builtin.legacyField : !!program.legacyField)) throw new Error('Check program IDs, labels and built-in field assignments.');
  }
  if (BUILTIN_PROGRAMS.some(program => !value.programs.some(item => item.id === program.id))) throw new Error('Built-in programs must be retained; deactivate them to hide new tagging.');
  for (const template of value.importTemplates) {
    if (!safeId(template.id) || !label(template.name) || !['mdy', 'dmy'].includes(template.dateOrder)
      || !Number.isInteger(template.headerRows) || template.headerRows < 0 || template.headerRows > 5
      || !template.mappings || typeof template.mappings !== 'object' || Array.isArray(template.mappings)
      || Object.keys(template.mappings).length > 256
      || Object.entries(template.mappings).some(([key, target]) => key.length > 500 || typeof target !== 'string' || target.length > 120)) throw new Error('Invalid import template.');
  }
  for (const template of value.reportTemplates) {
    if (!safeId(template.id) || !label(template.name) || !Array.isArray(template.fields) || !template.fields.length || template.fields.length > 100
      || template.fields.some(field => typeof field !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.-]{0,100}$/.test(field))
      || !template.filters || typeof template.filters !== 'object' || Array.isArray(template.filters)
      || Object.keys(template.filters).some(key => !['gradeLevel', 'section', 'program'].includes(key))
      || Object.values(template.filters).some(filter => typeof filter !== 'string' || filter.length > 120)
      || typeof template.groupBy !== 'string' || template.groupBy.length > 100) throw new Error('Invalid report template.');
  }
  if (JSON.stringify(value).length > 500000) throw new Error('School configuration is too large. Remove unused templates.');
  return value;
}

export function learnerProgramMatches(learner: Record<string, any>, program: ProgramDefinition): boolean {
  return program.legacyField ? learner[program.legacyField] === true : Array.isArray(learner.programTags) && learner.programTags.includes(program.id);
}
