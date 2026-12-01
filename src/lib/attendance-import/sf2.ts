import * as XLSX from 'xlsx';
import { attendanceTotal, isAttendanceCount } from '../attendance';
// Runs inside a Web Worker: import only pure modules. curriculum-subjects pulls
// in app-config, which reads window/localStorage at load and crashes the worker.
import { normalizeCurriculumGrade } from '../curriculum-catalog';
import { formatProfileLearnerName } from '../learner-sorting';
import { normalizeNameSuffix, normalizeStudentName } from '../student-import/names';

export const SF2_MONTHS = [
  ['Jan', 'January'], ['Feb', 'February'], ['Mar', 'March'], ['Apr', 'April'],
  ['May', 'May'], ['Jun', 'June'], ['Jul', 'July'], ['Aug', 'August'],
  ['Sep', 'September'], ['Oct', 'October'], ['Nov', 'November'], ['Dec', 'December'],
].map(([value, label]) => ({ value, label }));

export interface Sf2Sheet {
  name: string;
  rows: unknown[][];
  /** Cell problems; `kind` and `code` let repeated issues be summarized together. */
  errors?: { row: number; column: number; message: string; kind?: 'error' | 'uncalculated'; code?: string }[];
}
export interface Sf2Row {
  rowNumber: number; sourceName: string; learnerId?: string;
  daysPresent: string; daysAbsent: string; classDays: string;
}
export interface Sf2Report {
  month: string; detectedMonth?: string; detectedSchoolYear?: string;
  detectedGrade?: string; detectedSection?: string;
  rows: Sf2Row[]; errors: string[]; warnings: string[];
}
export interface AttendanceTarget {
  learnerId: string; firstName?: unknown; middleName?: unknown; lastName?: unknown;
  suffix?: unknown; name?: unknown; gradeLevel: string; section: string; attendance?: unknown;
  expectedIdentity?: Record<string, unknown>;
}
export interface AttendanceImportEntry extends Sf2Row {
  learnerId: string; name: string; expectedAttendance: unknown;
  expectedIdentity?: Record<string, unknown>;
}
export interface Sf2Review {
  entries: AttendanceImportEntry[]; errors: string[]; warnings: string[];
  unmatchedFile: Sf2Row[]; unmatchedMasterlist: string[];
}
export interface Sf2ScanOptions {
  month: string; schoolYear: string; gradeLevel: string; section: string; schoolId?: string;
}

const text = (value: unknown) => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const key = (value: unknown) => text(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const MAX_ROWS = 20000, MAX_COLUMNS = 256, MAX_SHEETS = 30;

/** Reads cached Excel values. Daily marks and formulas are never executed. */
export function readSf2Workbook(buffer: ArrayBuffer): { sheets: Sf2Sheet[] } {
  if (!buffer.byteLength) throw new Error('The selected Excel file is empty.');
  if (buffer.byteLength > 10 * 1024 * 1024) throw new Error('Maximum SF2 file size is 10 MB.');
  const bytes = new Uint8Array(buffer);
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  if (!zip && !ole) throw new Error('Choose an Excel .xlsx or .xls workbook in School Form 2 format.');
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'array', raw: true, cellFormula: true, cellHTML: false, bookVBA: true, sheetRows: MAX_ROWS + 1 });
  } catch { throw new Error('Unable to read this Excel workbook. Use an unencrypted .xlsx or .xls file.'); }
  if (workbook.vbaraw) throw new Error('Macro-enabled workbooks are not supported. Save a macro-free .xlsx copy.');
  if (!workbook.SheetNames.length || workbook.SheetNames.length > MAX_SHEETS) throw new Error('The workbook must contain 1–30 worksheets.');
  return { sheets: workbook.SheetNames.map(name => {
    const sheet = workbook.Sheets[name];
    const range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1');
    if (range.e.r >= MAX_ROWS || range.e.c >= MAX_COLUMNS) throw new Error(`Worksheet "${name}" exceeds 20,000 rows or 256 columns. Remove unused formatted rows and columns.`);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, range: 0 });
    const errors: NonNullable<Sf2Sheet['errors']> = [];
    for (const address of Object.keys(sheet).filter(value => !value.startsWith('!'))) {
      const cell = sheet[address] as XLSX.CellObject;
      if (cell.t === 'e' || (cell.f && cell.v == null)) {
        const position = XLSX.utils.decode_cell(address);
        const code = cell.t === 'e' && typeof cell.w === 'string' && /^#[A-Z0-9/!?]+$/.test(cell.w) ? cell.w : undefined;
        errors.push(cell.t === 'e'
          ? { row: position.r + 1, column: position.c, kind: 'error', ...(code ? { code } : {}),
            message: `Spreadsheet error${code ? ` ${code}` : ''} at ${address}. Correct the workbook before importing.` }
          : { row: position.r + 1, column: position.c, kind: 'uncalculated',
            message: `Formula at ${address} has no saved result. Recalculate and save the workbook in Excel before importing.` });
      }
    }
    return { name, rows, errors };
  }) };
}

function monthValue(value: unknown): string | undefined {
  const words: string[] = text(value).toLowerCase().match(/[a-z]+/g) || [];
  const found = SF2_MONTHS.filter(month => words.includes(month.label.toLowerCase()) || words.includes(month.value.toLowerCase()) || (month.value === 'Sep' && words.includes('sept')));
  return found.length === 1 ? found[0].value : undefined;
}

function metadata(rows: unknown[][], tableRow: number, matches: (label: string) => boolean, accept: (value: unknown) => boolean): unknown[] {
  const found: unknown[] = [];
  rows.forEach((row, r) => row.forEach((value, c) => {
    if (!matches(key(value))) return;
    if (accept(value)) found.push(value);
    // Standard SF2 uses merged labels with the value to the right. Some school
    // templates place it underneath; inspect both directions before giving up.
    // Never look below into the learner table: a blank Section field would
    // otherwise pick up a day heading such as "W".
    const horizontal = row.slice(c + 1, c + 15).find(accept);
    if (horizontal !== undefined) found.push(horizontal);
    else {
      const vertical = rows.slice(r + 1, Math.min(r + 7, tableRow)).flatMap(next => next.slice(c, c + 3)).find(accept);
      if (vertical !== undefined) found.push(vertical);
    }
  }));
  return found;
}

const absentHeader = (value: unknown) => /^(?:absent|absences|daysabsent|totalabsent|totalabsences|noofabsences|numberofabsences|noofdaysabsent|numberofdaysabsent)$/.test(key(value));
const presentHeader = (value: unknown) => /^(?:present|dayspresent|totalpresent|noofdayspresent|numberofdayspresent)$/.test(key(value));
function nameHeader(value: unknown): boolean {
  // Ignore optional ordering hints, such as "(Last Name, First Name, Middle Name)".
  // Match whole labels so school, adviser and parent names are never learner columns.
  const label = key(text(value).replace(/\(\s*s\s*\)/gi, 's').split(/[:([]/, 1)[0]);
  return /^(?:(?:full)?names?|(?:learners?|students?|pupils?)(?:full)?names?|(?:full)?names?of(?:the)?(?:learners?|students?|pupils?))$/.test(label);
}
const lrnHeader = (value: unknown) => /^(?:lrn|learnerid|learnerreferencenumber)$/.test(key(value));
const summaryLabel = (value: unknown) => /^(?:(?:male|female)(?:total.*)?|combinedtotal.*|totalperday|totallearners|totalnooflearners)$/.test(key(value));
const footerLabel = (value: unknown) => /^(?:combinedtotal|guidelines|summary|preparedby|certifiedcorrect|submittedby)/.test(key(value));
const labelLike = (value: unknown) => /^(?:schoolyear|schoolid|nameofschool|gradelevel|section|reportforthemonthof|reportforthemonth)$/.test(key(value));

export function scanSf2Sheet(sheet: Sf2Sheet, options: Sf2ScanOptions): Sf2Report {
  const report: Sf2Report = { month: '', rows: [], errors: [], warnings: [] };
  if (sheet.rows.length > MAX_ROWS || sheet.rows.some(row => row.length > MAX_COLUMNS)) {
    report.errors.push('This worksheet exceeds the supported SF2 dimensions.'); return report;
  }
  const rows = sheet.rows;
  const candidates = rows.slice(0, 60).map((row, index) => ({ index, absent: row.findIndex(absentHeader), present: row.findIndex(presentHeader) }))
    .filter(value => value.absent >= 0 && value.present >= 0 && value.absent !== value.present);
  const header = candidates[0];
  const title = rows.slice(0, 15).flat().map(text).join(' ');
  if (!/(?:school\s*form\s*2|\bsf\s*2\b)/i.test(title) || !/daily\s+attendance/i.test(title)) report.errors.push('This worksheet is not a School Form 2 Daily Attendance Report.');
  if (!header) { report.errors.push('The SF2 ABSENT and PRESENT total columns could not be found.'); return report; }
  if (candidates.length > 1) report.errors.push('Multiple ABSENT/PRESENT header pairs were found. Keep one SF2 report per worksheet.');
  const upper = rows.slice(0, header.index + 1);
  const nameLabels = upper.flatMap((row, r) => row.flatMap((value, c) => nameHeader(value) && c < Math.min(header.absent, header.present) ? [{ r, c }] : []));
  const name = nameLabels[nameLabels.length - 1];
  if (!name) { report.errors.push('The SF2 learner name column could not be found. Use Name, Learner\'s Name, Student Name, Pupil Name, or Full Name.'); return report; }
  // The closest header row takes precedence over labels in the report metadata.
  if (nameLabels.some(label => label.r === name.r && label.c !== name.c)) {
    report.errors.push('Multiple learner name columns were found. Keep one full-name column in the SF2 table.'); return report;
  }
  const monthLabels = metadata(upper, name.r, label => /^reportforthemonth(?:of)?/.test(label), value => Boolean(monthValue(value)));
  const detectedMonths = [...new Set(monthLabels.map(monthValue).filter(Boolean))];
  if (detectedMonths.length > 1) report.errors.push('The report contains conflicting month labels. Correct the workbook before importing.');
  report.detectedMonth = detectedMonths[0] || monthValue(sheet.name);
  if (options.month === 'auto') {
    report.month = report.detectedMonth || '';
    if (!report.month) report.errors.push('The report month could not be detected. Choose its month manually.');
  } else {
    report.month = SF2_MONTHS.find(month => month.value === options.month)?.value || '';
    if (!report.month) report.errors.push('Choose a valid report month.');
    if (report.detectedMonth && report.detectedMonth !== report.month) report.warnings.push(`The workbook says ${report.detectedMonth}; this import will be saved to ${report.month} as selected.`);
  }
  const yearPattern = /\b(20\d{2})\s*[-/–—]\s*(20\d{2})\b/;
  const years = metadata(upper, name.r, label => label === 'schoolyear', value => yearPattern.test(text(value)))
    .map(value => text(value).match(yearPattern)!.slice(1).join('-'));
  report.detectedSchoolYear = years[0];
  if (years.some(value => value !== options.schoolYear)) report.errors.push(`The workbook school year (${[...new Set(years)].join(', ')}) does not match ${options.schoolYear}.`);
  const grades = metadata(upper, name.r, label => label === 'gradelevel', value => /^(?:(?:grade\s*)?[1-9]|kinder(?:garten)?|kg)$/i.test(text(value)));
  report.detectedGrade = grades.length ? normalizeCurriculumGrade(grades[0]) : undefined;
  if (grades.some(value => normalizeCurriculumGrade(value) !== normalizeCurriculumGrade(options.gradeLevel))) report.errors.push(`The workbook grade (${report.detectedGrade}) does not match ${options.gradeLevel}.`);
  const sections = metadata(upper, name.r, label => label === 'section', value => Boolean(text(value)) && !labelLike(value));
  report.detectedSection = sections.length ? text(sections[0]) : undefined;
  if (sections.some(value => key(value) !== key(options.section))) report.errors.push(`The workbook section (${report.detectedSection}) does not match ${options.section}.`);
  if (options.schoolId) {
    const ids = metadata(upper, name.r, label => label === 'schoolid', value => /^\d{6}$/.test(text(value)));
    if (ids.some(value => text(value) !== options.schoolId)) report.errors.push('The workbook School ID does not match the current school.');
  }
  // SF2 templates often merge the name header across several columns, with the
  // names starting one cell to its right. Stop at the next occupied header cell
  // so compact tables never include LRN, gender, or daily attendance marks.
  const adjacentHeaders = upper.slice(name.r).flatMap(row => row.flatMap((value, c) => c > name.c && text(value) ? [c] : []));
  const nextHeader = Math.min(...adjacentHeaders);
  const nameEnd = nextHeader < Math.min(header.absent, header.present)
    ? nextHeader : Math.min(name.c + 6, header.absent, header.present);
  const lrnColumn = upper.flatMap(row => row.flatMap((value, c) => lrnHeader(value) ? [c] : []))[0];
  const schoolDays = metadata(upper, upper.length, label => /^(?:noofschooldays|numberofschooldays)$/.test(label), value => isAttendanceCount(text(value)) && Number(value) <= 31).map(value => text(value))[0];
  const sourceNames = new Set<string>();
  const cellIssues: NonNullable<Sf2Sheet['errors']> = [];
  let namedRows = 0;
  for (let r = header.index + 1; r < rows.length; r++) {
    const row = rows[r];
    const names = row.slice(name.c, nameEnd).filter(value => typeof value === 'string' && /\p{L}/u.test(value) && text(value));
    if (names.some(footerLabel)) break;
    if (names.some(summaryLabel)) continue;
    const sourceName = text(names[0]);
    const countValues = [row[header.present], row[header.absent]].map(text);
    const rowNumber = r + 1;
    const rowErrors = (sheet.errors || []).filter(issue => issue.row === rowNumber && (issue.column === header.present || issue.column === header.absent || issue.column === lrnColumn || (issue.column >= name.c && issue.column < nameEnd)));
    if (!sourceName && !countValues.some(Boolean) && !rowErrors.length) continue; // Empty numbered template row.
    cellIssues.push(...rowErrors);
    if (!sourceName) {
      if (!rowErrors.some(issue => issue.column >= name.c && issue.column < nameEnd)) report.errors.push(`Row ${rowNumber}: attendance totals have no learner name.`);
      continue;
    }
    namedRows++;
    if (names.length > 1) { report.errors.push(`Row ${rowNumber}: multiple learner names occupy the name columns. Correct this row.`); continue; }
    if (sourceName.length > 250) { report.errors.push(`Row ${rowNumber}: learner name exceeds 250 characters.`); continue; }
    const sourceKey = normalizedName(sourceName);
    if (sourceNames.has(sourceKey)) report.errors.push(`Row ${rowNumber}: duplicate learner name "${sourceName}" in the SF2 file.`);
    sourceNames.add(sourceKey);
    if (!countValues.every(value => value !== '' && isAttendanceCount(value))) {
      countValues.forEach((value, index) => {
        if (isAttendanceCount(value) || rowErrors.some(issue => issue.column === [header.present, header.absent][index])) return;
        const field = ['Present', 'Absent'][index];
        report.errors.push(`Row ${rowNumber} (${sourceName}): ${field} ${value === '' ? 'is blank. Enter a number of days (0 or greater)' : 'must be a non-negative number of days'}.`);
      });
      continue;
    }
    if (rowErrors.length) continue;
    const [daysPresent, daysAbsent] = countValues;
    const classDays = attendanceTotal(countValues);
    if (Number(classDays) > 31) { report.errors.push(`Row ${rowNumber} (${sourceName}): Present + Absent exceeds 31 days.`); continue; }
    if (schoolDays && Number(classDays) > Number(schoolDays)) report.errors.push(`Row ${rowNumber} (${sourceName}): Present + Absent exceeds the report's ${schoolDays} school days.`);
    else if (schoolDays && Number(classDays) !== Number(schoolDays)) report.warnings.push(`Row ${rowNumber} (${sourceName}) totals ${classDays} days; the report declares ${schoolDays} school days.`);
    const learnerId = lrnColumn === undefined ? '' : text(row[lrnColumn]);
    if (learnerId && !/^\d{12}$/.test(learnerId)) report.errors.push(`Row ${rowNumber}: LRN must contain exactly 12 digits.`);
    report.rows.push({ rowNumber, sourceName, ...(learnerId ? { learnerId } : {}), daysPresent, daysAbsent, classDays });
  }
  const columnLabel = (column: number) => column === header.absent ? 'ABSENT' : column === header.present ? 'PRESENT' : column === lrnColumn ? 'LRN' : 'learner name';
  report.errors.push(...summarizeCellIssues(cellIssues, columnLabel));
  if (!report.rows.length) report.errors.push(namedRows
    ? 'No complete learner attendance rows were found in this SF2 worksheet.'
    : 'No learner names were found below the SF2 table header. This worksheet looks like a blank SF2 template. Choose the worksheet for the month you are importing.');
  return report;
}

/** Compresses sorted row numbers into ranges, e.g. "13–62, 64–113". */
function rowRanges(rows: number[]): string {
  const ranges: string[] = [];
  for (let index = 0; index < rows.length;) {
    let end = index;
    while (end + 1 < rows.length && rows[end + 1] === rows[end] + 1) end++;
    ranges.push(end === index ? String(rows[index]) : `${rows[index]}–${rows[end]}`);
    index = end + 1;
  }
  return ranges.length > 6 ? `${ranges.slice(0, 6).join(', ')}, …` : ranges.join(', ');
}

function listLabels(values: string[]): string {
  return values.length < 3 ? values.join(' and ') : `${values.slice(0, -1).join(', ')} and ${values[values.length - 1]}`;
}

/**
 * One message per kind of cell problem. An unfilled template can carry hundreds
 * of identical #REF! cells; listing each one buries the actual instruction.
 */
function summarizeCellIssues(issues: NonNullable<Sf2Sheet['errors']>, columnLabel: (column: number) => string): string[] {
  const groups = new Map<string, NonNullable<Sf2Sheet['errors']>>();
  issues.forEach((issue, index) => {
    const id = issue.kind ? `${issue.kind}:${issue.code || ''}` : `single:${index}`;
    groups.set(id, [...(groups.get(id) || []), issue]);
  });
  return [...groups.values()].map(group => {
    const [first] = group;
    if (group.length === 1) return `Row ${first.row}: ${first.message}`;
    const rows = [...new Set(group.map(issue => issue.row))].sort((a, b) => a - b);
    const columns = [...new Set(group.map(issue => issue.column))].sort((a, b) => a - b)
      .map(column => `${columnLabel(column)} (${XLSX.utils.encode_col(column)})`);
    const where = `${rows.length === 1 ? 'Row' : 'Rows'} ${rowRanges(rows)}`;
    const columnText = `the ${listLabels(columns)} ${columns.length === 1 ? 'column' : 'columns'}`;
    return first.kind === 'error'
      ? `${where}: ${group.length} cells in ${columnText} show ${first.code ? `the spreadsheet error ${first.code}` : 'spreadsheet errors'}. Correct the workbook before importing.`
      : `${where}: ${group.length} formula cells in ${columnText} have no saved result. Recalculate and save the workbook in Excel before importing.`;
  });
}

function normalizedName(value: unknown): string {
  return text(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[.'’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function nameAliases(learner: AttendanceTarget, includeMiddleInitials = true): Set<string> {
  const aliases = new Set<string>();
  const add = (...values: unknown[]) => { const value = normalizedName(values.map(text).filter(Boolean).join(' ')); if (value) aliases.add(value); };
  const structured = Boolean(text(learner.firstName) && text(learner.lastName));
  // Older records may keep JR. in a name field, in the suffix field, or both.
  // Normalize a copy using the SF1 rules without altering the reviewed record.
  const name: Record<string, string> = structured
    ? Object.fromEntries(['firstName', 'middleName', 'lastName', 'suffix'].map(field => [field, text(learner[field])]))
    : { suffix: text(learner.suffix) };
  if (!structured) {
    const fullName = text(learner.name);
    if (fullName.includes(',')) name.name = fullName;
    else name.firstName = fullName; // Retain the order of names without comma anchors.
  }
  try {
    if (!structured && !name.name) {
      const parts = text(name.firstName).split(/\s+/).filter(Boolean);
      const embedded = parts.filter(part => /^(?:jr|jnr|sr|snr)$/.test(normalizedName(part)));
      if (parts.length > embedded.length && embedded.length) {
        const suffixes = new Set([...embedded, name.suffix].map(normalizeNameSuffix).filter(Boolean));
        if (suffixes.size > 1) return aliases;
        name.suffix = [...suffixes][0];
        name.firstName = parts.filter(part => !embedded.includes(part)).join(' ');
      }
    }
    normalizeStudentName(name);
  }
  catch { return aliases; } // Conflicting suffixes cannot identify a learner safely.
  const suffix = text(name.suffix);
  const suffixes = normalizedName(suffix) === 'jr' ? ['Jr.', 'Junior', 'Jnr', 'J. R.']
    : normalizedName(suffix) === 'sr' ? ['Sr.', 'Senior', 'Snr', 'S. R.'] : [suffix];
  if (name.firstName && name.lastName) {
    const middles = [text(name.middleName)];
    if (includeMiddleInitials && middles[0]) middles.push(middles[0].split(/\s+/).map(value => value[0]).join(' '));
    for (const middle of middles) for (const extension of suffixes) {
      add(name.lastName, name.firstName, middle, extension);
      add(name.lastName, extension, name.firstName, middle);
      add(name.lastName, name.firstName, extension, middle);
      add(name.firstName, middle, name.lastName, extension);
      add(name.firstName, extension, middle, name.lastName);
      add(name.firstName, middle, extension, name.lastName);
    }
  } else {
    const parts = text(name.firstName).split(/\s+/).filter(Boolean);
    for (const extension of suffixes) {
      // Move only the recognized suffix; preserve every other token's order.
      for (let index = 0; index <= parts.length; index++) add(...parts.slice(0, index), extension, ...parts.slice(index));
    }
  }
  return aliases;
}

/** Exact normalized aliases only. Ambiguous identities never become automatic matches. */
export function matchSf2Rows(report: Sf2Report, learners: AttendanceTarget[]): Sf2Review {
  const review: Sf2Review = { entries: [], errors: [...report.errors], warnings: [...report.warnings], unmatchedFile: [], unmatchedMasterlist: [] };
  const aliases = new Map<string, AttendanceTarget[]>();
  const ids = new Map<string, AttendanceTarget[]>();
  for (const learner of learners) {
    ids.set(learner.learnerId, [...(ids.get(learner.learnerId) || []), learner]);
    for (const alias of nameAliases(learner)) aliases.set(alias, [...(aliases.get(alias) || []), learner]);
  }
  const matched = new Set<string>();
  const represented = new Set<string>();
  for (const row of report.rows) {
    // A spelled-out source middle name must not match a different middle name
    // merely because they share an initial. Only masterlist aliases abbreviate.
    const sourceAliases = nameAliases({ learnerId: '', name: row.sourceName, gradeLevel: '', section: '' }, false);
    const byName = [...new Set([...sourceAliases].flatMap(alias => aliases.get(alias) || []))];
    const candidates = row.learnerId ? ids.get(row.learnerId) || [] : byName;
    // A row with a conflicting identity is present in Excel and needs correction;
    // do not also describe those website learners as missing from the file.
    for (const learner of candidates) represented.add(learner.learnerId);
    if (!candidates.length) {
      if (row.learnerId && byName.length) {
        for (const learner of byName) represented.add(learner.learnerId);
        review.errors.push(`Row ${row.rowNumber} (${row.sourceName}): the name matches the website masterlist, but LRN ${row.learnerId} does not. Correct the LRN.`);
      } else {
        review.unmatchedFile.push(row);
      }
      continue;
    }
    if (candidates.length > 1) {
      review.errors.push(`Row ${row.rowNumber} (${row.sourceName}): ambiguous match; multiple website masterlist learners match ${row.learnerId ? `LRN ${row.learnerId}` : 'this name'}. Correct the ${row.learnerId ? 'duplicate LRN' : 'name or add an LRN'}.`); continue;
    }
    const learner = candidates[0];
    if (row.learnerId && !byName.includes(learner)) {
      for (const namedLearner of byName) represented.add(namedLearner.learnerId);
      review.errors.push(`Row ${row.rowNumber} (${row.sourceName}): LRN ${learner.learnerId} exists in the website masterlist, but the name does not match. Correct the name or LRN.`); continue;
    }
    if (matched.has(learner.learnerId)) { review.errors.push(`Row ${row.rowNumber}: learner ${learner.learnerId} occurs more than once in the SF2 file.`); continue; }
    matched.add(learner.learnerId);
    review.entries.push({ ...row, learnerId: learner.learnerId, name: formatProfileLearnerName(learner, learner.learnerId), expectedAttendance: learner.attendance,
      ...(learner.expectedIdentity ? { expectedIdentity: { ...learner.expectedIdentity } } : {}) });
  }
  // Invalid worksheet rows may be omitted by the scanner. Wait for a complete
  // scan before claiming that a website learner is absent from the Excel file.
  if (!report.errors.length) review.unmatchedMasterlist = learners.filter(learner => !represented.has(learner.learnerId)).map(learner => formatProfileLearnerName(learner, learner.learnerId));
  if (review.unmatchedFile.length) review.warnings.push(`${review.unmatchedFile.length} Excel learner(s) have no matching learner in the website masterlist for the selected section. These rows will be skipped.`);
  if (review.unmatchedMasterlist.length) review.warnings.push(`${review.unmatchedMasterlist.length} website masterlist learner(s) are missing from this Excel file. Their attendance will remain unchanged.`);
  return review;
}
