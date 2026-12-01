import type { LearnerFieldDefinition, ProgramDefinition } from './school-structure-config';

export function configuredExtraValue(field: LearnerFieldDefinition, value: unknown): string | number | boolean {
  const text = String(value ?? '').trim();
  if (!text) {
    if (field.required) throw new Error(`${field.label} is required.`);
    return '';
  }
  if (text.length > 2000) throw new Error(`${field.label} exceeds 2,000 characters.`);
  if (field.type === 'number') {
    const number = Number(text);
    if (!Number.isFinite(number)) throw new Error(`${field.label} must be a number.`);
    return number;
  }
  if (field.type === 'boolean') {
    if (['true', 'yes', '1'].includes(text.toLowerCase())) return true;
    if (['false', 'no', '0'].includes(text.toLowerCase())) return false;
    throw new Error(`${field.label} must be Yes or No.`);
  }
  if (field.type === 'date') {
    const date = new Date(`${text}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
      throw new Error(`${field.label} must be a valid date.`);
    }
  }
  if (field.type === 'select' && !field.options.includes(text)) throw new Error(`Choose a configured option for ${field.label}.`);
  return text;
}

/**
 * Only active school programs have a checkbox in Edit Learner, so only their
 * tags follow the selection. Tags of inactive or removed programs have no
 * checkbox and are kept as saved; they must never be dropped by an edit.
 */
export function mergeProgramTags(original: unknown, definitions: ProgramDefinition[], selected: string[]): string[] {
  const editable = new Set(definitions.filter(program => program.active && !program.legacyField).map(program => program.id));
  return [...new Set([
    ...(Array.isArray(original) ? original.filter(id => typeof id === 'string' && !editable.has(id)) : []),
    ...selected.filter(id => editable.has(id)),
  ])];
}

export function hasProgramTag(learner: Record<string, unknown>, program: string, legacyFields: Record<string, string> = {}): boolean {
  if (!program) return true;
  if (legacyFields[program]) return !!learner[legacyFields[program]];
  return Array.isArray(learner.programTags) && learner.programTags.includes(program);
}
