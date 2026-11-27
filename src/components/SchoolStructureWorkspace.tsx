import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { fsGetLearners, fsGetSchoolYears, fsGetSections } from '../lib/firestore-api';
import { getSchoolStructureConfig, saveSchoolStructureConfig } from '../lib/school-structure-store';
import type { LearnerFieldDefinition, ReportTemplate, SchoolStructureConfig } from '../lib/school-structure-config';
import { APP_CONFIG } from '../lib/app-config';
import { analyzeDataQuality, buildLearnerReport, previewRollover, runSchoolRollover, reportCsv, type QualityIssue } from '../lib/school-operations';
import '../styles/components/school-structure-workspace.css';

const categories = [
  ['academic', 'Academic setup', 'Years, sections, grading and curriculum'],
  ['fields', 'Learner fields', 'Additional information collected by your school'],
  ['programs', 'Program tagging', 'Built-in and school-defined programs'],
  ['imports', 'Import templates', 'Reusable spreadsheet column mappings'],
  ['rollover', 'Year rollover', 'Review and carry records into a new year'],
  ['quality', 'Data quality', 'Find incomplete or inconsistent records'],
  ['reports', 'Report builder', 'Saved fields, filters and groupings'],
] as const;
type Category = typeof categories[number][0];
type WorkspaceIconName = Category | 'plus' | 'check' | 'shield' | 'refresh';
function WorkspaceIcon({ name }: { name: WorkspaceIconName }) {
  const paths: Record<WorkspaceIconName, ReactNode> = {
    academic: <><path d="m3 9 9-5 9 5-9 5-9-5Z" /><path d="M7 12v5c3 2 7 2 10 0v-5M21 9v7" /></>,
    fields: <><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h3M8 16h8" /></>,
    programs: <><path d="M20 13 12 21 3 12V3h9l8 8a1.4 1.4 0 0 1 0 2Z" /><circle cx="8" cy="8" r="1.5" /></>,
    imports: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" /><path d="M14 3v6h6M12 12v6m-3-3 3 3 3-3" /></>,
    rollover: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18m-13 5h8m-3-3 3 3-3 3" /></>,
    quality: <><path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z" /><path d="m8 12 3 3 5-6" /></>,
    reports: <><path d="M4 3v17h17M9 15v-4m5 4V7m5 8v-5" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    check: <path d="m5 12 4 4L19 6" />,
    shield: <><path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z" /><path d="m9 12 2 2 4-4" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function SectionHeading({ category, id, title, description, badge }: { category: Category; id: string; title: string; description: string; badge?: string }) {
  return <header className="school-workspace-section-heading"><span className="school-workspace-section-icon"><WorkspaceIcon name={category} /></span><div><h3 id={id}>{title}</h3><p>{description}</p></div>{badge && <span className="school-workspace-badge" data-tone="blue">{badge}</span>}</header>;
}
function EmptyState({ category, title, children }: { category: Category; title: string; children: ReactNode }) {
  return <div className="school-workspace-empty"><span><WorkspaceIcon name={category} /></span><h4>{title}</h4><p>{children}</p></div>;
}
const gradeLevels: readonly string[] = APP_CONFIG.gradeLevels;
type SchoolSection = { gradeLevel: string; section: string };
function promotionPlacements(sections: SchoolSection[]) {
  return sections.flatMap(source => {
    const index = gradeLevels.indexOf(source.gradeLevel);
    if (index < 0 || index >= gradeLevels.length - 1) return [];
    const grade = gradeLevels[index + 1];
    const choices = sections.filter(section => section.gradeLevel === grade);
    return [{ key: `${source.gradeLevel}::${source.section}`, source, grade, choices }];
  });
}
function defaultPlacements(sections: SchoolSection[]) {
  return Object.fromEntries(promotionPlacements(sections).map(row => [row.key,
    row.choices.find(section => section.section === row.source.section)?.section || (row.choices.length === 1 ? row.choices[0].section : ''),
  ]));
}
const errorText = (value: unknown) => value instanceof Error ? value.message : 'The operation failed. Please try again.';
const baseReportFields = [
  ['learnerId', 'LRN'], ['name', 'Learner name'], ['firstName', 'First name'], ['lastName', 'Last name'],
  ['gender', 'Gender'], ['birthDate', 'Birthdate'], ['gradeLevel', 'Grade level'], ['section', 'Section'],
  ['guardian', 'Guardian'], ['contact', 'Contact number'], ['enrollmentStatus', 'Enrollment status'],
];
function newId(prefix: string, label: string) {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'item';
  return `${prefix}_${slug}_${Math.random().toString(36).slice(2, 8)}`;
}
function download(contents: string, filename: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


export default function SchoolStructureWorkspace() {
  const [category, setCategory] = useState<Category>('academic');
  const [config, setConfig] = useState<SchoolStructureConfig | null>(null);
  const [saved, setSaved] = useState<SchoolStructureConfig | null>(null);
  const [years, setYears] = useState<string[]>([]);
  const [year, setYear] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldType, setFieldType] = useState<LearnerFieldDefinition['type']>('text');
  const [fieldOptions, setFieldOptions] = useState('');
  const [fieldRequired, setFieldRequired] = useState(false);
  const [programLabel, setProgramLabel] = useState('');
  const [programColor, setProgramColor] = useState('#2563eb');
  const [targetYear, setTargetYear] = useState('');
  const [includeLearners, setIncludeLearners] = useState(false);
  const [rolloverSections, setRolloverSections] = useState<SchoolSection[]>([]);
  const [placements, setPlacements] = useState<Record<string, string>>({});
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [sectionsError, setSectionsError] = useState('');
  const [rollover, setRollover] = useState<Awaited<ReturnType<typeof previewRollover>> | null>(null);
  const [issues, setIssues] = useState<QualityIssue[] | null>(null);
  const [qualityLimit, setQualityLimit] = useState(50);
  const [qualityFilter, setQualityFilter] = useState('all');
  const [qualitySort, setQualitySort] = useState('severity');
  const [qualitySearch, setQualitySearch] = useState('');
  const [report, setReport] = useState<ReportTemplate>({ id: '', name: '', fields: ['learnerId', 'name', 'gradeLevel', 'section'], filters: {}, groupBy: '' });
  const [reportPreview, setReportPreview] = useState<ReturnType<typeof buildLearnerReport> | null>(null);
  const mounted = useRef(false);
  const operation = useRef(false);
  const dirty = !!config && !!saved && JSON.stringify(config) !== JSON.stringify(saved);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError('');
    void Promise.all([getSchoolStructureConfig(), fsGetSchoolYears()]).then(([value, schoolYears]) => {
      if (!active) return;
      setConfig(value); setSaved(value);
      const entries = schoolYears as { schoolYear: string; isCurrent?: boolean }[];
      const selected = entries.find(item => item.isCurrent)?.schoolYear || entries[0]?.schoolYear || '';
      setYears(entries.map(item => item.schoolYear)); setYear(selected);
      if (selected) setTargetYear(`${Number(selected.slice(0, 4)) + 1}-${Number(selected.slice(5)) + 1}`);
    }).catch(value => { if (active) setLoadError(errorText(value)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);
  useEffect(() => {
    const original = document.getElementById('adminAcademicConfiguration');
    if (original) original.hidden = category !== 'academic';
    return () => { if (original) original.hidden = false; };
  }, [category]);
  useEffect(() => {
    if (category !== 'rollover' || !year) return;
    let active = true;
    setSectionsLoading(true); setSectionsError(''); setRolloverSections([]); setRollover(null);
    void fsGetSections(year).then((values: SchoolSection[]) => {
      if (active) { setRolloverSections(values); setPlacements(defaultPlacements(values)); }
    }).catch(value => { if (active) setSectionsError(errorText(value)); })
      .finally(() => { if (active) setSectionsLoading(false); });
    return () => { active = false; };
  }, [category, year]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const leave = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const link = (event.target as Element)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.pathname === location.pathname && destination.search === location.search) return;
      if (!window.confirm('Discard your unsaved school configuration and leave this page?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', leave, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', leave, true); };
  }, [dirty]);

  async function act(task: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError(''); setStatus('');
    try { await task(); }
    catch (value) { if (mounted.current) setError(errorText(value)); }
    finally { operation.current = false; if (mounted.current) setBusy(false); }
  }
  function patch(value: Partial<SchoolStructureConfig>) { if (config) setConfig({ ...config, ...value }); }
  async function persist(next: SchoolStructureConfig) {
    const value = await saveSchoolStructureConfig(next);
    if (mounted.current) { setConfig(value); setSaved(value); setStatus('School configuration saved for everyone in this school.'); }
  }
  function addField(event: FormEvent) {
    event.preventDefault(); if (!config || !fieldLabel.trim()) return;
    const options = fieldOptions.split(',').map(value => value.trim()).filter(Boolean);
    if (fieldType === 'select' && options.length < 2) { setError('Provide at least two choices, separated by commas.'); return; }
    patch({ learnerFields: [...config.learnerFields, { id: newId('custom', fieldLabel), label: fieldLabel.trim(), type: fieldType, options: fieldType === 'select' ? options : [], required: fieldRequired, active: true }] });
    setFieldLabel(''); setFieldOptions(''); setFieldRequired(false); setError('');
  }
  function addProgram(event: FormEvent) {
    event.preventDefault(); if (!config || !programLabel.trim()) return;
    patch({ programs: [...config.programs, { id: newId('program', programLabel), label: programLabel.trim(), active: true, color: programColor }] });
    setProgramLabel(''); setProgramColor('#2563eb');
  }
  function changeYear(value: string) { setYear(value); setRollover(null); setIssues(null); setReportPreview(null); }
  async function refreshYears() {
    const values = await fsGetSchoolYears() as { schoolYear: string }[];
    const sections = category === 'rollover' && year ? await fsGetSections(year) as SchoolSection[] : null;
    if (mounted.current) {
      setYears(values.map(item => item.schoolYear)); setStatus('School-year list refreshed.');
      if (sections) { setRolloverSections(sections); setPlacements(defaultPlacements(sections)); setSectionsError(''); setRollover(null); }
    }
  }
  const reportFields = [...baseReportFields, ...(config?.learnerFields.map(field => [`extra.${field.id}`, field.label]) || []), ...(config?.programs.map(program => [program.legacyField || `program.${program.id}`, program.label]) || [])];
  const selectCategory = (next: Category) => { setCategory(next); setError(''); setStatus(''); };
  const fieldTypeNames = { text: 'Text', number: 'Number', date: 'Date', select: 'Dropdown', boolean: 'Yes / No' };

  return <div className="school-workspace">
    <header className="school-workspace-hero">
      <div className="school-workspace-hero-copy"><span className="school-workspace-eyebrow">School administration</span><h2>School structure</h2><p>Academic foundations, learner records and school operations. Connected in one workspace.</p><div className="school-workspace-hero-meta"><WorkspaceIcon name="shield" /><span>Settings apply across your school</span></div></div>
      <div className="school-workspace-context"><span><WorkspaceIcon name="academic" />Academic years</span><strong>{loading ? '—' : years.length}</strong><small>Available in this school</small></div>
    </header>
    <div className="school-workspace-overview" aria-label="School configuration overview">
      {([
        ['fields', 'Learner fields', config?.learnerFields.filter(field => field.active).length, 'Active custom fields'],
        ['programs', 'Programs', config?.programs.filter(program => program.active).length, 'Available for tagging'],
        ['imports', 'Import templates', config?.importTemplates.length, 'Reusable column mappings'],
        ['reports', 'Report templates', config?.reportTemplates.length, 'Saved reporting layouts'],
      ] as const).map(([id, label, count, detail]) => <button key={id} type="button" className="school-workspace-metric" onClick={() => selectCategory(id)}><span className="school-workspace-metric-icon" data-category={id}><WorkspaceIcon name={id} /></span><div><small>{label}</small><strong>{loading || !config ? '—' : count}</strong><span>{detail}</span></div></button>)}
    </div>
    <div className="school-workspace-navigation">
      {(['Configuration', 'Operations'] as const).map((group, index) => <div key={group} className="school-workspace-nav-group"><span className="school-workspace-nav-heading">{group}</span><nav className="school-workspace-nav" aria-label={`${group} categories`}>{categories.slice(index * 4, index * 4 + 4).map(([id, label, detail]) => <button key={id} type="button" aria-current={category === id ? 'page' : undefined} onClick={() => selectCategory(id)}><span className="school-workspace-nav-icon"><WorkspaceIcon name={id} /></span><span className="school-workspace-nav-copy"><strong>{label}</strong><span>{detail}</span></span></button>)}</nav></div>)}
    </div>
    <div className="school-workspace-content" aria-busy={busy || loading}>
      {error && <p className="school-workspace-error" role="alert">{error}</p>}
      {status && <p className="school-workspace-status" role="status">{status}</p>}
      {dirty && ['rollover', 'quality', 'reports'].includes(category) && <p role="status">Save the pending school configuration before running operations with these definitions.</p>}
      {loading && <p className="school-workspace-loading" role="status"><span aria-hidden="true" />Loading school configuration…</p>}
      {loadError && <div role="alert" className="school-workspace-error"><p>{loadError}</p><button type="button" className="btn btn-secondary" onClick={() => setReload(value => value + 1)}>Retry configuration</button></div>}
      {category === 'academic' && <section className="school-workspace-intro"><SectionHeading category="academic" id="schoolAcademicTitle" title="Academic setup" description="Manage school years, class directories, grading rules and curriculum subjects below." /><div className="school-workspace-info"><WorkspaceIcon name="shield" /><p>Academic settings flow through to learner placement, assessments and reporting.</p></div></section>}
      {config && !loading && !loadError && <>
        {category === 'fields' && <section className="school-workspace-section" aria-labelledby="schoolFieldsTitle">
          <SectionHeading category="fields" id="schoolFieldsTitle" title="Learner fields" description="Create school-specific learner information fields. Built-in learner fields stay fixed." badge={`${config.learnerFields.length} custom`} />
          <form className="school-workspace-form school-workspace-create-panel" onSubmit={addField}><div className="school-workspace-form-heading"><WorkspaceIcon name="plus" /><strong>Create a learner field</strong><span>Add information such as transportation or support needs.</span></div><label>Field label<input value={fieldLabel} placeholder="e.g. Transportation" onChange={event => setFieldLabel(event.target.value)} maxLength={80} required disabled={busy} /></label><label>Field type<select value={fieldType} onChange={event => setFieldType(event.target.value as LearnerFieldDefinition['type'])} disabled={busy}><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="select">Select</option><option value="boolean">Yes / No</option></select></label>{fieldType === 'select' && <label>Choices, separated by commas<input value={fieldOptions} onChange={event => setFieldOptions(event.target.value)} disabled={busy} /></label>}<button className="btn btn-primary" disabled={busy}>Add field</button></form>
          <div className="school-workspace-list">{config.learnerFields.map(field => <article className="school-workspace-definition-row" key={field.id}><div className="school-workspace-definition-main"><label>Field label<input value={field.label} disabled={busy} onChange={event => patch({ learnerFields: config.learnerFields.map(item => item.id === field.id ? { ...item, label: event.target.value } : item) })} /></label><small>{field.type}{field.required ? ' (required)' : ''}</small></div><button type="button" className="btn btn-secondary" disabled={busy || !!field.builtin} onClick={() => { if (window.confirm(`Delete ${field.label}? Saved values remain in existing learner records.`)) patch({ learnerFields: config.learnerFields.filter(item => item.id !== field.id) }); }}>Delete field</button></article>)}</div>
          <div className="school-workspace-info"><WorkspaceIcon name="shield" /><p>Built-in learner fields are fixed. Deleting a custom field removes it from forms and reports; previously saved values remain on learner records.</p></div>
        </section>}
        {category === 'programs' && <section className="school-workspace-section" aria-labelledby="schoolProgramsTitle">
          <SectionHeading category="programs" id="schoolProgramsTitle" title="Program tagging" description="Active school programs appear as learner tags and sidebar destinations." badge={`${config.programs.filter(program => program.active).length} active`} />
          <form className="school-workspace-form school-workspace-create-panel" onSubmit={addProgram}><div className="school-workspace-form-heading"><WorkspaceIcon name="plus" /><strong>Create a school program</strong><span>Add a program and choose its tag color.</span></div><label>Program name<input value={programLabel} placeholder="e.g. Reading enrichment" onChange={event => setProgramLabel(event.target.value)} maxLength={80} required disabled={busy} /></label><label>Tag color<input aria-label="New program tag color" type="color" value={programColor} onChange={event => setProgramColor(event.target.value)} disabled={busy} /></label><button className="btn btn-primary" disabled={busy}>Add program</button></form>
          <div className="school-workspace-list">{config.programs.map(program => <article className="school-workspace-definition-row" key={program.id} data-active={program.active}><span className="school-workspace-definition-icon" style={program.color ? { color: program.color } : undefined}><WorkspaceIcon name="programs" /></span><div className="school-workspace-definition-main"><label>Program label<input value={program.label} disabled={busy || !!program.legacyField} onChange={event => patch({ programs: config.programs.map(item => item.id === program.id ? { ...item, label: event.target.value } : item) })} /></label><small>{program.legacyField ? 'Built-in program (fixed)' : 'School-defined program'}</small>{!program.legacyField && <label>Tag color<input aria-label={`${program.label} tag color`} type="color" value={program.color || '#2563eb'} disabled={busy} onChange={event => patch({ programs: config.programs.map(item => item.id === program.id ? { ...item, color: event.target.value } : item) })} /></label>}</div><span className="school-workspace-badge">{program.legacyField ? 'Built-in program' : 'School program'}</span>{!program.legacyField && <div className="school-workspace-definition-controls"><label className="school-workspace-check"><input type="checkbox" checked={program.active} disabled={busy} onChange={event => patch({ programs: config.programs.map(item => item.id === program.id ? { ...item, active: event.target.checked } : item) })} />Active</label><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { if (window.confirm(`Delete ${program.label}? Existing learner records keep the stored tag ID.`)) patch({ programs: config.programs.filter(item => item.id !== program.id) }); }}>Delete</button></div>}</article>)}</div>
          <div className="school-workspace-info"><WorkspaceIcon name="shield" /><p>Built-in programs cannot be edited or removed. Deleting a custom definition preserves tag IDs already saved on learners.</p></div>
        </section>}
        {category === 'imports' && <section className="school-workspace-section" aria-labelledby="schoolImportsTitle">
          <SectionHeading category="imports" id="schoolImportsTitle" title="Import templates" description="Use consistent spreadsheet mappings every time you import. Create and save templates in Learner Masterlist / Import Learners." badge={`${config.importTemplates.length} saved`} />
          <div className="school-workspace-list">{config.importTemplates.length ? config.importTemplates.map(template => <article className="school-workspace-definition-row" key={template.id}><span className="school-workspace-definition-icon"><WorkspaceIcon name="imports" /></span><div className="school-workspace-definition-main"><strong>{template.name}</strong><p>{Object.values(template.mappings).filter(Boolean).length} mapped columns · {template.dateOrder.toUpperCase()} dates · {template.headerRows || 'Automatic'} header depth</p><details><summary>View column mappings</summary><ul>{Object.entries(template.mappings).map(([source, target]) => <li key={source}>{source}: {target || 'Ignored'}</li>)}</ul></details></div><button className="btn btn-secondary" type="button" disabled={busy} onClick={() => { if (window.confirm(`Remove the saved template “${template.name}”? Imported learners are unaffected.`)) patch({ importTemplates: config.importTemplates.filter(item => item.id !== template.id) }); }}>Remove template</button></article>) : <EmptyState category="imports" title="Map once. Import consistently.">No saved import templates yet. Open Import Learners in the Masterlist, match your spreadsheet columns and save the mapping for next time.</EmptyState>}</div>
        </section>}
        {['rollover', 'quality', 'reports'].includes(category) && <div className="school-workspace-year-toolbar"><span className="school-workspace-section-icon"><WorkspaceIcon name="rollover" /></span><label className="school-workspace-year">{category === 'rollover' ? 'Source school year' : 'School year'}<select value={year} disabled={busy} onChange={event => changeYear(event.target.value)}><option value="">Select school year</option>{years.map(value => <option key={value}>{value}</option>)}</select></label><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void act(refreshYears)}><WorkspaceIcon name="refresh" />Refresh school years</button></div>}
        {category === 'rollover' && <section className="school-workspace-section" aria-labelledby="schoolRolloverTitle">
          <SectionHeading category="rollover" id="schoolRolloverTitle" title="Year rollover" description="Prepare the next academic year with a reviewed copy of your school structure and eligible learner records." />
          <div className="school-workspace-info"><WorkspaceIcon name="shield" /><p>The source year stays intact. Its structure is copied into a new year, which is not automatically made current.</p></div>
          <details className="school-workspace-policy"><summary>What carries into the new year?</summary><p>Eligible learners have a finalized Promoted or Retained status. Promoted learners move up one grade; retained learners stay in the same grade. Graduates and unfinalized records are excluded. Assessments and attendance reset for the new year. Review destination placements before continuing.</p></details>
          <div className="school-workspace-form"><label>Destination school year<input value={targetYear} placeholder="2027-2028" disabled={busy} onChange={event => { setTargetYear(event.target.value); setRollover(null); }} /></label><label className="school-workspace-check"><input type="checkbox" checked={includeLearners} disabled={busy} onChange={event => { setIncludeLearners(event.target.checked); setRollover(null); }} />Include eligible learner records</label><button className="btn btn-secondary" type="button" disabled={busy || dirty || sectionsLoading || !!sectionsError || !year || !targetYear} onClick={() => void act(async () => { const value = await previewRollover(year, targetYear, includeLearners, includeLearners ? placements : undefined); if (mounted.current) setRollover(value); })}>Preview rollover</button></div>
          {sectionsLoading && <p role="status">Loading sections for destination placement…</p>}
          {sectionsError && <p role="alert" className="school-workspace-error">{sectionsError} Use Refresh school years to retry.</p>}
          {includeLearners && !!rolloverSections.length && <fieldset className="school-rollover-placements" disabled={busy || sectionsLoading}><legend>Destination sections for promoted learners</legend><p>The new year copies the source section directory. Choose the next-grade section for each source class. Retained learners keep their current grade and section.</p>{promotionPlacements(rolloverSections).map(row => <label key={row.key}>Promoted from {row.source.gradeLevel} / {row.source.section}<select value={placements[row.key] || ''} onChange={event => { setPlacements({ ...placements, [row.key]: event.target.value }); setRollover(null); }}><option value="">Select {row.grade} section</option>{row.choices.map(section => <option key={section.section} value={section.section}>{row.grade} / {section.section}</option>)}</select></label>)}</fieldset>}
          {rollover && <div className="school-workspace-review"><strong>{year} → {targetYear}</strong><p>{rollover.sections} sections · {rollover.learners} eligible learners</p>{rollover.conflicts.length ? <><p role="alert">Resolve these conflicts before continuing:</p><ul>{rollover.conflicts.slice(0, 50).map((value, index) => <li key={index}>{value}</li>)}</ul></> : <p>Ready to create the new year. Review the counts before confirming.</p>}<button className="btn btn-primary" type="button" disabled={busy || dirty || !!rollover.conflicts.length} onClick={() => { if (window.confirm(`Create a new school year from ${year} to ${targetYear} with ${rollover.sections} sections and ${rollover.learners} learners?`)) void act(async () => { await runSchoolRollover( { sourceYear: year, targetYear, includeLearners, ...(includeLearners ? { placements } : {}) }); setStatus('Rollover completed. Refresh school years to view the new year.'); setRollover(null); }); }}>Confirm rollover</button></div>}
        </section>}
        {category === 'quality' && <section className="school-workspace-section" aria-labelledby="schoolQualityTitle">
          <SectionHeading category="quality" id="schoolQualityTitle" title="Data quality" description="Find incomplete details, invalid values, possible duplicates and placement inconsistencies before they affect school reports." />
          <div className="school-workspace-actions"><button className="btn btn-primary" disabled={busy || dirty || !year} type="button" onClick={() => void act(async () => { const [learners, sections] = await Promise.all([fsGetLearners(year), fsGetSections(year)]); const values = analyzeDataQuality(learners, sections, config); if (mounted.current) { setIssues(values); setQualityLimit(50); } })}><WorkspaceIcon name="quality" />Scan learner records</button></div>
          {issues === null && <EmptyState category="quality" title="Start with a clear picture">Scan the selected school year to find records that need attention. The scan reviews information without changing learner data.</EmptyState>}
          {issues && <><p role="status">{issues.length} findings in {year}. Filter, sort, or search this read-only review list.</p><div className="school-workspace-form"><label>Search findings<input aria-label="Search data quality findings" value={qualitySearch} onChange={event => setQualitySearch(event.target.value)} placeholder="Learner, LRN, or finding" /></label><label>Filter by check<select aria-label="Filter data quality findings" value={qualityFilter} onChange={event => { setQualityFilter(event.target.value); setQualityLimit(50); }}><option value="all">All checks</option>{[...new Set(issues.map(issue => issue.code))].sort().map(code => <option key={code} value={code}>{code.replace(/-/g, ' ')}</option>)}</select></label><label>Sort by<select aria-label="Sort data quality findings" value={qualitySort} onChange={event => { setQualitySort(event.target.value); setQualityLimit(50); }}><option value="severity">Severity</option><option value="learner">Learner name</option><option value="check">Check type</option><option value="lrn">LRN</option></select></label></div>{(() => { const rank = code => /invalid|duplicate|placement/.test(code) ? 0 : /missing|profile|blank/.test(code) ? 1 : 2; const visible = issues.filter(issue => (qualityFilter === 'all' || issue.code === qualityFilter) && `${issue.learnerId} ${issue.name} ${issue.code} ${issue.message}`.toLowerCase().includes(qualitySearch.toLowerCase())).sort((a,b) => qualitySort === 'learner' ? a.name.localeCompare(b.name) : qualitySort === 'check' ? a.code.localeCompare(b.code) : qualitySort === 'lrn' ? a.learnerId.localeCompare(b.learnerId) : rank(a.code)-rank(b.code) || a.name.localeCompare(b.name)); return <><p>{visible.length} matching findings</p><div className="school-workspace-table"><table><thead><tr><th>LRN</th><th>Learner</th><th>Check</th><th>Review needed</th></tr></thead><tbody>{visible.slice(0,qualityLimit).map((issue,index)=><tr key={`${issue.learnerId}-${issue.code}-${index}`}><td>{issue.learnerId}</td><td>{issue.name}</td><td>{issue.code.replace(/-/g, ' ')}</td><td>{issue.message}</td></tr>)}</tbody></table></div>{visible.length>qualityLimit&&<button type="button" className="btn btn-secondary" onClick={()=>setQualityLimit(value=>value+50)}>Show more</button>}</>; })()}</>}
        </section>}
        {category === 'reports' && <section className="school-workspace-section" aria-labelledby="schoolReportsTitle">
          <SectionHeading category="reports" id="schoolReportsTitle" title="Report builder" description="Choose your columns, refine the learner group and preview a report. Save the layout to reuse it in another school year." badge={`${config.reportTemplates.length} templates`} />
          <div className="school-workspace-form"><label>Saved report<select value={report.id} disabled={busy} onChange={event => { const value = config.reportTemplates.find(item => item.id === event.target.value); setReport(value ? structuredClone(value) : { id: '', name: '', fields: ['learnerId', 'name', 'gradeLevel', 'section'], filters: {}, groupBy: '' }); setReportPreview(null); }}><option value="">New report</option>{config.reportTemplates.map(value => <option key={value.id} value={value.id}>{value.name}</option>)}</select></label><label>Report name<input value={report.name} maxLength={80} disabled={busy} onChange={event => setReport({ ...report, name: event.target.value })} /></label></div>
          <fieldset className="school-report-fields" disabled={busy}><legend>Report columns</legend>{reportFields.map(([id, label]) => <label className="school-workspace-check" key={id}><input type="checkbox" checked={report.fields.includes(id)} onChange={event => { setReport({ ...report, fields: event.target.checked ? [...report.fields, id] : report.fields.filter(value => value !== id) }); setReportPreview(null); }} />{label}</label>)}</fieldset>
          <div className="school-workspace-form"><label>Grade filter<input value={report.filters.gradeLevel || ''} placeholder="All grades" disabled={busy} onChange={event => { setReport({ ...report, filters: { ...report.filters, gradeLevel: event.target.value } }); setReportPreview(null); }} /></label><label>Section filter<input value={report.filters.section || ''} placeholder="All sections" disabled={busy} onChange={event => { setReport({ ...report, filters: { ...report.filters, section: event.target.value } }); setReportPreview(null); }} /></label><label>Program filter<select value={report.filters.program || ''} disabled={busy} onChange={event => { setReport({ ...report, filters: { ...report.filters, program: event.target.value } }); setReportPreview(null); }}><option value="">All programs</option>{config.programs.map(program => <option value={program.id} key={program.id}>{program.label}</option>)}</select></label><label>Group by<select value={report.groupBy} disabled={busy} onChange={event => { setReport({ ...report, groupBy: event.target.value }); setReportPreview(null); }}><option value="">Individual learner rows</option>{reportFields.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></div>
          <div className="school-workspace-actions"><button type="button" className="btn btn-secondary" disabled={busy || !report.name.trim() || !report.fields.length} onClick={() => { const template = { ...report, id: report.id || newId('report', report.name) }; patch({ reportTemplates: [...config.reportTemplates.filter(item => item.id !== template.id), template] }); setReport(template); setStatus('Report template added to your draft. Save school configuration to share it.'); }}>Save report to draft</button><button type="button" className="btn btn-secondary" disabled={busy || dirty || !year || !report.fields.length} onClick={() => void act(async () => { const learners = await fsGetLearners(year); const result = buildLearnerReport(learners, report, config); if (mounted.current) setReportPreview(result); })}>Preview report</button></div>
          {reportPreview && <><p role="status">{reportPreview.rows.length} result rows. Showing the first 25.</p><div className="school-workspace-table"><table><thead><tr>{reportPreview.headers.map((value, index) => <th key={index}>{value}</th>)}</tr></thead><tbody>{reportPreview.rows.slice(0, 25).map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{String(value)}</td>)}</tr>)}</tbody></table></div><button type="button" className="btn btn-secondary" onClick={() => download(reportCsv(reportPreview), `learner-report-${year}.csv`)}>Download report CSV</button></>}
        </section>}

        {(['fields', 'programs', 'imports', 'reports'].includes(category) || dirty) && <footer className="school-workspace-save" data-dirty={dirty}><div className="school-workspace-save-copy"><WorkspaceIcon name={dirty ? 'fields' : 'check'} /><div><strong>{dirty ? 'Unsaved school configuration changes' : 'School configuration is up to date'}</strong><small>{dirty ? 'Save to apply your changes across the school.' : 'Changes appear here before you save.'}</small></div></div><button className="btn btn-secondary" type="button" disabled={busy} onClick={() => { if (!dirty || window.confirm('Discard your unsaved school configuration and reload?')) setReload(value => value + 1); }}>Reload configuration</button><button className="btn btn-primary" type="button" disabled={busy || !dirty} onClick={() => void act(() => persist(config))}>{busy ? 'Saving…' : 'Save school configuration'}</button></footer>}
      </>}
    </div>
  </div>;
}
