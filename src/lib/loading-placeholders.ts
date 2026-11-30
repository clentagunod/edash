/**
 * Shared loading placeholders for the legacy (innerHTML-rendered) pages.
 * Tables show a short status line plus placeholder rows that match the
 * table's column count, so the page keeps its shape while data loads.
 * Styles live in styles/shell.css (.table-skeleton-row, .skeleton-text).
 */
const CELL_WIDTHS = [72, 48, 60, 36, 54, 42, 66, 38];

/** Width (%) of a placeholder cell: varied so rows do not look stamped, first column wider (names). */
export function skeletonCellWidth(row: number, column: number): number {
  const width = CELL_WIDTHS[(row * 3 + column) % CELL_WIDTHS.length];
  return column === 0 ? Math.max(width, 60) : width;
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] as string));
}

/**
 * Table body rows for a loading state: one status row (`.state-row`, read by
 * screen readers) and `rows` placeholder rows with `columns` cells each.
 */
export function tableLoadingRows(columns: number, label: string, rows = 6): string {
  const columnCount = Math.max(1, Math.floor(columns) || 1);
  const rowCount = Math.max(0, Math.floor(rows) || 0);
  const status = `<tr class="table-loading-status"><td colspan="${columnCount}" class="state-row state-row--loading"><span role="status"><span class="inline-spinner" aria-hidden="true"></span>${escapeText(label)}</span></td></tr>`;
  const placeholders = Array.from({ length: rowCount }, (_, row) => {
    const cells = Array.from({ length: columnCount }, (_, column) => {
      return `<td><span class="skeleton skeleton-text" style="width:${skeletonCellWidth(row, column)}%"></span></td>`;
    }).join('');
    return `<tr class="table-skeleton-row" aria-hidden="true" style="--skeleton-row:${row}">${cells}</tr>`;
  }).join('');
  return status + placeholders;
}
