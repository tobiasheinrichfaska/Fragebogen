// Button and link texts the documents quote („…“), looked up in the texts the app can show: the
// strings and the JSX of the sources, the values of the JSON files. A quote stands for a whole text
// (a button) or for words within one.
import ts from 'typescript';

const squash = (text: string) =>
  text
    .replace(/[\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Stands for whatever a text fills in, e.g. `${role}: abgeschlossen`. */
const HOLE = '\u0000';

/** A lower-case name such as `multiChoice` is code, not a text. */
const isCode = (text: string) => /^[a-z]+[A-Z\d_]\w*$|^[\w./@-]+\.[a-z]+$|^[-_./#]/.test(text);

/** The texts of a TypeScript or JavaScript source, as a person reads them. */
export function textsOfCode(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  /** Every way the parts can be put together; a few are enough. */
  const joined = (parts: readonly string[][]) =>
    parts.reduce(
      (all, part) => all.flatMap((start) => part.map((end) => start + end)).slice(0, 32),
      [''],
    );
  const written = (node: ts.Node): string[] => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) return [node.text];
    if (ts.isTemplateExpression(node)) {
      return joined([
        [node.head.text],
        ...node.templateSpans.flatMap((s) => [written(s.expression), [s.literal.text]]),
      ]);
    }
    if (ts.isParenthesizedExpression(node)) return written(node.expression);
    if (ts.isConditionalExpression(node)) {
      return [...written(node.whenTrue), ...written(node.whenFalse)];
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return joined([written(node.left), written(node.right)]);
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return joined(node.children.map(written));
    if (ts.isJsxExpression(node)) return node.expression ? written(node.expression) : [''];
    return [HOLE];
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateExpression(node) ||
      ts.isBinaryExpression(node) ||
      ts.isJsxText(node) ||
      ts.isJsxElement(node) ||
      ts.isJsxFragment(node)
    ) {
      found.push(...written(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The texts of a JSON file; `{feld}` in a question is filled in. */
export function textsOfJson(source: string): string[] {
  const found: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === 'string') found.push(value.replace(/\{[^{}]*\}/g, HOLE));
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(visit);
  };
  visit(JSON.parse(source));
  return found;
}

export interface Shown {
  whole: ReadonlySet<string>;
  /** Texts with something filled in. */
  filled: readonly string[];
  /** Every text, a line each. */
  all: string;
}

/** Without the marks at the ends, which a quote may leave out. */
const bare = (text: string) => squash(text).replace(/^[\s.!?:,…–]+|[\s.!?:,…–]+$/g, '');

export function shownBy(texts: readonly string[]): Shown {
  const clean = [...new Set(texts.map(bare))].filter((text) => text !== '' && !isCode(text));
  const [filled, whole] = [true, false].map((hole) =>
    clean.filter((t) => t.includes(HOLE) === hole),
  );
  return {
    whole: new Set(whole),
    filled: (filled ?? []).filter((t) => /\p{L}{3}/u.test(t)),
    all: `\n${clean.join('\n')}\n`,
  };
}

export interface Quote {
  line: number;
  text: string;
}

/** Also with a quote inside: „PDF „x.pdf“ erstellt“. */
const QUOTE = /„((?:„[^„“”"]*[“”"]|[^„“”"]){1,300}?)[“”"]/g;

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

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The most letters of `quote` that stand as written in `text`, whose holes take anything; -1 where
 * it does not fit. Not `whole`: the quote may be a part of the text.
 */
function lettersIn(quote: string, text: string, whole: boolean): number {
  const letter = (c: string | undefined) => (c !== undefined && /\p{L}/u.test(c) ? 1 : 0);
  // row[i]: the best for the first i characters of the quote, up to the character of `text` read.
  let row: number[] = Array.from({ length: quote.length + 1 }, (_v, i) =>
    i === 0 || (i === 1 && quote[0] === HOLE) ? 0 : -1,
  );
  let best = -1;
  for (const [at, c] of [...text].entries()) {
    const next = row.map((_v, i) => {
      if (c === HOLE || quote[i - 1] === HOLE) {
        // Either side fills the other in.
        return Math.max(row[i] ?? -1, ...(i > 0 ? [row[i - 1] ?? -1] : []));
      }
      const before = i > 0 && quote[i - 1] === c ? (row[i - 1] ?? -1) : -1;
      return before < 0 ? -1 : before + letter(c);
    });
    // A hole takes several characters of the quote.
    for (let i = 1; i <= quote.length; i++) {
      if (c === HOLE || quote[i - 1] === HOLE) next[i] = Math.max(next[i] ?? -1, next[i - 1] ?? -1);
    }
    if (!whole) {
      if (letter(c) === 0) next[0] = 0;
      if (letter(text[at + 1]) === 0) best = Math.max(best, next[quote.length] ?? -1);
    }
    row = next;
  }
  return whole ? (row[quote.length] ?? -1) : best;
}

/** Whether `text`, filled in with other texts of the app, gives the quote. */
function filledWith(quote: string, text: string, shown: Shown): boolean {
  const parts = new RegExp(`^${text.split(HOLE).map(escaped).join('(.*?)')}$`, 'u').exec(quote);
  return parts?.slice(1).every((part) => part === '' || shown.whole.has(bare(part))) === true;
}

/** `whole`: the quote names a button or link, so it is all of a text. */
export function isShown(quote: string, shown: Shown, whole: boolean): boolean {
  const text = bare(quote);
  if (shown.whole.has(text)) return true;
  const edge = (part: string) => `(?<!\\p{L})${part}(?!\\p{L})`;
  if (!whole && new RegExp(edge(escaped(text)), 'u').test(shown.all)) return true;
  // "…" in the quote stands for what is left out.
  const open = squash(quote)
    .replace(/[.!?:,–]+$/, '')
    .replace(/\s*…\s*/g, HOLE);
  if (open.replaceAll(HOLE, '').trim() === '') return false;
  if (open.includes(HOLE)) {
    const like = open.split(HOLE).map(escaped).join('[^\\n]*?');
    if (new RegExp(whole ? `\\n${like}\\n` : edge(like), 'u').test(shown.all)) return true;
  }
  // Filled-in texts: at least half of the letters stand there as written, or what is filled in is
  // a text of the app too.
  const letters = [...text].filter((c) => /\p{L}/u.test(c)).length;
  const words = text.match(/\p{L}{3,}/gu) ?? [];
  return shown.filled.some(
    (filled) =>
      words.some((word) => filled.includes(word)) &&
      (lettersIn(open, filled, whole) >= Math.max(3, letters / 2) ||
        filledWith(text, filled, shown)),
  );
}
