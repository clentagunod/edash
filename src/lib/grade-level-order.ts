const GRADE_LEVEL_ORDER = ['Kinder', ...Array.from({ length: 12 }, (_, index) => `Grade ${index + 1}`)];

export function compareGradeLevelLabels(first: string, second: string): number {
  const rank = (label: string) => {
    const index = GRADE_LEVEL_ORDER.findIndex((grade) => grade.toLowerCase() === label.trim().toLowerCase());
    return index < 0 ? GRADE_LEVEL_ORDER.length : index;
  };
  return rank(first) - rank(second) || first.localeCompare(second, undefined, { numeric: true });
}
