import { normalizeAssetReference } from '../shared/asset-reference.mjs';
import { normalizeSchoolType, SCHOOL_TYPES } from '../shared/school-type.mjs';
import { isRegistrationDate, normalizeSchoolBadges, SCHOOL_BADGE_IDS } from '../shared/school-badges.mjs';

const ACTIONS = new Set(['listSchools', 'updateSchool', 'listUsers', 'setDeveloperRole']);
const STAFF_ROLES = new Set(['School Admin', 'Registrar', 'Teacher']);
const SCHOOL_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const MAX_BYTES = 48 * 1024;
const SCHOOL_FIELDS = ['enabled', 'name', 'nickname', 'schoolType', 'projectName', 'projectNameMeaning', 'tagline', 'registeredAt', 'badges', 'colorGradientTag', 'logoUrl', 'videoUrl', 'canUseEduAI', 'schoolInfo', 'schoolHead', 'firebaseConfig', 'auditLogApiUrl', 'feedbackApiUrl'];
const CONFIG_FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
const INFO_FIELDS = ['region', 'divisionOffice', 'district', 'schoolAddr', 'address', 'contactNumber', 'email', 'fbPage', 'motto', 'divisionLogoUrl', 'districtLogoUrl'];
const HEAD_FIELDS = ['name', 'position', 'email', 'phoneNumber'];

function failure(status, message) {
  return Object.assign(new Error(message), { publicStatus: status });
}

function isMap(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function text(value, field, max = 160, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()) || /\u0000/.test(value)) {
    throw failure(400, `${field} must be ${required ? 'non-empty text' : 'text'} of at most ${max} characters.`);
  }
  return value.trim();
}

function httpsUrl(value, field) {
  const result = text(value, field, 2048);
  if (!result) return '';
  try {
    const url = new URL(result);
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) return url.href;
  } catch { /* Report one stable validation message. */ }
  throw failure(400, `${field} must be empty or a complete HTTPS URL.`);
}

function email(value, field) {
  const result = text(value, field);
  if (result && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw failure(400, `${field} must be a valid email address.`);
  return result;
}

/** Only editable public fields are accepted; server metadata stays server-owned. */
export function validateDeveloperSchool(value, schoolId, allowedProjects) {
  if (!isMap(value) || value.id !== schoolId) throw failure(400, 'The school registry ID cannot be changed.');
  const result = {
    enabled: value.enabled,
    name: text(value.name, 'School name', 120, true),
    nickname: text(value.nickname, 'School nickname', 64, true),
  };
  if (typeof value.enabled !== 'boolean') throw failure(400, 'School enabled must be a boolean.');
  if (value.schoolType !== undefined) {
    const schoolType = normalizeSchoolType(value.schoolType);
    if (schoolType === null) throw failure(400, `School type must be one of: ${SCHOOL_TYPES.join(', ')}.`);
    result.schoolType = schoolType;
  }
  for (const [field, max] of [['projectName', 120], ['projectNameMeaning', 160], ['tagline', 240]]) {
    if (value[field] !== undefined) result[field] = text(value[field], field, max);
  }
  // Orders the public school directory (oldest first). Empty leaves a school undated.
  if (value.registeredAt !== undefined) {
    if (value.registeredAt !== '' && !isRegistrationDate(value.registeredAt)) throw failure(400, 'Registration date must be a real date written as YYYY-MM-DD.');
    result.registeredAt = value.registeredAt;
  }
  if (value.badges !== undefined) {
    if (!Array.isArray(value.badges) || value.badges.length > SCHOOL_BADGE_IDS.length
      || normalizeSchoolBadges(value.badges).length !== value.badges.length) {
      throw failure(400, `Badges must be a list of distinct known badges: ${SCHOOL_BADGE_IDS.join(', ')}.`);
    }
    result.badges = normalizeSchoolBadges(value.badges);
  }
  if (value.colorGradientTag !== undefined) {
    if (typeof value.colorGradientTag !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.colorGradientTag)) throw failure(400, 'School color must be a six-digit hexadecimal color.');
    result.colorGradientTag = value.colorGradientTag;
  }
  for (const field of ['logoUrl', 'videoUrl']) {
    const asset = field === 'videoUrl' && value[field] === '' ? '' : normalizeAssetReference(value[field]);
    if (asset === null || asset === undefined || (field === 'logoUrl' && !asset)) throw failure(400, `${field} must be a website asset path or HTTPS URL${field === 'videoUrl' ? ', or empty' : ''}.`);
    result[field] = asset;
  }
  if (value.canUseEduAI !== undefined) {
    if (typeof value.canUseEduAI !== 'boolean') throw failure(400, 'EduAI access must be a boolean.');
    result.canUseEduAI = value.canUseEduAI;
  }
  if (!isMap(value.firebaseConfig)) throw failure(400, 'Firebase Web App configuration is required.');
  result.firebaseConfig = Object.fromEntries(CONFIG_FIELDS.map((field) => [field, text(value.firebaseConfig[field], `firebaseConfig.${field}`, 512, !['storageBucket', 'messagingSenderId'].includes(field))]));
  if (!PROJECT_ID.test(result.firebaseConfig.projectId) || !allowedProjects.has(result.firebaseConfig.projectId)) {
    throw failure(400, 'The Firebase project must be in the server-configured trusted tenant project list.');
  }
  if (value.firebaseConfig.measurementId !== undefined) result.firebaseConfig.measurementId = text(value.firebaseConfig.measurementId, 'Firebase measurement ID', 160);
  if (value.schoolInfo !== undefined) {
    if (!isMap(value.schoolInfo)) throw failure(400, 'School information must be an object.');
    result.schoolInfo = {};
    for (const field of ['id', 'zipCode']) {
      const raw = value.schoolInfo[field];
      if (raw !== undefined) {
        if (typeof raw === 'number' && (!Number.isSafeInteger(raw) || raw < 0)) throw failure(400, `schoolInfo.${field} must be text or a nonnegative integer.`);
        result.schoolInfo[field] = text(typeof raw === 'number' ? String(raw) : raw, `schoolInfo.${field}`);
      }
    }
    for (const field of INFO_FIELDS) {
      if (value.schoolInfo[field] === undefined) continue;
      if (field === 'fbPage') {
        if (typeof value.schoolInfo[field] !== 'string') throw failure(400, 'School Facebook page must be text.');
        result.schoolInfo[field] = value.schoolInfo[field];
        continue;
      }
      result.schoolInfo[field] = field === 'email' ? email(value.schoolInfo[field], 'School email')
        : text(value.schoolInfo[field], `schoolInfo.${field}`, field.endsWith('LogoUrl') ? 2048 : field === 'schoolAddr' || field === 'address' ? 500 : 160);
      if (field.endsWith('LogoUrl') && result.schoolInfo[field]) {
        const normalized = normalizeAssetReference(result.schoolInfo[field]);
        if (!normalized) throw failure(400, `${field} must be a website asset path or HTTPS URL.`);
        result.schoolInfo[field] = normalized;
      }
    }
    if (!Object.keys(result.schoolInfo).length) delete result.schoolInfo;
  }
  if (value.schoolHead !== undefined) {
    if (!isMap(value.schoolHead)) throw failure(400, 'School head information must be an object.');
    result.schoolHead = {};
    for (const field of HEAD_FIELDS) {
      if (value.schoolHead[field] !== undefined) result.schoolHead[field] = field === 'email'
        ? email(value.schoolHead[field], 'School head email') : text(value.schoolHead[field], `schoolHead.${field}`);
    }
  }
  for (const field of ['auditLogApiUrl', 'feedbackApiUrl']) {
    if (value[field] !== undefined) result[field] = httpsUrl(value[field], field);
  }
  return result;
}

function revision(snapshot) {
  const time = snapshot.updateTime;
  return time ? `${time.seconds}:${time.nanoseconds}` : '';
}

function schoolRecord(snapshot) {
  const data = snapshot.data();
  const result = { id: snapshot.id, revision: revision(snapshot) };
  // Do not expose Firestore sentinels, document references, or administrative metadata.
  for (const field of SCHOOL_FIELDS) if (data[field] !== undefined) result[field] = data[field];
  if (isMap(result.schoolHead)) {
    result.schoolHead = Object.fromEntries(HEAD_FIELDS.filter((field) => result.schoolHead[field] !== undefined).map((field) => [field, result.schoolHead[field]]));
  }
  return result;
}

function userRecord(snapshot) {
  const data = snapshot.data();
  return {
    uid: snapshot.id, userId: snapshot.id, revision: revision(snapshot), name: String(data.name || ''), email: String(data.email || ''),
    role: String(data.role || ''), status: String(data.status || ''),
    ...(STAFF_ROLES.has(data.developerPreviousRole) ? { previousRole: data.developerPreviousRole } : {}),
  };
}

function trustedProject(school, allowedProjects) {
  const projectId = school?.firebaseConfig?.projectId;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId) || !allowedProjects.has(projectId)) {
    throw failure(403, 'This school does not have a server-trusted Firebase tenant project.');
  }
  return projectId;
}

let defaultServices;
async function firebaseServices(environment) {
  if (defaultServices) return defaultServices;
  const projectId = environment.EDASH_REGISTRY_PROJECT;
  if (!projectId || !PROJECT_ID.test(projectId)) throw failure(503, 'Developer Console server configuration is incomplete.');
  const [{ applicationDefault, cert, getApps, initializeApp }, { getFirestore, FieldValue }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'), import('firebase-admin/firestore'), import('firebase-admin/auth'),
  ]);
  let credential;
  try {
    credential = environment.DEVELOPER_CONSOLE_SERVICE_ACCOUNT_JSON
      ? cert(JSON.parse(environment.DEVELOPER_CONSOLE_SERVICE_ACCOUNT_JSON)) : applicationDefault();
  } catch { throw failure(503, 'Developer Console server credentials are not configured correctly.'); }
  const appFor = (id) => getApps().find((app) => app.name === `edash-developer-console-${id}`)
    || initializeApp({ credential, projectId: id }, `edash-developer-console-${id}`);
  defaultServices = {
    registryDb: getFirestore(appFor(projectId)),
    tenant: (id) => ({ db: getFirestore(appFor(id)), auth: getAuth(appFor(id)) }),
    serverTimestamp: () => FieldValue.serverTimestamp(), deleteField: () => FieldValue.delete(),
  };
  return defaultServices;
}

/** Injectable services keep authorization and cross-project writes independently testable. */
export function createDeveloperConsoleHandler({ environment = process.env, services } = {}) {
  return async function handler(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const fail = (status, error) => response.status(status).json({ ok: false, error });
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return fail(405, 'Use POST for Developer Console requests.');
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) return fail(415, 'Send Developer Console requests as JSON.');
    const authorization = /^Bearer (\S+)$/i.exec(request.headers.authorization || '');
    if (!authorization) return fail(401, 'Sign in with a Developer account to continue.');
    let payload;
    try {
      const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      if (!raw || Buffer.byteLength(raw, 'utf8') > MAX_BYTES || Number(request.headers['content-length']) > MAX_BYTES) return fail(413, 'The request is too large.');
      payload = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      if (!isMap(payload) || !ACTIONS.has(payload.action) || typeof payload.sourceSchoolId !== 'string' || !SCHOOL_ID.test(payload.sourceSchoolId)) return fail(400, 'Invalid Developer Console request.');
      if (payload.action !== 'listSchools' && (typeof payload.schoolId !== 'string' || !SCHOOL_ID.test(payload.schoolId))) return fail(400, 'Choose a valid school.');
    } catch { return fail(400, 'Invalid Developer Console request.'); }
    let databaseScope = 'central registry';
    try {
      const allowedProjects = new Set((environment.DEVELOPER_CONSOLE_TENANT_PROJECT_IDS || '').split(',').map((id) => id.trim()).filter(Boolean));
      if (!allowedProjects.size || [...allowedProjects].some((id) => !PROJECT_ID.test(id))) throw failure(503, 'Developer Console trusted tenant projects are not configured.');
      const api = services || await firebaseServices(environment);
      const source = await api.registryDb.collection('schools').doc(payload.sourceSchoolId).get();
      if (!source.exists) throw failure(403, 'Your signed-in school is not registered.');
      const sourceProject = trustedProject(source.data(), allowedProjects);
      const sourceTenant = api.tenant(sourceProject);
      let caller;
      try { caller = await sourceTenant.auth.verifyIdToken(authorization[1], true); }
      catch (error) {
        const code = typeof error?.code === 'string' && /^auth\/[a-z-]+$/.test(error.code) ? error.code : 'auth/verification-failed';
        console.error('Developer Console token verification failed', { code });
        if (code === 'auth/insufficient-permission') {
          throw failure(503, 'The server service account cannot read Firebase Authentication in your school project. Grant it Authentication user-read access in that project, then retry.');
        }
        if (code === 'auth/user-disabled') throw failure(403, 'Your Firebase Authentication account is disabled. Contact your school administrator.');
        if (['auth/invalid-credential', 'auth/internal-error', 'auth/project-not-found'].includes(code)) {
          throw failure(503, 'The server could not verify your sign-in. Check the service-account credentials and school Firebase project configuration.');
        }
        throw failure(401, 'Your sign-in has expired or is invalid, or belongs to a different school Firebase project. Sign out, select your school, and sign in again.');
      }
      databaseScope = 'signed-in school';
      const profile = await sourceTenant.db.collection('users').doc(caller.uid).get();
      if (!profile.exists || profile.data().role !== 'Developer' || profile.data().status !== 'Active') throw failure(403, 'Only an active Developer account can use Developer Console.');

      if (payload.action === 'listSchools') {
        databaseScope = 'central registry';
        const snapshot = await api.registryDb.collection('schools').get();
        const schools = snapshot.docs.map(schoolRecord).sort((left, right) => String(left.name || left.id).localeCompare(String(right.name || right.id)));
        return response.status(200).json({ ok: true, data: { schools } });
      }
      databaseScope = 'central registry';
      const schoolRef = api.registryDb.collection('schools').doc(payload.schoolId);
      const school = await schoolRef.get();
      if (!school.exists) throw failure(404, 'This school is no longer registered.');

      if (payload.action === 'updateSchool') {
        const input = payload.school || payload.registration;
        const updates = validateDeveloperSchool(input, payload.schoolId, allowedProjects);
        if (typeof input.revision !== 'string' || !input.revision) throw failure(409, 'Reload this school before saving its information.');
        await api.registryDb.runTransaction(async (transaction) => {
          const current = await transaction.get(schoolRef);
          if (!current.exists) throw failure(404, 'This school is no longer registered.');
          if (input.revision !== revision(current)) throw failure(409, 'This school was changed by someone else. Reload it and review the latest information.');
          // Merge known fields recursively, retaining unexposed registration metadata.
          transaction.set(schoolRef, { ...updates, updatedAt: api.serverTimestamp(), ...(updates.schoolHead ? { schoolHead: { ...updates.schoolHead, updatedAt: api.serverTimestamp() } } : {}) }, { merge: true });
        });
        return response.status(200).json({ ok: true, data: { school: schoolRecord(await schoolRef.get()) } });
      }

      if (typeof payload.expectedSchoolRevision !== 'string' || !payload.expectedSchoolRevision || payload.expectedSchoolRevision !== revision(school)) {
        throw failure(409, 'This school registration changed. Reload the school before managing its users.');
      }
      const targetProject = trustedProject(school.data(), allowedProjects);
      const targetTenant = api.tenant(targetProject);
      databaseScope = 'selected school';
      if (payload.action === 'listUsers') {
        const users = (await targetTenant.db.collection('users').get()).docs
          .filter((item) => STAFF_ROLES.has(item.data().role) || item.data().role === 'Developer')
          .map(userRecord).sort((left, right) => (left.name || left.email || left.uid).localeCompare(right.name || right.email || right.uid));
        return response.status(200).json({ ok: true, data: { users } });
      }
      if (typeof payload.userId !== 'string' || !payload.userId || payload.userId.length > 128 || /[\/\u0000-\u001f\u007f]/.test(payload.userId)
        || typeof payload.developer !== 'boolean') throw failure(400, 'Choose a valid user and Developer access setting.');
      if (typeof payload.expectedRole !== 'string' || !(STAFF_ROLES.has(payload.expectedRole) || payload.expectedRole === 'Developer')) {
        throw failure(400, 'Refresh the directory and review the user’s current role before changing Developer access.');
      }
      if (!payload.developer && sourceProject === targetProject && caller.uid === payload.userId) throw failure(400, 'You cannot remove your own Developer access.');
      const targetRef = targetTenant.db.collection('users').doc(payload.userId);
      await targetTenant.db.runTransaction(async (transaction) => {
        const current = await transaction.get(targetRef);
        if (!current.exists) throw failure(404, 'This user no longer exists.');
        if (typeof payload.expectedUserRevision !== 'string' || !payload.expectedUserRevision || payload.expectedUserRevision !== revision(current)) {
          throw failure(409, 'This user’s account changed. Refresh the directory before changing Developer access.');
        }
        const data = current.data();
        if (payload.expectedRole !== data.role) throw failure(409, 'This user’s role changed. Refresh the directory before trying again.');
        if (payload.developer) {
          if (data.role === 'Developer') return;
          if (!STAFF_ROLES.has(data.role)) throw failure(400, 'Only a managed staff account can be elevated to Developer.');
          if (data.status !== 'Active') throw failure(400, 'Activate this account before granting Developer access.');
          transaction.set(targetRef, { role: 'Developer', developerPreviousRole: data.role, developerRoleUpdatedAt: api.serverTimestamp() }, { merge: true });
        } else {
          if (data.role !== 'Developer') throw failure(409, 'This user no longer has Developer access. Refresh the directory.');
          const previousRole = STAFF_ROLES.has(data.developerPreviousRole) ? data.developerPreviousRole : payload.previousRole;
          if (!STAFF_ROLES.has(previousRole)) throw failure(400, 'Choose the staff role to restore for this existing Developer account.');
          transaction.set(targetRef, { role: previousRole, developerPreviousRole: api.deleteField(), developerRoleUpdatedAt: api.serverTimestamp() }, { merge: true });
        }
      });
      return response.status(200).json({ ok: true, data: { user: userRecord(await targetRef.get()) } });
    } catch (error) {
      if (error?.publicStatus) return fail(error.publicStatus, error.message);
      const code = String(error?.code ?? 'unknown');
      const safeCode = /^[a-zA-Z0-9/_-]{1,80}$/.test(code) ? code : 'unknown';
      console.error('Developer Console request failed', { action: payload.action, databaseScope, code: safeCode });
      if (['7', 'permission-denied', 'PERMISSION_DENIED', 'firestore/permission-denied'].includes(safeCode)) {
        return fail(503, `The server service account cannot access Firestore in the ${databaseScope} project. Grant it Cloud Datastore User (roles/datastore.user) access in that project, then retry.`);
      }
      // Never echo Firebase errors, project credentials, tokens, or private profile data.
      return fail(503, 'Developer Console could not complete this request. Check the server configuration and try again.');
    }
  };
}

export default createDeveloperConsoleHandler();
