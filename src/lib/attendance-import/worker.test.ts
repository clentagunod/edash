// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';

/** Synthetic workbook in the DepEd SF2 layout (merged name header, ABSENT/PRESENT totals). */
function sf2Workbook(): ArrayBuffer {
  const rows: unknown[][] = Array.from({ length: 20 }, () => []);
  rows[1][0] = 'School Form 2 (SF2) Daily Attendance Report of Learners';
  rows[5][1] = 'School ID'; rows[5][6] = 123456; rows[5][12] = 'School Year'; rows[5][13] = '2026-2027';
  rows[5][19] = 'Report for the  Month of'; rows[5][26] = 'NOVEMBER';
  rows[6][22] = 'Grade Level'; rows[6][26] = 4; rows[6][28] = 'Section'; rows[6][31] = 'MELON';
  rows[8][0] = "LEARNER'S NAME (Last Name, First Name, Middle Name)";
  rows[10][31] = 'ABSENT'; rows[10][32] = 'PRESENT';
  rows[12][0] = 1; rows[12][1] = 'CRUZ,ANA, REYES'; rows[12][31] = 1; rows[12][32] = 18;
  rows[13][0] = 1; rows[13][1] = 'MALE  | TOTAL Per Day'; rows[13][31] = 1; rows[13][32] = 18;
  rows[14][0] = 'GUIDELINES:';
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'NOVEMBER');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

// A dedicated worker has no window, document, localStorage, or sessionStorage.
// The node environment has none of them either, so any browser-only module
// pulled into the worker graph fails here exactly as it does in the browser.
describe('SF2 reader worker', () => {
  it('loads without browser-only globals and parses an SF2 workbook', async () => {
    for (const suffix of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']) vi.stubEnv(`VITE_REGISTRY_FIREBASE_${suffix}`, 'test');
    const posted: any[] = [];
    const scope: { onmessage?: (event: { data: unknown }) => void; postMessage: (message: unknown) => void } = { postMessage: message => posted.push(message) };
    vi.stubGlobal('self', scope);

    await import('./worker');
    scope.onmessage!({ data: { id: 1, action: 'parse', buffer: sf2Workbook() } });
    scope.onmessage!({ data: { id: 2, action: 'scan', sheet: 0, options: { month: 'auto', schoolYear: '2026-2027', gradeLevel: 'Grade 4', section: 'MELON' } } });

    expect(posted[0]).toEqual({ id: 1, value: { sheets: ['NOVEMBER'] } });
    expect(posted[1].error).toBeUndefined();
    expect(posted[1].value).toMatchObject({ month: 'Nov', detectedGrade: 'Grade 4', errors: [],
      rows: [{ rowNumber: 13, sourceName: 'CRUZ,ANA, REYES', daysPresent: '18', daysAbsent: '1', classDays: '19' }] });
  });
});
