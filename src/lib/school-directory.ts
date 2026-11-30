import { normalizeSchoolType, type SchoolType } from '../../shared/school-type.mjs';
import type { RegisteredSchool } from './school-registry';

/** Public directory filters group schools by the levels they offer, so one school may match several. */
export type SchoolLevelFilter = 'all' | 'elementary' | 'junior-high' | 'senior-high';
type SchoolLevel = Exclude<SchoolLevelFilter, 'all'>;

export const SCHOOL_LEVEL_FILTERS: ReadonlyArray<{ id: SchoolLevelFilter; label: string }> = Object.freeze([
  { id: 'all', label: 'All schools' },
  { id: 'elementary', label: 'Elementary' },
  { id: 'junior-high', label: 'Junior High' },
  { id: 'senior-high', label: 'Senior High' },
]);

const LEVELS_BY_TYPE: Readonly<Record<SchoolType, readonly SchoolLevel[]>> = Object.freeze({
  ES: ['elementary'],
  JHS: ['junior-high'],
  JHS_SHS: ['junior-high', 'senior-high'],
  SHS: ['senior-high'],
});

const SHORT_TYPE_LABELS: Readonly<Record<SchoolType, string>> = Object.freeze({
  ES: 'Elementary · K–6',
  JHS: 'Junior High · 7–10',
  JHS_SHS: 'Junior & Senior High · 7–12',
  SHS: 'Senior High · 11–12',
});

/** Untagged schools are elementary; unknown tags match no level rather than a guessed one. */
export function schoolLevels(school: Pick<RegisteredSchool, 'schoolType'>): readonly SchoolLevel[] {
  const type = normalizeSchoolType(school.schoolType);
  return type ? LEVELS_BY_TYPE[type] : [];
}

export function schoolTypeBadge(school: Pick<RegisteredSchool, 'schoolType'>): string {
  const type = normalizeSchoolType(school.schoolType);
  return type ? SHORT_TYPE_LABELS[type] : 'School';
}

export function normalizeSearchText(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The school's own workspace name, or '' when it is missing or only repeats the school name. */
export function schoolProjectName(school: Pick<RegisteredSchool, 'name' | 'projectName'>): string {
  const projectName = typeof school.projectName === 'string' ? school.projectName.trim() : '';
  return projectName && normalizeSearchText(projectName) !== normalizeSearchText(school.name) ? projectName : '';
}

function searchableText(school: RegisteredSchool): string {
  return normalizeSearchText([school.name, schoolProjectName(school), school.nickname, school.id, school.schoolInfo?.id,
    school.schoolInfo?.district, school.schoolInfo?.divisionOffice, school.schoolInfo?.region]
    .filter(value => value != null).join(' '));
}

function matchesLevel(school: RegisteredSchool, level: SchoolLevelFilter): boolean {
  return level === 'all' || schoolLevels(school).includes(level);
}

function byName(left: RegisteredSchool, right: RegisteredSchool): number {
  return left.name.localeCompare(right.name, undefined, { sensitivity: 'base', numeric: true });
}

/** Enabled schools matching every query word, with exact and prefix school or project name matches first, then A–Z. */
export function searchSchools(schools: readonly RegisteredSchool[], query: string): RegisteredSchool[] {
  const search = normalizeSearchText(query);
  const words = search.split(/\s+/).filter(Boolean);
  const rank = (school: RegisteredSchool) => {
    if (!search) return 0;
    const names = [school.name, schoolProjectName(school)].filter(Boolean).map(normalizeSearchText);
    return names.includes(search) ? 0 : names.some(name => name.startsWith(search)) ? 1 : 2;
  };
  return schools
    .filter(school => school.enabled === true)
    .filter(school => { const text = searchableText(school); return words.every(word => text.includes(word)); })
    .sort((left, right) => rank(left) - rank(right) || byName(left, right));
}

export interface SchoolDirectoryResult {
  schools: RegisteredSchool[];
  counts: Record<SchoolLevelFilter, number>;
}

/** Counts follow the search query so each filter shows how many results it would display. */
export function filterSchoolDirectory(schools: readonly RegisteredSchool[], query: string, level: SchoolLevelFilter): SchoolDirectoryResult {
  const searched = searchSchools(schools, query);
  const counts = Object.fromEntries(SCHOOL_LEVEL_FILTERS.map(filter => [
    filter.id, searched.filter(school => matchesLevel(school, filter.id)).length,
  ])) as Record<SchoolLevelFilter, number>;
  return { schools: searched.filter(school => matchesLevel(school, level)), counts };
}
