import { describe, expect, it } from 'vitest';
import { schoolLoginPath, schoolLoginUrl } from './school-login-links';

describe('school-specific sign-in links', () => {
  it('builds the sign-in path from a registry document ID', () => {
    expect(schoolLoginPath('san-roque-es')).toBe('/login/san-roque-es');
  });

  it('builds the full sign-in URL on the given origin', () => {
    expect(schoolLoginUrl('128528', 'https://edash.example')).toBe('https://edash.example/login/128528');
  });

  it.each(['', '../other', 'school/other', 'School A', 'https://other.test', 'a'.repeat(64)])('rejects invalid registry ID %s', (id) => {
    expect(() => schoolLoginPath(id)).toThrow();
  });
});
