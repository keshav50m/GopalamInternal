/** Display milligrams by truncation; stored values retain their full precision. */
export function formatWeight(value: string | number): string {
  const text = String(value).trim();
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (!match[2] && !match[3])) return text;
  return `${match[1]}${match[2] || '0'}.${(match[3] || '').padEnd(3, '0').slice(0, 3)}`;
}
