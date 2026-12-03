import { normalizeSchoolType } from '../../shared/school-type.mjs';

/**
 * Wording only. Every school keeps the same stored values ("Dropped Out",
 * DROPPED_OUT), collection (dropouts) and route (/pages/dropout).
 */
export interface DropoutTerms {
  label: string;
  /** Navigation name and page title. */
  info: string;
  description: string;
  /** Adjective for "… records". */
  adjective: string;
  /** Noun for cancelling one learner's movement. */
  movement: string;
  plural: string;
  total: string;
  empty: string;
  status: string;
  rate: string;
  ratePopulation: string;
  /** Extra search words, so the other term still finds the page. */
  searchKeywords: string;
}

export const DROPOUT_STATUS_VALUE = 'Dropped Out';

const ELEMENTARY_TERMS: DropoutTerms = Object.freeze({
  label: 'Dropout',
  info: 'Dropout Info',
  description: 'Dropout Info records for the selected school year',
  adjective: 'dropout',
  movement: 'dropout',
  plural: 'dropouts',
  total: 'Total dropouts',
  empty: 'No dropout students found.',
  status: DROPOUT_STATUS_VALUE,
  rate: 'Drop Out Rate',
  ratePopulation: 'Drop Outs',
  searchKeywords: '',
});

const HIGH_SCHOOL_TERMS: DropoutTerms = Object.freeze({
  label: 'NLPA',
  info: 'NLPA Info',
  description: 'No Longer Participating in Learning Activities (NLPA) records for the selected school year',
  adjective: 'NLPA',
  movement: 'NLPA status',
  plural: 'NLPA learners',
  total: 'Total NLPA',
  empty: 'No NLPA students found.',
  status: 'NLPA',
  rate: 'NLPA Rate',
  ratePopulation: 'NLPA Learners',
  searchKeywords: 'nlpa no longer participating in learning activities dropout dropped out',
});

export function dropoutTerms(schoolType?: unknown): DropoutTerms {
  const type = normalizeSchoolType(schoolType);
  return type === null || type === 'ES' ? ELEMENTARY_TERMS : HIGH_SCHOOL_TERMS;
}

/** Display text for a stored status. Elementary schools and other statuses are returned unchanged. */
export function displayLearnerStatus<T>(value: T, terms: DropoutTerms): T | string {
  if (terms === ELEMENTARY_TERMS || typeof value !== 'string') return value;
  return ['DROPPED_OUT', 'DROPOUT', 'DROP_OUT'].includes(value.trim().toUpperCase().replace(/[\s_-]+/g, '_')) ? terms.status : value;
}

/** A status choice that shows the school's term and always saves the stored value. */
export function dropoutStatusOption(terms: DropoutTerms): string {
  return `<option value="${DROPOUT_STATUS_VALUE}">${terms.status}</option>`;
}

/** Rewords a legacy page's static markup before it renders, so the other term never flashes. */
export function localizeDropoutMarkup(html: string, terms: DropoutTerms): string {
  if (terms === ELEMENTARY_TERMS) return html;
  return [
    [ELEMENTARY_TERMS.description, terms.description],
    [ELEMENTARY_TERMS.info, terms.info],
    ['dropout records', `${terms.adjective} records`],
    ['Dropouts collections', `${terms.label} collections`],
    [`<option>${DROPOUT_STATUS_VALUE}</option>`, dropoutStatusOption(terms)],
  ].reduce((markup, [from, to]) => markup.split(from).join(to), html);
}
