/** Preserve leading zeroes and legacy mixed codes. Never guess from part of a link or a longer code. */
export function compactPin(value: string): string | null {
  const compact = value.replace(/[\s-]/g, '');
  return /^[A-Za-z0-9]{1,6}$/.test(compact) ? compact.toUpperCase() : null;
}

export function pastePin(cells: string[], index: number, text: string) {
  const part = compactPin(text);
  if (!part) return null;
  const start = part.length === 6 ? 0 : index;
  if (start + part.length > cells.length) return null;
  const next = cells.slice();
  next.splice(start, part.length, ...part);
  const empty = next.indexOf('', start + part.length);
  return { cells: next, focus: empty >= 0 ? empty : next.includes('') ? next.indexOf('') : 5 };
}
