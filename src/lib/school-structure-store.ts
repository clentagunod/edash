import { auth, db } from './firebase';
import { APP_CONFIG, isSchoolAdmin } from './app-config';
import { defaultSchoolStructureConfig, validateSchoolStructureConfig, type SchoolStructureConfig } from './school-structure-config';

export const SCHOOL_STRUCTURE_DOCUMENT = 'schoolStructure';
const reference = () => db.collection(APP_CONFIG.firestore.collections.settings).doc(SCHOOL_STRUCTURE_DOCUMENT);
export async function getSchoolStructureConfig(): Promise<SchoolStructureConfig> {
  const snapshot = await reference().get();
  return snapshot.exists ? validateSchoolStructureConfig(snapshot.data()) : defaultSchoolStructureConfig();
}
/** Revision checks prevent two administrators silently overwriting each other. */
export async function saveSchoolStructureConfig(config: SchoolStructureConfig): Promise<SchoolStructureConfig> {
  if (!auth.currentUser || !isSchoolAdmin()) throw new Error('Only school administrators can change school definitions.');
  validateSchoolStructureConfig(config);
  const updated = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(reference());
    const previous = snapshot.exists ? validateSchoolStructureConfig(snapshot.data()) : defaultSchoolStructureConfig();
    if (previous.revision !== config.revision) throw new Error('School settings changed on another device. Reload before saving again.');
    const next = { ...config, revision: previous.revision + 1 };
    transaction.set(reference(), next);
    return next;
  });
  window.dispatchEvent(new CustomEvent('school-structure-changed'));
  return updated;
}
