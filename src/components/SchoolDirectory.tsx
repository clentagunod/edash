import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { RegisteredSchool } from '../lib/school-registry';
import { directoryPageNumbers, filterSchoolDirectory, SCHOOL_LEVEL_FILTERS, schoolProjectName, schoolProjectNameMeaning, schoolTypeBadge, type SchoolLevelFilter } from '../lib/school-directory';
import { schoolBadges } from '../../shared/school-badges.mjs';
import { useCountUp } from '../hooks/useCountUp';
import SchoolLogo from './SchoolLogo';
import { SchoolBadgeDescription, SchoolCardBadges } from './SchoolBadges';

export type SchoolDirectoryStatus = 'loading' | 'ready' | 'error';

interface SchoolDirectoryProps {
  schools: RegisteredSchool[];
  status: SchoolDirectoryStatus;
  /** A registered school this browser chose before; never set for unregistered schools. */
  lastUsedId: string;
  /** The school currently being opened. Every card is disabled while it is set. */
  openingId: string;
  alert: string;
  onRetry: () => void;
  onSelect: (school: RegisteredSchool) => void;
  onRegister: () => void;
}

export const SCHOOL_DIRECTORY_PAGE_SIZE = 8;
export const SCHOOL_DIRECTORY_SEARCH_DELAY_MS = 150;
const SKELETON_CARDS = 6;
const MAX_STAGGER = 11;
const ACCENT = /^#[0-9a-f]{6}$/i;

interface IndicatorBox { x: number; y: number; width: number; height: number }

function schoolLocation(school: RegisteredSchool): string {
  return [school.schoolInfo?.district, school.schoolInfo?.divisionOffice]
    .filter(value => typeof value === 'string' && value.trim()).join(' · ');
}

function resultSummary(count: number, level: SchoolLevelFilter, query: string): string {
  const label = SCHOOL_LEVEL_FILTERS.find(filter => filter.id === level)?.label;
  const noun = `${count} ${count === 1 ? 'school' : 'schools'}`;
  return `${noun}${level === 'all' ? '' : ` offering ${label}`}${query.trim() ? ` matching “${query.trim()}”` : ''}`;
}

/** Public school directory: search, level filters, and one card per enabled school. */
export default function SchoolDirectory({ schools, status, lastUsedId, openingId, alert, onRetry, onSelect, onRegister }: SchoolDirectoryProps) {
  const searchId = useId();
  const filterGroup = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<SchoolLevelFilter>('all');
  const [page, setPage] = useState(1);
  const [indicator, setIndicator] = useState<IndicatorBox | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  const result = useMemo(() => filterSchoolDirectory(schools, search, level), [schools, search, level]);
  const totals = useMemo(() => filterSchoolDirectory(schools, '', 'all').counts, [schools]);
  const ready = status === 'ready';
  const searchable = ready && schools.length > 0;
  const busy = Boolean(openingId);
  const pageCount = Math.max(1, Math.ceil(result.schools.length / SCHOOL_DIRECTORY_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const firstIndex = (currentPage - 1) * SCHOOL_DIRECTORY_PAGE_SIZE;
  const shown = result.schools.slice(firstIndex, firstIndex + SCHOOL_DIRECTORY_PAGE_SIZE);
  const levelsOffered = SCHOOL_LEVEL_FILTERS.filter(filter => filter.id !== 'all' && totals[filter.id] > 0).length;
  const schoolCount = useCountUp(ready ? schools.length : 0);
  const levelCount = useCountUp(ready ? levelsOffered : 0);

  // Debounce typing; clearing the field applies immediately.
  useEffect(() => {
    if (!query) { setSearch(''); return; }
    const timer = window.setTimeout(() => setSearch(query), SCHOOL_DIRECTORY_SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => { setPage(1); }, [search, level]);

  // Bring the new page's first card into view when the list top has scrolled away.
  const goToPage = (next: number) => {
    setPage(next);
    const top = grid.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) grid.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  // The sliding highlight follows the pressed filter, including when the pills wrap.
  const measureIndicator = useCallback(() => {
    const active = filterGroup.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    setIndicator(active && active.offsetWidth
      ? { x: active.offsetLeft, y: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight }
      : null);
  }, []);
  useLayoutEffect(measureIndicator, [measureIndicator, level, searchable, result.counts]);
  useEffect(() => {
    window.addEventListener('resize', measureIndicator);
    return () => window.removeEventListener('resize', measureIndicator);
  }, [measureIndicator]);

  const clearFilters = () => { setQuery(''); setLevel('all'); };

  return <div className="school-directory" aria-busy={status === 'loading'}>
    <div className="school-directory-panel">
      <p className="school-directory-stat" aria-hidden={!ready}>
        {ready && schools.length > 0
          ? <><strong>{schoolCount}</strong> {schools.length === 1 ? 'school' : 'schools'}<span aria-hidden="true" className="school-directory-stat-dot" /><strong>{levelCount}</strong> {levelsOffered === 1 ? 'level' : 'levels'}</>
          : <span className="school-directory-stat-placeholder">{status === 'loading' ? 'Loading schools' : 'School directory'}</span>}
      </p>
      <div className={`school-directory-search${searchable ? '' : ' is-disabled'}`}>
        <label htmlFor={searchId} className="visually-hidden">Search schools</label>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
        <input id={searchId} type="search" maxLength={120} autoComplete="off" spellCheck={false} disabled={!searchable}
          placeholder="Search by name, school ID, or district" value={query}
          onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" className="school-directory-clear" aria-label="Clear school search" onClick={() => setQuery('')}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m6 6 8 8m0-8-8 8" /></svg>
        </button>}
      </div>
      <div ref={filterGroup} className={`school-directory-filters${indicator ? ' has-indicator' : ''}`} role="group" aria-label="Filter schools by level">
        {indicator && <span className="school-directory-filter-indicator" aria-hidden="true" style={{
          width: indicator.width, height: indicator.height, transform: `translate(${indicator.x}px, ${indicator.y}px)`,
        }} />}
        {SCHOOL_LEVEL_FILTERS.map(filter => <button key={filter.id} type="button" className="school-directory-filter"
          aria-pressed={level === filter.id} disabled={!searchable} onClick={() => setLevel(filter.id)}>
          {filter.label}
          <span className="school-directory-filter-count" aria-label={`${result.counts[filter.id]} schools`}>{ready ? result.counts[filter.id] : '–'}</span>
        </button>)}
      </div>
    </div>

    <p className="school-directory-summary" role="status" aria-live="polite">
      {status === 'loading' ? 'Loading the school directory…' : ready && schools.length ? resultSummary(result.schools.length, level, search) : ''}
    </p>
    {alert && <p className="school-directory-alert" id="schoolPickerAlert" role="alert">{alert}</p>}

    {status === 'loading' && <ul className="school-directory-grid" aria-hidden="true">
      {Array.from({ length: SKELETON_CARDS }, (_, index) => <li key={index} className="school-card school-card--skeleton" style={{ '--stagger': index } as CSSProperties}>
        <span className="school-card-skeleton-logo" /><span className="school-card-skeleton-line" /><span className="school-card-skeleton-line is-short" />
      </li>)}
    </ul>}

    {status === 'error' && <div className="school-directory-state">
      <h3>Couldn’t load schools</h3>
      <p>Check your connection and try again.</p>
      <button type="button" className="school-home-button school-home-button--primary" id="schoolRetryBtn" onClick={onRetry}>Try again</button>
    </div>}

    {ready && !schools.length && <div className="school-directory-state">
      <h3>No schools yet</h3>
      <p>No active schools are available. Register yours to get started.</p>
      <button type="button" className="school-home-button school-home-button--primary" onClick={onRegister}>Register your school</button>
    </div>}

    {ready && schools.length > 0 && !result.schools.length && <div className="school-directory-state">
      <h3>No schools match your search</h3>
      <p>Try another name, school ID, or level.</p>
      <button type="button" className="school-home-button school-home-button--secondary" onClick={clearFilters}>Clear search and filters</button>
    </div>}

    {ready && shown.length > 0 && <ul ref={grid} className="school-directory-grid" key={`${level}|${search}|${currentPage}`}>
      {shown.map((school, index) => {
        const location = schoolLocation(school);
        const projectName = schoolProjectName(school);
        const meaning = projectName ? schoolProjectNameMeaning(school) : '';
        const badges = schoolBadges(school.badges);
        const badgeDescriptionId = `${searchId}-badges-${school.id}`;
        const opening = openingId === school.id;
        const accent = typeof school.colorGradientTag === 'string' && ACCENT.test(school.colorGradientTag) ? school.colorGradientTag : '';
        const style = { '--stagger': Math.min(index, MAX_STAGGER), ...(accent ? { '--school-accent': accent } : {}) } as CSSProperties;
        return <li key={school.id} style={style}>
          <button type="button" className={`school-card${opening ? ' is-opening' : ''}${badges.length ? ' has-badges' : ''}`} disabled={busy} data-school-id={school.id}
            aria-describedby={badges.length ? badgeDescriptionId : undefined} onClick={() => onSelect(school)}>
            <span className="school-card-top">
              <SchoolLogo className="school-card-logo" name={school.name} logoUrl={school.logoUrl} />
              {school.id === lastUsedId && <span className="school-card-badge school-card-badge--recent">Last used</span>}
            </span>
            <SchoolCardBadges badges={school.badges} />
            {projectName
              ? <>
                <span className="school-card-project"><span className="school-card-project-text">{projectName}</span></span>
                {meaning && <span className="school-card-meaning">{meaning}</span>}
                <span className="school-card-name school-card-name--sub">{school.name}</span>
              </>
              : <span className="school-card-name">{school.name}</span>}
            <span className="school-card-badge">{schoolTypeBadge(school)}</span>
            {location && <span className="school-card-meta">{location}</span>}
            {typeof school.tagline === 'string' && school.tagline.trim() && <span className="school-card-tagline">{school.tagline}</span>}
            <span className="school-card-action">
              {opening ? <><span className="school-home-spinner" aria-hidden="true" />Opening…</> : 'Sign in'}
              {!opening && <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12m-5-5 5 5-5 5" /></svg>}
            </span>
          </button>
          <SchoolBadgeDescription badges={school.badges} id={badgeDescriptionId} />
        </li>;
      })}
    </ul>}

    {ready && pageCount > 1 && <nav className="school-directory-pagination" aria-label="School directory pages">
      <p className="school-directory-page-range">Showing {firstIndex + 1}–{firstIndex + shown.length} of {result.schools.length}</p>
      <div className="school-directory-pages">
        <button type="button" className="school-directory-page school-directory-page--step" disabled={currentPage === 1}
          aria-label="Previous page" onClick={() => goToPage(currentPage - 1)}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg>
        </button>
        {directoryPageNumbers(currentPage, pageCount).map((item, index) => item === 'gap'
          ? <span key={`gap-${index}`} className="school-directory-page-gap" aria-hidden="true">…</span>
          : <button key={item} type="button" className="school-directory-page" aria-label={`Page ${item}`}
            aria-current={item === currentPage ? 'page' : undefined} onClick={() => goToPage(item)}>{item}</button>)}
        <button type="button" className="school-directory-page school-directory-page--step" disabled={currentPage === pageCount}
          aria-label="Next page" onClick={() => goToPage(currentPage + 1)}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
        </button>
      </div>
    </nav>}
  </div>;
}
