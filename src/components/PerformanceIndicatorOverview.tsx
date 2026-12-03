import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { subscribePerformanceConfig } from '../lib/performance-indicators-api';
import { APP_CONFIG } from '../lib/app-config';
import {
  formatPerformanceRate, formatPerformanceVariance, PERFORMANCE_INDICATORS, performanceIndicatorLabel, performanceLabels,
  performanceIndicatorsForSchool, performanceRate, performanceTrend, performanceVariance, performanceWindowBounds, performanceYear, visiblePerformanceYears,
  type PerformanceConfig, type PerformanceIndicatorId, type PerformanceTrend,
} from '../lib/performance-indicators';
import '../styles/components/performance-indicators.css';

function axisMaximum(value: number) {
  const target = Math.max(1, value) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find(step => step * magnitude >= target)! * magnitude;
  return step * 4;
}

const TREND_CLASS: Record<PerformanceTrend, string> = { improved: 'positive', declined: 'negative', steady: 'neutral', none: 'neutral' };

/** Status colour never carries meaning alone: every trend pairs an icon with its text. */
function TrendIcon({ trend }: { trend: PerformanceTrend }) {
  const path = trend === 'improved' ? 'M12 19V5M6 11l6-6 6 6' : trend === 'declined' ? 'M12 5v14M6 13l6 6 6-6' : 'M5 12h14';
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

const ZOOM_ICON_PATH = 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 8l6-6m12 6l-6-6M3 16l6 6m12-6l-6 6';

function IndicatorChart({ config, id, years, onZoom, zoomed = false }: {
  config: PerformanceConfig; id: PerformanceIndicatorId; years: string[]; onZoom?: () => void; zoomed?: boolean;
}) {
  const definition = { ...PERFORMANCE_INDICATORS.find(item => item.id === id)!, label: performanceIndicatorLabel(id, APP_CONFIG.schoolType) };
  const chartId = useId();
  const points = years.map(year => ({ year, entry: config.configurations[year]?.indicators[id], rate: performanceRate(config.configurations[year]?.indicators[id]) }));
  const latest = points[points.length - 1];
  const variance = performanceVariance(config, latest.year, id);
  const trend = performanceTrend(variance, definition.lowerIsBetter);
  const max = axisMaximum(Math.max(0, ...points.map(point => point.rate ?? 0)));
  const plot = { left: 54, top: 24, width: 510, height: 146 };
  const slot = plot.width / points.length, barWidth = Math.min(48, slot * 0.55);
  return <article className={`pi-chart-card${zoomed ? ' is-zoomed' : ''}`} aria-labelledby={`${chartId}-heading`}>
    <div className="pi-chart-heading">
      <div className="pi-chart-title"><h3 id={`${chartId}-heading`}>{definition.label}</h3><span className="pi-direction">{definition.lowerIsBetter ? 'Lower is better' : 'Higher is better'}</span></div>
      {onZoom && <button type="button" className="graph-expand-button pi-zoom-button" data-pi-zoom={id} aria-label={`Zoom ${definition.label} chart`} title="Zoom chart" onClick={onZoom}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ZOOM_ICON_PATH} /></svg>
      </button>}
    </div>
    <div className="pi-chart-metric"><strong>{formatPerformanceRate(latest.rate)}</strong><span className={`pi-variance pi-direction-${TREND_CLASS[trend]}`}>{trend !== 'none' && <TrendIcon trend={trend} />}{formatPerformanceVariance(variance)}</span></div>
    <p className="pi-chart-caption">S.Y. {latest.year} <span>· rate (%) versus previous S.Y.</span></p>
    <svg className={`pi-bar-chart${onZoom ? ' is-zoomable' : ''}`} viewBox="0 0 600 218" role="group" aria-labelledby={`${chartId}-title`} onClick={onZoom}>
      <title id={`${chartId}-title`}>{definition.label} by school year. Values are percentages.</title>
      {Array.from({ length: 5 }, (_, index) => {
        const value = max * index / 4, y = plot.top + plot.height * (1 - index / 4);
        return <g key={index} className={`pi-chart-axis${index === 0 ? ' is-baseline' : ''}`}><line x1={plot.left} x2={plot.left + plot.width} y1={y} y2={y} /><text x={plot.left - 9} y={y + 4} textAnchor="end">{value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%</text></g>;
      })}
      {points.map((point, index) => {
        const x = plot.left + slot * (index + 0.5), height = point.rate === null ? 0 : point.rate / max * plot.height;
        const description = `${point.year}: ${formatPerformanceRate(point.rate)}${point.entry ? `; ${point.entry.numerator ?? 'missing'} divided by ${point.entry.denominator ?? 'missing'}, times 100` : ''}`;
        return <g key={point.year} tabIndex={0} role="img" aria-label={description} className={`pi-chart-bar-group ${index === points.length - 1 ? 'is-latest' : ''}`}>
          <title>{description}</title>
          <rect className="pi-bar-hit" x={x - slot / 2 + 2} y={8} width={slot - 4} height={199} rx={7} />
          {point.rate === null ? <line className="pi-bar-missing" x1={x - barWidth / 2} x2={x + barWidth / 2} y1={plot.top + plot.height} y2={plot.top + plot.height} /> :
            <path className="pi-chart-bar" d={barPath(x - barWidth / 2, plot.top + plot.height, barWidth, Math.max(height, 2))} />}
          <text className="pi-bar-value" x={x} y={point.rate === null ? plot.top + plot.height - 12 : plot.top + plot.height - height - 8} textAnchor="middle">{point.rate === null ? '—' : `${point.rate.toFixed(1)}%`}</text>
          <text className="pi-bar-year" x={x} y={194} textAnchor="middle">{point.year.slice(0, 4)}–{point.year.slice(-2)}</text>
        </g>;
      })}
    </svg>
    <details className="pi-chart-details" open={zoomed || undefined}><summary>View counts &amp; computation</summary><div className="pi-table-scroll"><table className="data-table"><caption>{definition.label}: source data and calculated rates</caption><thead><tr><th>School year</th><th>Source counts</th><th>Rate</th><th>Variance</th></tr></thead><tbody>
      {points.map(point => {
        const labels = performanceLabels(id, point.year, APP_CONFIG.schoolType);
        return <tr key={point.year}><th scope="row">{point.year}</th><td><span title={point.entry?.numeratorLabel || labels[0]}>{point.entry?.numeratorLabel || labels[0]}: <strong>{point.entry?.numerator?.toLocaleString() ?? '—'}</strong></span><br /><span title={point.entry?.denominatorLabel || labels[1]}>{point.entry?.denominatorLabel || labels[1]}: <strong>{point.entry?.denominator?.toLocaleString() ?? '—'}</strong></span></td><td>{formatPerformanceRate(point.rate)}</td><td>{formatPerformanceVariance(performanceVariance(config, point.year, id))}</td></tr>;
      })}
    </tbody></table></div></details>
  </article>;
}

/** A bar with 4px rounded corners at the data end and a square edge on the baseline. */
function barPath(x: number, baseline: number, width: number, height: number) {
  const r = Math.min(4, width / 2, height), top = baseline - height;
  return `M${x},${baseline}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${baseline}Z`;
}

/** Full-screen view of one chart. React owns this subtree, so live data updates and remounts stay safe. */
function ChartZoomDialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), summary, [tabindex="0"]')]
        .filter(element => element.getClientRects().length > 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); };
  }, []);
  return createPortal(<div ref={dialogRef} className="graph-fullscreen-overlay pi-zoom-overlay" role="dialog" aria-modal="true" aria-label={`${label}, zoomed`} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="graph-fullscreen-toolbar"><button ref={closeRef} type="button" className="graph-fullscreen-close" aria-label="Close zoomed chart" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg><span>Close</span></button></div>
    <div className="graph-fullscreen-content" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>{children}</div>
  </div>, document.body);
}

const SUMMARY_TILES: { trend: PerformanceTrend; key: string; label: string }[] = [
  { trend: 'improved', key: 'improved', label: 'Improved' },
  { trend: 'declined', key: 'declined', label: 'Declined' },
  { trend: 'steady', key: 'steady', label: 'Held steady' },
  { trend: 'none', key: 'missing', label: 'No comparison yet' },
];

function TrendSummary({ config, year, indicators }: { config: PerformanceConfig; year: string; indicators: ReturnType<typeof performanceIndicatorsForSchool> }) {
  const counts: Record<PerformanceTrend, number> = { improved: 0, declined: 0, steady: 0, none: 0 };
  indicators.forEach(item => { counts[performanceTrend(performanceVariance(config, year, item.id), item.lowerIsBetter)]++; });
  return <section className="pi-summary" aria-label="Latest school year summary">
    {SUMMARY_TILES.map(tile => <div key={tile.key} className="pi-summary-tile" data-summary={tile.key}>
      <span className="pi-summary-icon"><TrendIcon trend={tile.trend} /></span>
      <div><strong>{counts[tile.trend]}</strong><span>{tile.label}</span></div>
    </div>)}
    <p className="pi-summary-note">S.Y. {year} compared with S.Y. {performanceYear(Number(year.slice(0, 4)) - 1)}, using each indicator’s better direction.</p>
  </section>;
}

/** A supplied config renders the administrator's unsaved preview without a database listener. */
export default function PerformanceIndicatorOverview({ config: preview }: { config?: PerformanceConfig }) {
  const [live, setLive] = useState<PerformanceConfig | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selectedEnd, setSelectedEnd] = useState<number | undefined>();
  const [zoomedId, setZoomedId] = useState<PerformanceIndicatorId | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const sliderId = useId();
  const config = preview || live;
  useEffect(() => {
    if (preview) return;
    let active = true;
    setError('');
    const timeout = window.setTimeout(() => { if (active) setError('Performance indicators are taking too long to load. Check your connection and try again.'); }, 15000);
    const unsubscribe = subscribePerformanceConfig(value => {
      if (active) { setLive(value); setError(''); window.clearTimeout(timeout); }
    }, failure => {
      if (!active) return;
      // Firestore can emit a cached snapshot before rejecting the server read.
      // Do not keep displaying that snapshot after access has been denied.
      setLive(null);
      setError(failure.message || 'Could not load performance indicators.');
      window.clearTimeout(timeout);
    });
    return () => { active = false; window.clearTimeout(timeout); unsubscribe(); };
  }, [preview, reload]);
  const bounds = config ? performanceWindowBounds(config) : null;
  const end = bounds ? Math.max(bounds.min, Math.min(bounds.max, selectedEnd ?? bounds.max)) : 0;
  const years = config ? visiblePerformanceYears(config, end) : [];
  const indicators = performanceIndicatorsForSchool(APP_CONFIG.schoolType);
  const latestYear = years[years.length - 1];
  const latestCount = config && years.length ? indicators.filter(item => performanceRate(config.configurations[latestYear]?.indicators[item.id]) !== null).length : 0;
  const zoomed = config && bounds && years.length ? indicators.find(item => item.id === zoomedId) : undefined;
  function closeZoom() {
    const id = zoomedId;
    setZoomedId(null);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-pi-zoom="${id}"]`)?.focus();
  }
  return <div className="pi-overview">
    <div className="pi-overview-heading"><div><span className="pi-eyebrow">Across school years</span><h2>Performance Indicators</h2><p>A clearer view of your school’s progress, one school year at a time.</p></div><span className="pi-readonly-badge">School performance</span></div>
    {error && <div className="pi-message pi-message-error" role="alert">{error} <button className="pi-text-button" type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {!config ? !error && <div className="pi-empty" role="status">Loading school performance…</div> : !bounds ? <div className="pi-empty"><div className="pi-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 3v17h17M8 16v-5M13 16V7M18 16V4" /></svg></div><h3>Your performance history starts here</h3><p>Performance indicators will appear once a school administrator adds school years and source counts.</p></div> : <>
      <section className="pi-timeline" aria-label="Performance school year window">
        <div className="pi-timeline-heading"><div><span className="pi-eyebrow">Viewing school years</span><strong aria-live="polite">{years[0]} <span aria-hidden="true">→</span> {latestYear}</strong></div><span className="pi-window-badge">{config.windowYears}-year window</span></div>
        <div className="pi-slider-row"><button className="pi-slide-button" type="button" aria-label="View earlier school years" disabled={end <= bounds.min} onClick={() => setSelectedEnd(end - 1)}>‹</button><div className="pi-slider"><label htmlFor={sliderId}>Slide to explore available years</label><input id={sliderId} type="range" min={bounds.min} max={bounds.max} step={1} value={end} disabled={bounds.min === bounds.max} aria-label="Last school year in the performance window" aria-valuetext={`School years ${years[0]} through ${latestYear}`} onChange={event => setSelectedEnd(Number(event.target.value))} /><div className="pi-slider-labels"><span>{performanceYear(bounds.first)}</span><span>{performanceYear(bounds.max)}</span></div></div><button className="pi-slide-button" type="button" aria-label="View later school years" disabled={end >= bounds.max} onClick={() => setSelectedEnd(end + 1)}>›</button></div>
        <div className="pi-timeline-note"><span><i className="pi-legend-dot" />{latestCount} of {indicators.length} indicators available for {latestYear}</span><span>Variance in percentage points (pp) · Missing data shown as — · Select a chart to zoom</span></div>
      </section>
      <TrendSummary config={config} year={latestYear} indicators={indicators} />
      <div className="pi-chart-grid" ref={gridRef} key={`${years[0]}/${latestYear}`}>{indicators.map(item => <IndicatorChart key={item.id} config={config} id={item.id} years={years} onZoom={() => setZoomedId(item.id)} />)}</div>
      <p className="pi-footnote">Rates = numerator ÷ denominator × 100. Variance compares with the immediately preceding school year, including years outside the selected window. Rates may exceed 100%. A missing count or zero denominator has no calculable rate.</p>
      {zoomed && <ChartZoomDialog label={zoomed.label} onClose={closeZoom}><IndicatorChart config={config} id={zoomed.id} years={years} zoomed /></ChartZoomDialog>}
    </>}
  </div>;
}
