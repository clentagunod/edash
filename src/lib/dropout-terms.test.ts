import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { displayLearnerStatus, dropoutStatusOption, dropoutTerms, localizeDropoutMarkup } from './dropout-terms';
import { indicatorIdFromLabel, performanceIndicatorsForSchool, performanceLabels } from './performance-indicators';
import { performanceCsv } from './performance-indicators-import';

const school = vi.hoisted(() => ({ type: undefined as unknown, learners: [] as Record<string, unknown>[] }));
vi.mock('./school-registry', () => ({
  getActiveSchool: () => ({ id: 'test-school', name: 'Test School', nickname: 'Test', schoolType: school.type, firebaseConfig: {} }),
  getStoredSchool: () => null,
}));
vi.mock('./firebase', () => ({ auth: { currentUser: null }, db: {}, firebase: {} }));
vi.mock('./sheets-api', () => ({ LPSApi: {} }));

const markup = import.meta.glob('../pages/markup/*.htm', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const text = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
const HIGH_SCHOOLS = ['JHS', 'HS', 'JHS_SHS', 'JHS+SHS', 'SHS'];

beforeEach(() => { vi.resetModules(); document.body.innerHTML = ''; });
afterEach(() => { school.type = undefined; school.learners = []; });

describe('dropout terms', () => {
  it.each([undefined, '', 'ES', 'elementary'])('keeps the elementary wording for %s', type => {
    const terms = dropoutTerms(type);
    expect(terms).toMatchObject({ label: 'Dropout', info: 'Dropout Info', status: 'Dropped Out', rate: 'Drop Out Rate' });
    expect(displayLearnerStatus('DROPPED_OUT', terms)).toBe('DROPPED_OUT');
    for (const html of Object.values(markup)) expect(localizeDropoutMarkup(html, terms)).toBe(html);
  });

  it.each(HIGH_SCHOOLS)('uses NLPA for %s', type => {
    const terms = dropoutTerms(type);
    expect(terms).toMatchObject({ label: 'NLPA', info: 'NLPA Info', status: 'NLPA', rate: 'NLPA Rate' });
    expect(terms.description).toContain('No Longer Participating in Learning Activities (NLPA)');
    for (const value of ['Dropped Out', 'DROPPED_OUT', 'dropped-out', 'DROPOUT']) expect(displayLearnerStatus(value, terms)).toBe('NLPA');
    for (const value of ['Promoted', 'ACTIVE', 'TRANSFERRED_OUT', '', null, undefined]) expect(displayLearnerStatus(value, terms)).toBe(value);
  });

  it('keeps the elementary wording for an unsupported school type', () => {
    expect(dropoutTerms('unknown').info).toBe('Dropout Info');
  });

  it('leaves no dropout wording visible in any high school page markup, and keeps element IDs', () => {
    expect(Object.keys(markup).length).toBeGreaterThan(20);
    for (const [path, html] of Object.entries(markup)) {
      expect(text(localizeDropoutMarkup(html, dropoutTerms('JHS'))), path).not.toMatch(/drop(ped)?[\s-]?out/i);
    }
    const page = localizeDropoutMarkup(markup['../pages/markup/dropout.htm'], dropoutTerms('JHS'));
    const doc = new DOMParser().parseFromString(page, 'text/html');
    expect(doc.querySelector('h1')?.textContent).toBe('NLPA Info');
    expect(doc.querySelector('.desc')?.textContent).toBe('No Longer Participating in Learning Activities (NLPA) records for the selected school year');
    expect(doc.getElementById('dropoutTableBody')).not.toBeNull();
  });

  it.each([['masterlist', 'f_eosyStatus'], ['eosy-report', 'eosyStatusFilter']])('shows NLPA but keeps the stored value in %s', (page, id) => {
    const doc = new DOMParser().parseFromString(localizeDropoutMarkup(markup[`../pages/markup/${page}.htm`], dropoutTerms('JHS')), 'text/html');
    const select = doc.getElementById(id) as HTMLSelectElement;
    const option = [...select.options].find(item => item.textContent === 'NLPA')!;
    expect(option.value).toBe('Dropped Out');
    select.value = 'Dropped Out';
    expect(select.selectedOptions[0]).toBe(option);
  });

  it('builds an elementary option equivalent to the original one', () => {
    expect(dropoutStatusOption(dropoutTerms('ES'))).toBe('<option value="Dropped Out">Dropped Out</option>');
  });
});

describe('school pages', () => {
  it.each([['ES', 'Dropout Info'], ['JHS', 'NLPA Info'], ['JHS_SHS', 'NLPA Info'], ['SHS', 'NLPA Info']])('names the %s movement link %s without changing its route', async (type, label) => {
    school.type = type;
    const { NAV_ITEMS } = await import('./shell');
    expect(NAV_ITEMS.find(item => item.key === 'dropout')).toMatchObject({ group: 'Movement', label, href: 'dropout.html' });
  });

  it.each([
    ['ES', 'Dropped Out', 'Total dropouts', 'Cancel dropout and return to masterlist'],
    ['JHS', 'NLPA', 'Total NLPA', 'Cancel NLPA status and return to masterlist'],
  ])('renders %s movement records', async (type, status, total, cancel) => {
    school.type = type;
    const { dropoutRecords, renderDropout } = await import('./dropout');
    document.body.innerHTML = '<input id="dropoutSearch"><div id="dropoutSummary"></div><table><tbody id="dropoutTableBody"></tbody></table><span id="dropoutPageInfo"></span><div id="dropoutPagerBtns"></div>';
    dropoutRecords.push({ learnerId: '1', firstName: 'Ana', lastName: 'Cruz', eosyStatus: 'Dropped Out' });
    const search = document.getElementById('dropoutSearch') as HTMLInputElement;
    search.value = status.toLowerCase();
    renderDropout();
    expect(document.querySelector('#dropoutTableBody strong')?.textContent).toBe(status);
    expect(document.getElementById('dropoutSummary')?.textContent).toContain(total);
    expect(document.querySelector('[data-dropout-cancel]')?.getAttribute('title')).toBe(cancel);
    dropoutRecords.length = 0;
    renderDropout();
    expect(document.getElementById('dropoutTableBody')?.textContent).toBe(type === 'ES' ? 'No dropout students found.' : 'No NLPA students found.');
  });

  it.each([['ES', 'Dropped Out'], ['JHS', 'NLPA']])('offers the %s term in the archive editor and keeps the stored value', async (type, label) => {
    school.type = type;
    const { ensureArchiveEditor } = await import('./archive-editor');
    ensureArchiveEditor();
    const select = document.getElementById('archiveEosyStatus') as HTMLSelectElement;
    select.value = 'Dropped Out';
    expect(select.value).toBe('Dropped Out');
    expect(select.selectedOptions[0].textContent).toBe(label);
  });

  it.each([['ES', 'Dropped Out'], ['JHS', 'NLPA']])('filters the %s EOSY report by the stored value and displays its term', async (type, label) => {
    school.type = type;
    school.learners = [
      { learnerId: '1', firstName: 'Ana', lastName: 'Cruz', eosyStatus: 'Dropped Out' },
      { learnerId: '2', firstName: 'Ben', lastName: 'Diaz', eosyStatus: 'Promoted' },
    ];
    document.body.innerHTML = localizeDropoutMarkup(markup['../pages/markup/eosy-report.htm'], dropoutTerms(type));
    const { loadEosyReport, renderEosyReport } = await import('./eosy-report');
    const { LPSApi } = await import('./sheets-api');
    LPSApi.getReportsData = async () => ({ learners: school.learners });
    await loadEosyReport('2026-2027');
    (document.getElementById('eosyStatusFilter') as HTMLSelectElement).value = 'Dropped Out';
    renderEosyReport();
    expect([...document.querySelectorAll('#eosyStatusTableBody strong')].map(cell => cell.textContent)).toEqual([label]);
  });

  it.each([['ES', 'Dropped Out', 'DROPPED_OUT'], ['SHS', 'NLPA', 'NLPA']])('exports the %s term', async (type, eosy, enrollment) => {
    school.type = type;
    const { exportValue } = await import('./data');
    const record = { eosyStatus: 'Dropped Out', enrollmentStatus: 'DROPPED_OUT' };
    expect(exportValue(record, 'eosyStatus')).toBe(eosy);
    expect(exportValue(record, 'enrollmentStatus')).toBe(enrollment);
    expect(exportValue({ extra: { eosyStatus: 'Promoted' } }, 'eosyStatus')).toBe('Promoted');
    expect(exportValue({}, 'eosyStatus')).toBe('');
    expect(record).toEqual({ eosyStatus: 'Dropped Out', enrollmentStatus: 'DROPPED_OUT' });
  });
});

describe('learner details', () => {
  it.each([['ES', 'Dropped Out', 'DROPPED_OUT'], ['JHS', 'NLPA', 'NLPA']])('shows the %s term', async (type, eosy, enrollment) => {
    school.type = type;
    const { buildLearnerDetailSections } = await import('./learner-list');
    const fields = buildLearnerDetailSections({ eosyStatus: 'Dropped Out', enrollmentStatus: 'DROPPED_OUT' }).flatMap(section => section.fields);
    expect(fields.find(field => field.key === 'eosyStatus')?.value).toBe(eosy);
    expect(fields.find(field => field.key === 'enrollmentStatus')?.value).toBe(enrollment);
  });
});

describe('performance indicator', () => {
  it.each(['JHS', 'JHS_SHS', 'SHS'])('reports an NLPA Rate for %s under the same indicator id', type => {
    expect(performanceIndicatorsForSchool(type).find(item => item.id === 'dropout')).toMatchObject({ label: 'NLPA Rate', lowerIsBetter: true });
    expect(performanceLabels('dropout', '2025-2026', type)[0]).toBe('NLPA Learners School Year 2025-2026');
    const csv = performanceCsv(undefined, '2025-2026', type);
    expect(csv).toContain('"NLPA Rate"');
    expect(csv).not.toMatch(/drop[\s-]?out/i);
  });

  it('keeps Drop Out Rate for elementary schools', () => {
    expect(performanceIndicatorsForSchool('ES').find(item => item.id === 'dropout')?.label).toBe('Drop Out Rate');
    expect(performanceLabels('dropout', '2025-2026')[0]).toBe('Drop Outs School Year 2025-2026');
    expect(performanceCsv(undefined, '2025-2026', 'ES')).toContain('"Drop Out Rate"');
  });

  it('uses the school term when exporting saved data', () => {
    const config = { version: 1 as const, revision: 0, windowYears: 5 as const, configurations: { '2025-2026': { indicators: { dropout: { numerator: 1, denominator: 50 } } } } };
    expect(performanceCsv(config, '2025-2026', 'JHS')).toContain('"NLPA Rate","1","50"');
  });

  it.each(['Drop Out Rate', 'NLPA Rate', 'NLPA', 'No Longer Participating in Learning Activities Rate'])('imports %s in any school', label => {
    expect(indicatorIdFromLabel(label)).toBe('dropout');
  });
});
