import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MARKUP_DIR = join(__dirname, 'markup');
const files = readdirSync(MARKUP_DIR).filter((name) => name.endsWith('.htm'));

function parse(name: string) {
  const holder = document.createElement('div');
  holder.innerHTML = readFileSync(join(MARKUP_DIR, name), 'utf8');
  return holder;
}

describe('page markup loading placeholders', () => {
  it.each(files)('%s has no plain "Loading…" table row left', (name) => {
    expect(readFileSync(join(MARKUP_DIR, name), 'utf8')).not.toMatch(/class="state-row">Loading/);
  });

  const withPlaceholders = files.filter((name) => readFileSync(join(MARKUP_DIR, name), 'utf8').includes('table-loading-status'));

  it('covers the list pages', () => {
    expect(withPlaceholders).toEqual(expect.arrayContaining(['masterlist.htm', 'program-4ps.htm', 'dropout.htm', 'transfer-info.htm', 'audit-log.htm']));
  });

  it.each(withPlaceholders)('%s sizes its placeholder rows to the table header', (name) => {
    const holder = parse(name);
    for (const status of holder.querySelectorAll('tr.table-loading-status')) {
      const table = status.closest('table')!;
      const headerCells = [...table.querySelectorAll('thead tr:last-child th')].reduce((sum, cell) => sum + Number(cell.getAttribute('colspan') || 1), 0);
      const span = Number(status.querySelector('td')!.getAttribute('colspan'));
      if (headerCells) expect(span).toBe(headerCells);
      const rows = table.querySelectorAll('tr.table-skeleton-row');
      expect(rows.length).toBeGreaterThan(0);
      rows.forEach((row) => expect(row.querySelectorAll('td')).toHaveLength(span));
      expect(status.querySelector('[role="status"]')?.textContent).toMatch(/^Loading/);
    }
  });
});
