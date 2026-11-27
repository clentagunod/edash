import { auth, db } from './firebase';
import { APP_CONFIG, isSchoolAdmin } from './app-config';
import { fsGetLearners, fsGetSections, fsCreateSchoolYear, fsPromoteLearner } from './firestore-api';
import { analyzeDataQuality as analyze, buildLearnerReport as build, reportCsv as csv, rolloverLearner, REPORT_FIELDS } from '../../functions/school-operations-core.mjs';
import type { SchoolStructureConfig, ReportTemplate } from './school-structure-config';
export { REPORT_FIELDS };
export interface QualityIssue { learnerId: string; name: string; code: string; message: string }
export interface LearnerReport { headers: string[]; rows: (string | number | boolean)[][] }
export const analyzeDataQuality = analyze as (learners: Record<string, any>[], sections: { gradeLevel: string; section: string }[], config: SchoolStructureConfig) => QualityIssue[];
export const buildLearnerReport = build as (learners: Record<string, any>[], template: ReportTemplate, config: SchoolStructureConfig) => LearnerReport;
export const reportCsv = csv as (report: LearnerReport) => string;

function assertAdmin() { if (!auth.currentUser || !isSchoolAdmin()) throw new Error('Sign in as a school administrator to manage school operations.'); }
function validYear(value: string) {
  if (!/^\d{4}-\d{4}$/.test(value) || +value.slice(5) !== +value.slice(0, 4) + 1) throw new Error('Choose a consecutive school year (YYYY-YYYY).');
}
export async function previewRollover(sourceYear: string, targetYear: string, includeLearners: boolean, placements: Record<string, string> = {}) {
  assertAdmin(); validYear(sourceYear); validYear(targetYear);
  if (+targetYear.slice(0, 4) <= +sourceYear.slice(0, 4)) throw new Error('The destination year must follow the source year.');
  const [source, target, sections, learners] = await Promise.all([
    db.collection(APP_CONFIG.firestore.collections.schoolYears).doc(sourceYear).get(),
    db.collection(APP_CONFIG.firestore.collections.schoolYears).doc(targetYear).get(),
    fsGetSections(sourceYear), includeLearners ? fsGetLearners(sourceYear) : Promise.resolve([]),
  ]);
  const conflicts: string[] = [];
  if (!source.exists) conflicts.push('The source school year does not exist.');
  if (target.exists) conflicts.push('The destination year already exists. Choose a new year to protect its records.');
  let count = 0;
  for (const learner of learners) { try { if (rolloverLearner(learner, sections, targetYear, placements, APP_CONFIG.schoolType)) count++; } catch (error) { conflicts.push((error as Error).message); } }
  return { sections: sections.length, learners: count, conflicts };
}
export async function runSchoolRollover(payload: Record<string, any>): Promise<void> {
  const {sourceYear, targetYear, includeLearners, placements = {}} = payload;
  const preview = await previewRollover(sourceYear, targetYear, includeLearners, placements);
  if (preview.conflicts.length) throw new Error(preview.conflicts.join(' '));
  const [sections, learners] = await Promise.all([fsGetSections(sourceYear), includeLearners ? fsGetLearners(sourceYear) : Promise.resolve([])]);
  const records = learners.map(learner => rolloverLearner({...learner, schoolYear: sourceYear}, sections, targetYear, placements, APP_CONFIG.schoolType)).filter(Boolean);
  await fsCreateSchoolYear(targetYear, false, sourceYear);
  for (const record of records) await fsPromoteLearner(sourceYear, targetYear, record.learnerId, record, record.progressionType);
}
