// Stored numbers and amounts as people read them in German: "1234.50" → "1.234,50".

/** `1234567` → `1.234.567`; text that is no whole number stays as it is. */
function thousands(integer: string): string {
  if (!/^\d+$/.test(integer)) return integer;
  const first = integer.length % 3 || 3;
  const groups = [integer.slice(0, first)];
  for (let at = first; at < integer.length; at += 3) groups.push(integer.slice(at, at + 3));
  return groups.join('.');
}

export function money(value: string): string {
  const [integer = '0', decimals = '00'] = value.split('.');
  return `${thousands(integer)},${decimals} €`;
}

/** `-1234.5` → `-1.234,5`; the stored decimals are kept as they are. */
export function germanNumber(value: string): string {
  const negative = value.startsWith('-');
  const [integer = '0', decimals] = (negative ? value.slice(1) : value).split('.');
  return `${negative ? '\u2212' : ''}${thousands(integer)}${decimals === undefined ? '' : `,${decimals}`}`;
}
