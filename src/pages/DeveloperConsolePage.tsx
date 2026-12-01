import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import LegacyPage from './LegacyPage';
import { requireAuth } from '../lib/auth';
import { isDeveloper } from '../lib/app-config';
import { auth } from '../lib/firebase';
import { getStoredSchool } from '../lib/school-registry';
import { normalizeSchoolType, SCHOOL_TYPES, SCHOOL_TYPE_LABELS } from '../../shared/school-type.mjs';
import { normalizeSchoolBadges, SCHOOL_BADGES } from '../../shared/school-badges.mjs';
import { SchoolBadgeMedal } from '../components/SchoolBadges';
import { appPageHref, renderShell } from '../lib/shell';
import {
  developerConsoleListSchools, developerConsoleListUsers, developerConsoleSetDeveloperRole,
  developerConsoleUpdateSchool, type DeveloperConsoleSchool, type DeveloperConsoleUser, type DeveloperPreviousRole,
} from '../lib/developer-console-api';
import '../styles/pages/manage-users.css';
import '../styles/pages/developer-console.css';

const html = '<div class="app-shell"><div id="sidebarMount"></div><div class="main-area"><div id="topbarMount"></div><main class="page developer-console-page" id="developerConsoleRoot"></main></div></div>';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The operation could not be completed. Please try again.';
const restoreRoles: DeveloperPreviousRole[] = ['School Admin', 'Registrar', 'Teacher'];
const isRestoreRole = (value: unknown): value is DeveloperPreviousRole => restoreRoles.includes(value as DeveloperPreviousRole);

export default function DeveloperConsolePage() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  return <LegacyPage html={html} title="Developer Console" portalSelector="#developerConsoleRoot" onMount={() => {
    let active = true;
    void requireAuth().then(() => {
      if (!active) return;
      if (!isDeveloper()) {
        setError('The Developer Console is available only to Developer accounts.');
        window.location.replace(appPageHref('dashboard.html'));
        return;
      }
      renderShell('settings', 'Developer Console');
      setReady(true);
    }).catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }}>
    {ready ? <DeveloperConsoleWorkspace /> : <p className="developer-state" role={error ? 'alert' : 'status'}>{error || 'Checking Developer access…'}</p>}
  </LegacyPage>;
}

function ConsoleIcon({ users = false }: { users?: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    {users ? <><circle cx="9" cy="8" r="3.5" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 11a3.5 3.5 0 1 0 0-7M17 14a5 5 0 0 1 4 5v1" /></>
      : <><path d="m3 10 9-7 9 7v11H3V10Z" /><path d="M9 21v-8h6v8M8 9h8" /></>}
  </svg>;
}

export function DeveloperConsoleWorkspace() {
  const [schools, setSchools] = useState<DeveloperConsoleSchool[]>([]);
  const [schoolId, setSchoolId] = useState('');
  const [tab, setTab] = useState<'school' | 'users'>('school');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const activeSchool = schools.find(school => school.id === schoolId);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    void developerConsoleListSchools().then(result => {
      if (!active) return;
      setSchools(result);
      const currentId = getStoredSchool()?.id;
      setSchoolId(selected => result.some(school => school.id === selected) ? selected
        : result.some(school => school.id === currentId) ? currentId! : result[0]?.id || '');
    }).catch(error => { if (active) setError(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const link = (event.target as Element)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.pathname === location.pathname && destination.search === location.search) return;
      if (!window.confirm('Discard the unsaved school information and leave this page?')) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', leave, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leave, true); };
  }, [dirty]);

  function updateDirty(next: boolean) { dirtyRef.current = next; setDirty(next); }
  function changeSchool(next: string) {
    if (next === schoolId || busy) return;
    if (dirtyRef.current && !window.confirm('Discard the unsaved school information and switch schools?')) return;
    updateDirty(false); setSchoolId(next);
  }
  function reloadSchools() {
    if (busy) return;
    if (dirtyRef.current && !window.confirm('Discard the unsaved school information and reload the registered schools?')) return;
    updateDirty(false); setReload(value => value + 1);
  }
  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (busy) return;
    let next: number | undefined;
    if (['ArrowRight', 'ArrowDown'].includes(event.key)) next = (index + 1) % 2;
    if (['ArrowLeft', 'ArrowUp'].includes(event.key)) next = (index + 1) % 2;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = 1;
    if (next === undefined) return;
    event.preventDefault(); setTab(next === 0 ? 'school' : 'users');
    document.getElementById(next === 0 ? 'developerSchoolTab' : 'developerUsersTab')?.focus();
  }

  return <>
    <div className="page-header"><div><h1>Developer Console</h1><p className="desc">Manage school information and Developer access across registered schools.</p></div></div>
    {loading ? <div className="developer-state" role="status"><span className="admin-spinner" aria-hidden="true" />Loading registered schools…</div>
      : error ? <div className="developer-state developer-error" role="alert"><p>{error}</p><button type="button" className="btn btn-secondary" onClick={() => setReload(value => value + 1)}>Try again</button></div>
        : !schools.length ? <p className="developer-state" role="status">No registered schools are available.</p>
          : <>
            <section className="panel developer-school-picker" aria-label="School selection">
              <label htmlFor="developerSchoolSelect"><strong>Selected school</strong><span>Changes apply to this school only.</span></label>
              <select id="developerSchoolSelect" value={schoolId} disabled={busy} onChange={event => changeSchool(event.target.value)}>
                {schools.map(school => <option key={school.id} value={school.id}>{school.name} ({school.id}){school.enabled ? '' : ' — Disabled'}</option>)}
              </select>
              <button className="btn btn-secondary" type="button" disabled={busy} onClick={reloadSchools}>Reload schools</button>
            </section>
            <div className="admin-workspace">
              <nav className="admin-section-nav" aria-label="Developer Console sections">
                <span className="admin-nav-heading">Workspace</span>
                <div className="admin-section-tabs" role="tablist" aria-label="Developer Console sections">
                  {([{ id: 'school', label: 'School Information', detail: 'Profile, branding & services' }, { id: 'users', label: 'User Management', detail: 'Assign Developer access' }] as const).map((item, index) => <button
                    key={item.id} id={item.id === 'school' ? 'developerSchoolTab' : 'developerUsersTab'} type="button" role="tab"
                    aria-selected={tab === item.id} aria-controls={item.id === 'school' ? 'developerSchoolPanel' : 'developerUsersPanel'}
                    tabIndex={tab === item.id ? 0 : -1} disabled={busy} onClick={() => setTab(item.id)} onKeyDown={event => navigateTabs(event, index)}>
                    <span className="admin-nav-icon"><ConsoleIcon users={item.id === 'users'} /></span>
                    <span className="admin-nav-copy"><strong>{item.label}</strong><small>{item.detail}</small></span>
                    <span className="admin-nav-indicator" aria-hidden="true" />
                  </button>)}
                </div>
                <div className="admin-nav-note">Developer tools</div>
              </nav>
              <div className="admin-section-content">
                <section className="admin-section-panel" id="developerSchoolPanel" role="tabpanel" aria-labelledby="developerSchoolTab" tabIndex={0} hidden={tab !== 'school'}>
                  {activeSchool && <SchoolInformationEditor key={activeSchool.id} school={activeSchool} onDirty={updateDirty} onBusy={setBusy} onSaved={saved => setSchools(current => current.map(school => school.id === saved.id ? saved : school))} />}
                </section>
                <section className="admin-section-panel" id="developerUsersPanel" role="tabpanel" aria-labelledby="developerUsersTab" tabIndex={0} hidden={tab !== 'users'}>
                  {activeSchool && tab === 'users' && <DeveloperUserManagement key={activeSchool.id} school={activeSchool} onBusy={setBusy} />}
                </section>
              </div>
            </div>
          </>}
  </>;
}

interface FieldDefinition { path: string; label: string; type?: 'email' | 'url' | 'tel'; required?: boolean; hint?: string; pattern?: string; maxLength?: number; }
const fieldSections: { title: string; description: string; fields: FieldDefinition[] }[] = [
  { title: 'School identity', description: 'School names and the workspace identity shown throughout E-Dash.', fields: [
    { path: 'name', label: 'School name', required: true }, { path: 'nickname', label: 'Short name', required: true },
    { path: 'projectName', label: 'Workspace name' },
    { path: 'projectNameMeaning', label: 'Workspace name meaning', maxLength: 160, hint: 'What the workspace name stands for. Shown below it on sign-in and on the school card.' },
    { path: 'tagline', label: 'Tagline' },
  ] },
  { title: 'School details', description: 'Official school identification, location, and contact information.', fields: [
    { path: 'schoolInfo.id', label: 'Official school ID', hint: 'Preserves leading zeros.' },
    { path: 'schoolInfo.region', label: 'Region' }, { path: 'schoolInfo.divisionOffice', label: 'Division office' },
    { path: 'schoolInfo.district', label: 'District' }, { path: 'schoolInfo.schoolAddr', label: 'School address' },
    { path: 'schoolInfo.zipCode', label: 'ZIP code' }, { path: 'schoolInfo.contactNumber', label: 'Contact number', type: 'tel' },
    { path: 'schoolInfo.email', label: 'School email', type: 'email' }, { path: 'schoolInfo.fbPage', label: 'Facebook page' },
  ] },
  { title: 'School head', description: 'School leadership and contact details.', fields: [
    { path: 'schoolHead.name', label: 'Full name' }, { path: 'schoolHead.position', label: 'Position' },
    { path: 'schoolHead.email', label: 'Email address', type: 'email' }, { path: 'schoolHead.phoneNumber', label: 'Phone number', type: 'tel' },
  ] },
  { title: 'Branding', description: 'School visuals used by the selection page and workspace.', fields: [
    { path: 'colorGradientTag', label: 'Brand color', hint: 'Use a six-digit hex color, such as #50A61E.', pattern: '#[0-9a-fA-F]{6}' },
    { path: 'logoUrl', label: 'Logo URL', required: true, hint: 'An HTTPS URL or a local asset path, such as /assets/edash/edash.webp.' },
    { path: 'videoUrl', label: 'Video URL', hint: 'An HTTPS URL or a local asset path.' },
  ] },
  { title: 'Firebase web configuration', description: 'Public web app configuration for this school’s Firebase project.', fields: [
    { path: 'firebaseConfig.apiKey', label: 'API key', required: true }, { path: 'firebaseConfig.authDomain', label: 'Auth domain', required: true },
    { path: 'firebaseConfig.projectId', label: 'Project ID', required: true }, { path: 'firebaseConfig.storageBucket', label: 'Storage bucket' },
    { path: 'firebaseConfig.messagingSenderId', label: 'Messaging sender ID' }, { path: 'firebaseConfig.appId', label: 'App ID', required: true },
    { path: 'firebaseConfig.measurementId', label: 'Measurement ID', hint: 'Optional Google Analytics measurement ID.' },
  ] },
  { title: 'Service integrations', description: 'School-specific service endpoints.', fields: [
    { path: 'auditLogApiUrl', label: 'Audit log API URL', type: 'url' }, { path: 'feedbackApiUrl', label: 'Feedback API URL', type: 'url' },
  ] },
];

function readField(school: DeveloperConsoleSchool, path: string): string {
  const [group, field] = path.split('.');
  const value = field ? (school[group] as Record<string, unknown> | undefined)?.[field] : school[group];
  return value == null ? '' : String(value);
}

function SchoolInformationEditor({ school, onDirty, onBusy, onSaved }: {
  school: DeveloperConsoleSchool; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void; onSaved: (school: DeveloperConsoleSchool) => void;
}) {
  const [draft, setDraft] = useState(school);
  const [saved, setSaved] = useState(school);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onDirty(dirty); }, [dirty]);

  function updateField(path: string, value: string | boolean) {
    const [group, field] = path.split('.');
    setDraft(current => field ? { ...current, [group]: { ...(current[group] as Record<string, unknown> || {}), [field]: value } } : { ...current, [group]: value });
    setError(''); setStatus('');
  }
  const badgeIds = new Set(normalizeSchoolBadges(draft.badges));
  function toggleBadge(id: string, checked: boolean) {
    setDraft(current => {
      const ids = normalizeSchoolBadges(current.badges);
      return { ...current, badges: normalizeSchoolBadges(checked ? [...ids, id] : ids.filter(value => value !== id)) };
    });
    setError(''); setStatus('');
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || busyRef.current) return;
    if ((!draft.enabled && saved.enabled) || draft.firebaseConfig.projectId !== saved.firebaseConfig.projectId) {
      const detail = !draft.enabled && saved.enabled ? 'This school will no longer appear in school selection.' : 'This school will connect to a different Firebase project.';
      if (!window.confirm(`Save changes to ${saved.name}? ${detail}`)) return;
    }
    busyRef.current = true; setBusy(true); onBusy(true); setError(''); setStatus('Saving school information…');
    try {
      const result = await developerConsoleUpdateSchool(draft);
      if (!mounted.current) return;
      setDraft(result); setSaved(result); onSaved(result); onDirty(false);
      setStatus('School information saved.');
    } catch (error) { if (mounted.current) { setError(errorMessage(error)); setStatus('Save could not be confirmed. Reload schools to check the saved information.'); } }
    finally { busyRef.current = false; if (mounted.current) { setBusy(false); onBusy(false); } }
  }

  return <form className="developer-school-form" onSubmit={save}>
    <div className="admin-section-label"><div><h2>School Information</h2><small>Update the registered information for {saved.name}.</small></div></div>
    <fieldset className="panel developer-fieldset" disabled={busy}>
      <legend>Registration and availability</legend>
      <div className="developer-field-grid">
        <label className="developer-field"><span>Registry ID</span><input value={draft.id} readOnly /><small>The school’s permanent registry key.</small></label>
        <label className="developer-field"><span>School type</span><select name="schoolType" value={normalizeSchoolType(draft.schoolType) || ''} onChange={event => updateField('schoolType', event.target.value)} required>
          {!normalizeSchoolType(draft.schoolType) && <option value="">Choose a supported school type</option>}
          {SCHOOL_TYPES.map(type => <option key={type} value={type}>{SCHOOL_TYPE_LABELS[type]}</option>)}
        </select><small>Determines the grade levels and default curriculum for this school.</small></label>
        <label className="developer-check"><input type="checkbox" checked={draft.enabled} onChange={event => updateField('enabled', event.target.checked)} /><span><strong>School enabled</strong><small>Allow this school to appear in school selection.</small></span></label>
        <label className="developer-check"><input type="checkbox" checked={draft.canUseEduAI === true} onChange={event => updateField('canUseEduAI', event.target.checked)} /><span><strong>Enable EduAI</strong><small>Make EduAI available to this school.</small></span></label>
        <label className="developer-field"><span>Registration date</span><input name="registeredAt" type="date" value={typeof draft.registeredAt === 'string' ? draft.registeredAt : ''} onChange={event => updateField('registeredAt', event.target.value)} /><small>School selection lists schools from the oldest registration to the newest. Schools without a date appear last.</small></label>
      </div>
    </fieldset>
    <fieldset className="panel developer-fieldset" disabled={busy}>
      <legend>Badges</legend>
      <p className="developer-section-description">Badges appear on this school’s card in school selection. Visitors hover or tap a badge to read what it means.</p>
      <div className="developer-badge-grid">{SCHOOL_BADGES.map(badge => <label className="developer-badge-option" key={badge.id}>
        <input type="checkbox" name="badges" value={badge.id} checked={badgeIds.has(badge.id)} onChange={event => toggleBadge(badge.id, event.target.checked)} />
        <SchoolBadgeMedal id={badge.id} />
        <span><strong>{badge.label}</strong><small>{badge.description}</small></span>
      </label>)}</div>
    </fieldset>
    {fieldSections.map(section => <fieldset key={section.title} className="panel developer-fieldset" disabled={busy}>
      <legend>{section.title}</legend><p className="developer-section-description">{section.description}</p>
      <div className="developer-field-grid">{section.fields.map(field => <label className="developer-field" key={field.path}>
        <span>{field.label}{field.required && <span aria-hidden="true"> *</span>}</span>
        <input name={field.path} type={field.type || 'text'} value={readField(draft, field.path)} required={field.required} pattern={field.pattern || (field.type === 'url' ? 'https://.*' : undefined)} maxLength={field.maxLength ?? (field.path === 'schoolInfo.fbPage' ? undefined : field.type === 'url' || field.path.endsWith('Url') ? 2048 : 500)} onChange={event => updateField(field.path, event.target.value)} autoComplete="off" spellCheck={false} />
        {field.hint && <small>{field.hint}</small>}
      </label>)}</div>
    </fieldset>)}
    <div className="panel developer-save-bar">
      <div aria-live="polite">{error && <p className="developer-error" role="alert">{error}</p>}<p className="developer-status" role="status">{status || (dirty ? 'Unsaved changes' : 'All changes saved')}</p></div>
      <div className="developer-actions"><button className="btn btn-secondary" type="button" disabled={!dirty || busy} onClick={() => { setDraft(saved); setError(''); setStatus('Changes discarded.'); }}>Discard changes</button><button className="btn btn-primary" type="submit" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save school information'}</button></div>
    </div>
  </form>;
}

export function DeveloperUserManagement({ school, onBusy }: { school: DeveloperConsoleSchool; onBusy: (busy: boolean) => void }) {
  const [users, setUsers] = useState<DeveloperConsoleUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [busyUid, setBusyUid] = useState('');
  const [fallbackRoles, setFallbackRoles] = useState<Record<string, DeveloperPreviousRole>>({});
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const visibleUsers = users.filter(user => `${user.name || ''} ${user.email || ''} ${user.uid} ${user.role} ${user.status}`.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    void developerConsoleListUsers(school.id, school.revision).then(result => { if (active) setUsers(result); })
      .catch(error => { if (active) setError(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [school.id, school.revision, reload]);

  function isSelf(user: DeveloperConsoleUser) {
    return user.uid === auth.currentUser?.uid && school.firebaseConfig.projectId === auth.app?.options?.projectId;
  }
  async function changeRole(user: DeveloperConsoleUser) {
    if (busyRef.current || isSelf(user)) return;
    const elevate = user.role !== 'Developer';
    const restoreRole = isRestoreRole(user.previousRole) ? user.previousRole : fallbackRoles[user.uid] || 'School Admin';
    const action = elevate ? 'grant Developer access to' : 'remove Developer access from';
    const result = elevate ? 'They will be able to manage all registered schools through the Developer Console.' : `Their role will return to ${restoreRole}.`;
    if (!window.confirm(`For ${school.name}, ${action} ${user.name || user.email || user.uid}?\n\n${result}`)) return;
    busyRef.current = true; setBusyUid(user.uid); onBusy(true); setError(''); setStatus('Updating Developer access…');
    try {
      const updated = await developerConsoleSetDeveloperRole({
        schoolId: school.id, userId: user.uid, developer: elevate,
        ...(elevate ? {} : { previousRole: restoreRole }), expectedRole: user.role,
        expectedSchoolRevision: school.revision, expectedUserRevision: user.revision,
      });
      if (!mounted.current) return;
      setUsers(current => current.map(item => item.uid === updated.uid ? updated : item));
      setStatus(`Developer access ${elevate ? 'granted to' : 'removed from'} ${user.name || user.email || user.uid}.`);
    } catch (error) { if (mounted.current) { setError(errorMessage(error)); setStatus('Unable to confirm Developer access. Refresh the directory to check this account, or reload schools if the school registration changed.'); } }
    finally { busyRef.current = false; if (mounted.current) { setBusyUid(''); onBusy(false); } }
  }

  return <>
    <div className="admin-section-label"><div><h2>User Management</h2><small>Assign Developer access to accounts registered with {school.name}.</small></div></div>
    <section className="panel developer-user-panel">
      <p className="developer-section-description">Developer accounts can edit registered schools and manage Developer access. Other account details and staff permissions are managed in the Admin Console.</p>
      <div className="developer-user-toolbar"><label className="developer-field"><span>Search accounts</span><input type="search" value={query} placeholder="Name, email, role, or user ID" onChange={event => setQuery(event.target.value)} /></label><button type="button" className="btn btn-secondary" disabled={loading || !!busyUid} onClick={() => setReload(value => value + 1)}>Refresh directory</button></div>
      {error && <p className="developer-error" role="alert">{error}</p>}
      <p className="developer-status" role="status">{status}</p>
      {loading ? <div className="developer-state" role="status"><span className="admin-spinner" aria-hidden="true" />Loading school accounts…</div>
        : <div className="developer-table-scroll"><table className="developer-user-table"><caption className="visually-hidden">Accounts for {school.name}</caption><thead><tr><th scope="col">Account</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Developer access</th></tr></thead><tbody>
          {!visibleUsers.length ? <tr><td colSpan={4} className="developer-empty">{users.length ? 'No accounts match your search.' : error ? 'The school account directory could not be loaded.' : 'No school accounts found.'}</td></tr>
            : visibleUsers.map(user => {
              const developer = user.role === 'Developer';
              const self = isSelf(user);
              const eligible = user.status === 'Active' && isRestoreRole(user.role);
              return <tr key={user.uid}><td><strong>{user.name || 'Unnamed account'}</strong><span>{user.email || 'No email address'}</span><small>{user.uid}</small></td><td><span className={developer ? 'developer-role-badge' : ''}>{user.role}</span></td><td>{user.status}</td><td>
                {self ? <span className="developer-current-account">Your account</span> : <div className="developer-role-actions">
                  {developer && !isRestoreRole(user.previousRole) && <label className="developer-field"><span>Restore role</span><select aria-label={`Restore role for ${user.name || user.email || user.uid}`} value={fallbackRoles[user.uid] || 'School Admin'} disabled={!!busyUid} onChange={event => setFallbackRoles(current => ({ ...current, [user.uid]: event.target.value as DeveloperPreviousRole }))}>{restoreRoles.map(role => <option key={role}>{role}</option>)}</select></label>}
                  {developer && isRestoreRole(user.previousRole) && <small>Restores {user.previousRole}</small>}
                  <button type="button" className={`btn ${developer ? 'btn-secondary' : 'btn-primary'}`} disabled={!!busyUid || (!developer && !eligible)} onClick={() => void changeRole(user)}>{busyUid === user.uid ? 'Updating…' : developer ? 'Remove Developer access' : 'Grant Developer access'}</button>
                  {!developer && !eligible && <small>Only active staff accounts can be elevated.</small>}
                </div>}
              </td></tr>;
            })}
        </tbody></table></div>}
    </section>
  </>;
}
