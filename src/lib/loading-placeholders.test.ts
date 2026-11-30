import { describe, expect, it } from 'vitest';
import { skeletonCellWidth, tableLoadingRows } from './loading-placeholders';

function tbodyWith(html: string) {
  const table = document.createElement('table');
  table.innerHTML = `<tbody>${html}</tbody>`;
  return table.tBodies[0];
}

describe('tableLoadingRows', () => {
  it('announces the loading label in a status row spanning every column', () => {
    const body = tbodyWith(tableLoadingRows(7, 'Loading dropout records…'));
    const status = body.querySelector('.state-row');
    expect(status?.getAttribute('colspan')).toBe('7');
    expect(status?.querySelector('[role="status"]')?.textContent).toBe('Loading dropout records…');
  });

  it('adds placeholder rows with one cell per column, hidden from screen readers', () => {
    const body = tbodyWith(tableLoadingRows(4, 'Loading grades…', 3));
    const rows = body.querySelectorAll('.table-skeleton-row');
    expect(rows).toHaveLength(3);
    rows.forEach((row) => {
      expect(row.getAttribute('aria-hidden')).toBe('true');
      expect(row.querySelectorAll('td')).toHaveLength(4);
      expect(row.querySelectorAll('.skeleton')).toHaveLength(4);
    });
  });

  it('shows six placeholder rows by default', () => {
    expect(tbodyWith(tableLoadingRows(3, 'Loading…')).querySelectorAll('.table-skeleton-row')).toHaveLength(6);
  });

  it('escapes the label so it cannot inject markup', () => {
    const body = tbodyWith(tableLoadingRows(2, '<img src=x onerror=alert(1)> & "more"'));
    expect(body.querySelector('img')).toBeNull();
    expect(body.querySelector('[role="status"]')?.textContent).toBe('<img src=x onerror=alert(1)> & "more"');
  });

  it('keeps at least one column when given an invalid count', () => {
    expect(tbodyWith(tableLoadingRows(0, 'Loading…', 1)).querySelector('.state-row')?.getAttribute('colspan')).toBe('1');
  });
});

describe('skeletonCellWidth', () => {
  it('keeps the first column wide enough to read as a name', () => {
    for (let row = 0; row < 8; row += 1) expect(skeletonCellWidth(row, 0)).toBeGreaterThanOrEqual(60);
  });
});
