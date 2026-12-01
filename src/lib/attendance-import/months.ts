import { isAttendanceCount } from '../attendance';

export const ATTENDANCE_MONTHS = [
  ['Jan', 'January'], ['Feb', 'February'], ['Mar', 'March'], ['Apr', 'April'],
  ['May', 'May'], ['Jun', 'June'], ['Jul', 'July'], ['Aug', 'August'],
  ['Sep', 'September'], ['Oct', 'October'], ['Nov', 'November'], ['Dec', 'December'],
] as const;
export const ATTENDANCE_COUNT_ROWS = ['classDays', 'daysPresent', 'daysAbsent'] as const;
type Counts = { classDays: string; daysPresent: string; daysAbsent: string };
export const attendanceObject = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};

export function canonicalAttendanceMonth(value: unknown): string {
  const key = String(value ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (key === 'sept') return 'Sep';
  return ATTENDANCE_MONTHS.find(([abbreviation, name]) => key === abbreviation.toLowerCase() || key === name.toLowerCase())?.[0] || '';
}

const TEMPLATE_SHEET = /\b(?:template|blank|sample|instructions?|guidelines?)\b/i;

/** The one month a worksheet name refers to ("NOVEMBER", "SF2 Sept"), or '' when none or several. */
function worksheetMonth(name: string): string {
  const months = new Set((name.match(/[a-z]+/gi) || []).map(canonicalAttendanceMonth).filter(Boolean));
  return months.size === 1 ? [...months][0] : '';
}

/**
 * The worksheet to preselect. SF2 workbooks often keep one sheet per month plus
 * a blank "Template"; prefer the sheet named for the chosen month, otherwise the
 * first sheet that is not a template.
 */
export function preferredSf2Worksheet(names: readonly string[], month: string): number {
  const named = month === 'auto' ? -1 : names.findIndex(name => worksheetMonth(name) === month);
  if (named >= 0) return named;
  return Math.max(0, names.findIndex(name => !TEMPLATE_SHEET.test(name)));
}

/** All aliases are reviewed so a hidden conflicting legacy value cannot be overwritten silently. */
export function attendanceMonthValues(attendance: unknown, month: string): Record<keyof Counts, string[]> {
  const source = attendanceObject(attendance);
  return Object.fromEntries(ATTENDANCE_COUNT_ROWS.map(row => [row,
    Object.entries(attendanceObject(source[row])).filter(([key]) => canonicalAttendanceMonth(key) === month).map(([, value]) => String(value ?? '').trim()),
  ])) as Record<keyof Counts, string[]>;
}

export function equivalentAttendanceCount(previous: string, next: string): boolean {
  return isAttendanceCount(previous) && isAttendanceCount(next) && Number(previous) === Number(next);
}

export function attendanceMonthNeedsReplacement(attendance: unknown, month: string, counts: Counts): boolean {
  const previous = attendanceMonthValues(attendance, month);
  return ATTENDANCE_COUNT_ROWS.some(row => previous[row].some(value => value !== '' && !equivalentAttendanceCount(value, counts[row])));
}
