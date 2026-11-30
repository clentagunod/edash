import { useEffect } from 'react';
import PrintStudioLoading from './PrintStudioLoading';
import { printableKindForWorkspacePath } from '../lib/printables';

/**
 * Route and authentication loading state. Auth/public routes use the
 * standalone state; authenticated page chunks load within the shared shell,
 * except print studios, which open in their own tab without the shell.
 */
export default function RouteLoadingFallback({ pageLoading = false }: { pageLoading?: boolean }) {
  const studioKind = pageLoading ? printableKindForWorkspacePath(window.location.pathname) : null;

  useEffect(() => {
    if (!pageLoading || studioKind) return;
    let active = true;
    import('../lib/shell')
      .then(({ renderShell }) => {
        if (active) renderShell('', 'Loading');
      })
      .catch((error: unknown) => {
        console.error('Could not render the application shell while loading a page:', error);
      });
    return () => {
      active = false;
    };
  }, [pageLoading, studioKind]);

  if (studioKind) return <PrintStudioLoading kind={studioKind} step="opening" />;

  if (pageLoading) {
    return (
      <div className="app-shell">
        <div id="sidebarMount" />
        <div className="main-area">
          <div id="topbarMount" />
          <main className="page app-route-loading" aria-busy="true">
            <div className="app-route-loading-header" aria-hidden="true">
              <span className="skeleton skeleton-text app-route-loading-title" />
              <span className="skeleton skeleton-text app-route-loading-desc" />
            </div>
            <section className="panel app-route-loading-panel">
              <p className="app-route-loading-status" role="status" aria-live="polite">
                <span className="app-route-loading-spinner" aria-hidden="true" />
                <span>Loading page…</span>
              </p>
              <div aria-hidden="true">
                {[0, 1, 2, 3, 4].map((row) => (
                  <div className="app-route-loading-row" key={row} style={{ opacity: 1 - row * 0.14 }}>
                    <span className="skeleton skeleton-text" style={{ width: `${[64, 48, 58, 40, 52][row]}%` }} />
                    <span className="skeleton skeleton-text" style={{ width: '14%' }} />
                  </div>
                ))}
              </div>
            </section>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div
      className="app-loading"
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      Loading...
    </div>
  );
}
