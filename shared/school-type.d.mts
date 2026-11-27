export type SchoolType = 'ES' | 'JHS' | 'JHS_SHS' | 'SHS';
export const SCHOOL_TYPES: readonly SchoolType[];
export const SCHOOL_TYPE_LABELS: Readonly<Record<SchoolType, string>>;
export function normalizeSchoolType(value?: unknown): SchoolType | null;
export function schoolGradeLevels(value?: unknown): string[];
