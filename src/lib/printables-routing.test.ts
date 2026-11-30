import { describe, expect, it } from 'vitest';
import { PRINTABLES, printableKindForWorkspacePath, printableWorkspaceHref, type PrintableKind } from './printables';

describe('printable workspace lookup', () => {
  it.each(Object.keys(PRINTABLES) as PrintableKind[])('maps the %s studio URL back to its printable', kind => {
    expect(printableKindForWorkspacePath(printableWorkspaceHref(kind, ''))).toBe(kind);
  });

  it('accepts a trailing slash or legacy .html studio URL', () => {
    expect(printableKindForWorkspacePath('/pages/print-good-moral/')).toBe('good-moral');
    expect(printableKindForWorkspacePath('/pages/print-card.html')).toBe('student-card');
  });

  it.each(['/pages/student-card', '/pages/dashboard', '/login', '/pages/print-unknown', ''])('returns null for %s, which is not a print studio', path => {
    expect(printableKindForWorkspacePath(path)).toBeNull();
  });
});

describe('printable workspace URLs', () => {
  it.each(Object.keys(PRINTABLES) as PrintableKind[])('opens %s with an extensionless absolute path and an encoded school year', kind => {
    const href = printableWorkspaceHref(kind, '2026/2027 & review');
    const url = new URL(href, 'https://school.example/parent/sample-school');
    expect(url.origin).toBe('https://school.example');
    expect(url.pathname).toMatch(/^\/pages\/print-[a-z0-9-]+$/);
    expect(url.searchParams.get('schoolYear')).toBe('2026/2027 & review');
    expect(href).not.toContain('.html');
  });

  it('does not append an empty query string when the school year is omitted', () => {
    expect(printableWorkspaceHref('student-card', '')).toBe('/pages/print-card');
  });
});
