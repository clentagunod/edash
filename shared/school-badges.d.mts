export interface SchoolBadgeDefinition { readonly id: string; readonly label: string; readonly description: string }
export const SCHOOL_BADGES: readonly SchoolBadgeDefinition[];
export const SCHOOL_BADGE_IDS: readonly string[];
export const MAX_SCHOOL_BADGES: number;
export function normalizeSchoolBadges(value?: unknown): string[];
export function schoolBadges(value?: unknown): SchoolBadgeDefinition[];
export function isRegistrationDate(value?: unknown): value is string;
export function todayRegistrationDate(now?: Date): string;
