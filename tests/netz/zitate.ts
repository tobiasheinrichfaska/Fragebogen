// Button and link texts the documents quote („…“), looked up in what the app can show.

const squash = (text: string) =>
  text
    .replace(/[\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export interface Shown {
  text: string;
  /** Template literals with a hole, e.g. `${role}: abgeschlossen`. */
  templates: RegExp[];
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function shownBy(sources: readonly string[]): Shown {
  const code = sources.map((source) =>
    // Comments may still name a button that is gone.
    source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/.*$/gm, '$1'),
  );
  const templates = code.flatMap((source) =>
    [...source.matchAll(/`([^`]*\$\{[^`]*)`/g)].flatMap((m) => {
      const parts = squash(m[1] ?? '').split(/\$\{[^}]*\}/);
      return parts.join('').trim().length >= 8
        ? [new RegExp(`^${parts.map(escaped).join('.{1,80}?')}$`)]
        : [];
    }),
  );
  return { text: squash(code.join('\n')), templates };
}

export interface Quote {
  line: number;
  text: string;
}

const QUOTE = /„([^“”"]{1,300}?)[“”"]/g;

/** FEATURES_REQUIRED also writes a button with straight quotes. */
export const STRAIGHT = /(?<![\p{L}\d„])"([^"\n]{3,80}?)"(?![\p{L}\d])/gu;

export function quotes(
  doc: string,
  wanted: (before: string, after: string) => boolean,
  straight = false,
): Quote[] {
  return [...doc.matchAll(QUOTE), ...(straight ? doc.matchAll(STRAIGHT) : [])]
    .filter((m) => wanted(doc.slice(0, m.index), doc.slice(m.index + m[0].length)))
    .map((m) => ({ line: doc.slice(0, m.index).split('\n').length, text: squash(m[1] ?? '') }));
}

/** A quote of a manual test that names something to press or follow. */
export const pressed = (before: string, after: string) =>
  /\*\*$/.test(before) ||
  /(Knopf|Schaltfläche|Link|Reiter|Button)(s)?(\s+(wie|namens))?\s*\**$/i.test(before) ||
  /^\**\s*(an)?(klicken|tippen|antippen|drücken)/.test(after) ||
  /^\**\s*(wählen|öffnen)\b/.test(after);

export function isShown(quote: string, shown: Shown): boolean {
  // "…" and numbers stand for what varies; the fixed pieces must all be there.
  const text = shown.text.toLowerCase();
  return quote
    .split(/…|\b(?:\d+|x|y)\b/)
    .map((piece) => piece.replace(/^[\s.!?:,]+|[\s.!?:,]+$/g, ''))
    .filter(Boolean)
    .every(
      (piece) => text.includes(piece.toLowerCase()) || shown.templates.some((t) => t.test(piece)),
    );
}
