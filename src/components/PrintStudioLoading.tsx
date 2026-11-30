import { useEffect } from 'react';
import { PRINTABLES, type PrintableKind } from '../lib/printables';
import '../styles/components/print-studio-loading.css';

export type PrintStudioLoadingStep = 'opening' | 'access' | 'records';

const STEPS: Array<{ id: PrintStudioLoadingStep; label: string }> = [
  { id: 'opening', label: 'Opening studio' },
  { id: 'access', label: 'Checking access' },
  { id: 'records', label: 'Loading records' },
];

const STEP_MESSAGES: Record<PrintStudioLoadingStep, string> = {
  opening: 'Opening the print studio…',
  access: 'Checking your access…',
  records: 'Loading student records…',
};

/** Progress through the three stages a print studio tab goes through before it is usable. */
export function PrintStudioSteps({ step }: { step: PrintStudioLoadingStep }) {
  const current = STEPS.findIndex(({ id }) => id === step);
  return (
    <ol className="print-studio-steps" aria-label="Loading progress">
      {STEPS.map(({ id, label }, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'upcoming';
        return (
          <li key={id} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="print-studio-step-mark" aria-hidden="true" />
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Placeholder learner rows for a studio's student list. */
export function PrintStudioSkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="print-skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="print-skeleton-row" key={index} style={{ animationDelay: `${index * 60}ms` }}>
          <span className="print-skeleton print-skeleton-check" />
          <span className="print-skeleton-row-text">
            <span className="print-skeleton print-skeleton-line" style={{ width: `${78 - (index % 3) * 14}%` }} />
            <span className="print-skeleton print-skeleton-line is-short" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Placeholder paper sheet for a studio's document preview. */
export function PrintStudioSkeletonSheet({ landscape = false }: { landscape?: boolean }) {
  return (
    <div className={`print-skeleton-sheet${landscape ? ' is-landscape' : ''}`} aria-hidden="true">
      <span className="print-skeleton print-skeleton-seal" />
      <span className="print-skeleton print-skeleton-line is-title" />
      <span className="print-skeleton print-skeleton-line is-center" />
      <span className="print-skeleton print-skeleton-block" />
      <span className="print-skeleton print-skeleton-line" />
      <span className="print-skeleton print-skeleton-line" />
      <span className="print-skeleton print-skeleton-line is-short" />
      <span className="print-skeleton print-skeleton-signature" />
    </div>
  );
}

/**
 * Full-page loading state for a print studio tab, shaped like the studio so
 * the page does not jump when it finishes. Used while the studio's code loads
 * and while printable access is checked.
 */
export default function PrintStudioLoading({ kind, step }: { kind: PrintableKind | null; step: PrintStudioLoadingStep }) {
  const title = kind ? PRINTABLES[kind].title : 'Print studio';

  useEffect(() => {
    if (kind) document.title = `Preparing ${title}`;
    let active = true;
    // The inline guard in index.html covers the first frame; this applies the full saved theme.
    import('../lib/shell')
      .then(({ applySavedTheme }) => { if (active) applySavedTheme(); })
      .catch((error: unknown) => console.error('Could not apply the saved theme while opening the print studio:', error));
    return () => { active = false; };
  }, [kind, title]);

  return (
    <main className="print-studio-loading" aria-busy="true">
      <header className="print-studio-loading-topbar">
        <span className="print-studio-loading-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><path d="M7 14h10v7H7z" /></svg>
        </span>
        <div className="print-studio-loading-heading">
          <span>Preparing print studio</span>
          <h1>{title}</h1>
        </div>
        <PrintStudioSteps step={step} />
      </header>
      <div className="print-studio-loading-body">
        <aside className="print-studio-loading-list">
          <span className="print-skeleton print-skeleton-field" aria-hidden="true" />
          <span className="print-skeleton print-skeleton-field" aria-hidden="true" />
          <PrintStudioSkeletonRows />
        </aside>
        <section className="print-studio-loading-preview">
          <p className="print-studio-loading-message" role="status" aria-live="polite">
            <span className="print-studio-spinner" aria-hidden="true" />
            {STEP_MESSAGES[step]}
          </p>
          <PrintStudioSkeletonSheet />
        </section>
      </div>
    </main>
  );
}
