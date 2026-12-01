/**
 * School badges awarded by a Developer in the Developer Console and stored on
 * the central registry document as `schools/{schoolId}.badges` (a list of IDs).
 * Shared by the browser, the Developer Console API and the registration script.
 * Visual designs live in src/components/SchoolBadges.tsx.
 */
export const SCHOOL_BADGES = Object.freeze([
  { id: 'newcomer', label: 'Newcomer', description: 'The newest school to join E-Dash.' },
  { id: 'pioneer', label: 'Pioneer', description: 'Among the first schools to use E-Dash.' },
  { id: 'first-es', label: 'First ES', description: 'The first elementary school registered on E-Dash.' },
  { id: 'first-jhs', label: 'First JHS', description: 'The first junior high school registered on E-Dash.' },
  { id: 'first-jhs-shs', label: 'First JHS + SHS', description: 'The first junior and senior high school registered on E-Dash.' },
  { id: 'first-shs', label: 'First SHS', description: 'The first senior high school registered on E-Dash.' },
  { id: 'first-is', label: 'First IS', description: 'The first integrated school (Kindergarten to Grade 12) registered on E-Dash.' },
  { id: 'year-1', label: '1 Year', description: 'Has used E-Dash for 1 year.' },
  { id: 'year-5', label: '5 Years', description: 'Has used E-Dash for 5 years.' },
  { id: 'year-10', label: '10 Years', description: 'Has used E-Dash for 10 years.' },
  { id: 'top-performer', label: 'Top Performer', description: 'Completed learner data encoding quickly and ahead of schedule.' },
  { id: 'complete-profiles', label: 'Complete Profiles', description: 'Encoded every learner profile for the school year.' },
  { id: 'verified', label: 'Verified', description: 'School identity and details confirmed by the E-Dash team.' },
  { id: 'eduai-early-adopter', label: 'EduAI Early Adopter', description: 'Among the first schools to use EduAI.' },
  { id: 'feedback-champion', label: 'Feedback Champion', description: 'Shared feedback that improved E-Dash.' },
].map(badge => Object.freeze(badge)));

export const SCHOOL_BADGE_IDS = Object.freeze(SCHOOL_BADGES.map(badge => badge.id));
export const MAX_SCHOOL_BADGES = SCHOOL_BADGE_IDS.length;

/** Known badges only, without duplicates, in catalog order. Unknown IDs are ignored. */
export function normalizeSchoolBadges(value) {
  if (!Array.isArray(value)) return [];
  const chosen = new Set(value.filter(id => typeof id === 'string'));
  return SCHOOL_BADGE_IDS.filter(id => chosen.has(id));
}

/** The badge definitions for a school, in catalog order. */
export function schoolBadges(value) {
  const ids = new Set(normalizeSchoolBadges(value));
  return SCHOOL_BADGES.filter(badge => ids.has(badge.id));
}

/** A real calendar date written as YYYY-MM-DD, for example 2025-06-16. */
export function isRegistrationDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Today's date in the Philippines (UTC+8) as YYYY-MM-DD. */
export function todayRegistrationDate(now = new Date()) {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
