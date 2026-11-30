/**
 * Small color helpers for school accent colors (a registry `colorGradientTag`
 * is a #rrggbb string). Used to keep school-colored text on the light
 * login card readable (WCAG AA) whatever color a school picks.
 */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The color (trimmed, case kept) when it is a valid #rrggbb hex color, otherwise `fallback`. */
export function normalizeHexColor(value: unknown, fallback: string): string {
  const color = typeof value === 'string' ? value.trim() : '';
  return HEX_COLOR.test(color) ? color : fallback;
}

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance(hex: string): number {
  const [red, green, blue] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio between two #rrggbb colors (1–21). */
export function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Blends `amount` (0–1) of `to` into `from`, like CSS color-mix in sRGB. */
export function mixColors(from: string, to: string, amount: number): string {
  const start = channels(from);
  const end = channels(to);
  return `#${start.map((channel, index) => Math.round(channel + (end[index] - channel) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/** The color shaded toward black just enough to be readable (AA, 4.5:1) as text on `surface`. */
export function readableTextColor(color: string, surface = '#ffffff'): string {
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mixColors(color, '#000000', step / 20);
    if (contrastRatio(candidate, surface) >= 4.5) return candidate;
  }
  return '#000000';
}
