import { describe, expect, it } from 'vitest';
import { preferredSf2Worksheet } from './months';

describe('preferredSf2Worksheet', () => {
  it('selects the worksheet named for the chosen month', () => {
    expect(preferredSf2Worksheet(['Template', 'OCTOBER', 'NOVEMBER'], 'Nov')).toBe(2);
    expect(preferredSf2Worksheet(['SF2 Aug', 'SF2 Sept'], 'Sep')).toBe(1);
  });

  it('skips template sheets when the month is autodetected', () => {
    expect(preferredSf2Worksheet(['Template', 'NOVEMBER'], 'auto')).toBe(1);
    expect(preferredSf2Worksheet(['Blank SF2', 'Instructions', 'Class A'], 'auto')).toBe(2);
  });

  it('falls back to the first non-template sheet when no worksheet names the chosen month', () => {
    expect(preferredSf2Worksheet(['Template', 'Attendance'], 'Mar')).toBe(1);
  });

  it('ignores names that mention several months', () => {
    expect(preferredSf2Worksheet(['June-July', 'JULY'], 'Jul')).toBe(1);
  });

  it('keeps the first worksheet when every sheet looks like a template', () => {
    expect(preferredSf2Worksheet(['Template'], 'auto')).toBe(0);
  });
});
