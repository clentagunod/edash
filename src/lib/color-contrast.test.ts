import { describe, expect, it } from 'vitest';
import { contrastRatio, mixColors, normalizeHexColor, readableTextColor } from './color-contrast';

describe('color contrast', () => {
  it('keeps a valid #rrggbb color as given, trimmed', () => {
    expect(normalizeHexColor(' #B4232C ', '#667064')).toBe('#B4232C');
  });

  it.each([undefined, null, '', 'red', '#12345', '#1234567', 42])('uses the fallback for %s', (value) => {
    expect(normalizeHexColor(value, '#667064')).toBe('#667064');
  });

  it('measures black on white as the maximum contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('mixes colors in sRGB like CSS color-mix', () => {
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('leaves a school color unchanged when it is already readable as text on white', () => {
    expect(readableTextColor('#b4232c')).toBe('#b4232c');
  });

  it.each(['#facc15', '#a3e635', '#ffffff', '#4fd8c6'])('darkens %s just enough to be readable as text on white', (color) => {
    expect(contrastRatio(readableTextColor(color), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(readableTextColor(color)).not.toBe('#000000');
  });
});
