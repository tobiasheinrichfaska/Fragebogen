// Reads what a document says about the arguments of the named hint tests (HINT_TESTS) and holds it
// against the code. The documents are prose; only statements with a computable meaning are read:
//   - a list of type words at the start of a parenthesis ("(Betrag, Betrag, Datum; wahlweise …)"),
//   - a number of arguments ("alle 33 Felder", "zusammen 18 Felder", "acht weitere"),
//   - a reference to another test ("die Argumente von `x`", "wie `x`", "dieselben Argumente").
//
// Prose cannot be read well enough to notice every added argument. So the guide for forms also
// carries the full list, written from the code (`signatureTable`); that one is compared as a whole.
import type { FieldType } from '../../src/logic/model';

export interface Signature {
  args: readonly FieldType[];
  optional?: number;
}
export type Tests = Readonly<Record<string, Signature>>;

export interface Mention {
  names: string[];
  /** The parenthesis behind the names. */
  body: string;
  /** The line (table row) it stands in, which may go on about the list. */
  line: string;
}

const NAME = /`([A-Za-z0-9]+)`/g;
/** What may stand between two names that share one parenthesis. */
const JOINT = /^(\s|,|und|oder|das|ihr|Gegenteil)*$/;

/** The names with the parenthesis that describes them. */
export function mentions(text: string, tests: Tests): Mention[] {
  const found = [...text.matchAll(NAME)].filter((m) => tests[m[1] ?? ''] !== undefined);
  const result: Mention[] = [];
  let group: string[] = [];
  let end = 0;
  for (const match of found) {
    // A name inside the parenthesis of an earlier mention is a reference, not a new subject.
    if (match.index < end) continue;
    if (!JOINT.test(text.slice(end, match.index))) group = [];
    group.push(match[1] ?? '');
    end = match.index + match[0].length;
    const open = /^\s*\(/.exec(text.slice(end));
    if (!open) continue;
    const from = end + open[0].length;
    let depth = 1;
    let to = from;
    for (; to < text.length && depth > 0; to++) {
      if (text[to] === '(') depth++;
      if (text[to] === ')') depth--;
    }
    const lineEnd = text.indexOf('\n', to);
    result.push({
      names: group,
      body: text.slice(from, to - 1),
      line: text.slice(text.lastIndexOf('\n', from) + 1, lineEnd < 0 ? text.length : lineEnd),
    });
    group = [];
    end = to;
  }
  return result;
}

const WORDS: Readonly<Record<string, FieldType>> = {
  Betrag: 'money',
  Beträge: 'money',
  'Ja/Nein': 'boolean',
  Datum: 'date',
  Zahl: 'number',
  Zahlen: 'number',
  Auswahl: 'choice',
  Mehrfachauswahl: 'multiChoice',
  Text: 'text',
  IBAN: 'iban',
  Versicherungsnummer: 'svNumber',
  Monat: 'month',
};
const TYPE =
  /^(?:(\d+) )?(Mehrfachauswahl|Versicherungsnummer|Ja\/Nein|Betrag|Beträge|Datum|Zahlen|Zahl|Auswahl|Text|IBAN|Monat)(?:-Spalte)?(?![\p{L}-])/u;
const FILLER = /^(?:\s|,|;|und\b|dann\b|dazu\b|dahinter\b|wahlweise\b|wenn gewünscht\b|ein\b)*/u;
const MARKER = /wahlweise|wenn gewünscht/;

/** The type words a parenthesis starts with, how many stand before "wahlweise", and the rest. */
function leadingTypes(body: string): { types: FieldType[]; before: number; rest: string } {
  const types: FieldType[] = [];
  let rest = body;
  let before = -1;
  for (;;) {
    const filler = FILLER.exec(rest)?.[0] ?? '';
    const match = TYPE.exec(rest.slice(filler.length));
    if (!match) return { types, before: before < 0 ? types.length : before, rest };
    if (before < 0 && MARKER.test(filler)) before = types.length;
    const type = WORDS[match[2] ?? ''] as FieldType;
    types.push(...Array<FieldType>(Number(match[1] ?? 1)).fill(type));
    rest = rest.slice(filler.length + match[0].length);
  }
}

const mandatory = (test: Signature) => test.args.length - (test.optional ?? 0);
const lengths = (test: Signature) => [mandatory(test), test.args.length];
const contains = (args: readonly FieldType[], block: readonly FieldType[]) =>
  args.some((_a, i) => block.every((type, k) => args[i + k] === type));
const AUSHILFE = 'kurzfristigGegeben';
/** Kind of bAV, contribution and subsidy: said once for all pay tests (payProblems checks that). */
const BAV: readonly FieldType[] = ['choice', 'money', 'money'];
const bavAt = (args: readonly FieldType[]) =>
  args.findIndex((_a, i) => BAV.every((type, k) => args[i + k] === type));
const withoutBav = (args: readonly FieldType[]) => {
  const at = bavAt(args);
  return at < 0 ? args : [...args.slice(0, at), ...args.slice(at + BAV.length)];
};
const NUMBERS: Readonly<Record<string, number>> = { drei: 3, vier: 4, fünf: 5, acht: 8, elf: 11 };
const number = (text: string) => NUMBERS[text] ?? Number(text);

/** What a mention says that the code does not do. `previous`: the tests named just before it. */
export function problems(mention: Mention, previous: string | undefined, tests: Tests): string[] {
  const out: string[] = [];
  const { body } = mention;
  // Explanations behind the colon are prose; the list itself stands in front of it.
  const head = (body.split(':')[0] ?? '').trim();
  for (const name of mention.names) {
    const test = tests[name] as Signature;
    const say = (what: string) => out.push(`${name} (${String(test.args.length)} args): ${what}`);
    const { types, before, rest } = leadingTypes(head);
    if (types.length > 0) {
      const wrong = types.findIndex((type, i) => test.args[i] !== type);
      if (wrong >= 0) {
        say(
          `„${head.slice(0, 80)}“ – argument ${String(wrong + 1)} is ${test.args[wrong] ?? 'none'}`,
        );
      } else if (
        rest.trim() === '' &&
        !MARKER.test(head) &&
        // Where the parenthesis goes on ("dahinter …"), the list is only its start.
        !/\b(dahinter|dazu|danach|dann)\b/.test(body)
      ) {
        const further = /\b(vier|drei|fünf) weitere Argumente/.exec(mention.line)?.[1];
        const unsaid =
          (bavAt(test.args) < 0 ? 0 : BAV.length) + (further === undefined ? 0 : number(further));
        const allowed = lengths(test).flatMap((n) => [n, n - unsaid]);
        if (!allowed.includes(types.length)) {
          say(
            `„${head.slice(0, 80)}“ lists ${String(types.length)}, the test takes ${lengths(test).join('/')}`,
          );
        }
      } else if (MARKER.test(head) && before !== types.length && before !== mandatory(test)) {
        say(
          `„${head.slice(0, 80)}“: ${String(before)} before „wahlweise“, mandatory ${String(mandatory(test))}`,
        );
      }
    }
    // "wahlweise …": the types named behind it are all the arguments a form may leave out.
    const tail = head.split(/\bwahlweise\b/)[1] ?? '';
    const named = [
      ...tail.matchAll(
        /(?<![\p{L}-])(Ja\/Nein|Betrag|Datum|Zahl|Auswahl)(?![\p{L}-])|„gültig ab“/gu,
      ),
    ].length;
    // "zuletzt, wahlweise": only the last of them is named here.
    if (named > 0 && !/zuletzt/.test(head) && named !== (test.optional ?? 0)) {
      say(
        `„wahlweise${tail.slice(0, 80)}“ names ${String(named)} of ${String(test.optional ?? 0)} optional arguments`,
      );
    }
    // A count of this test's (or a named test's) arguments.
    for (const m of body.matchAll(
      /\b(alle|dieselben|die ersten|die|zusammen) (\d+|drei|vier|fünf|acht|elf)(?![\p{L}\d])( Felder\b| Argumente\b)?( von `(\w+)`| der Aushilfe-Tests)?/gu,
    )) {
      const [whole, lead = '', count = '', noun, of, named] = m;
      // "die drei Argumente der Entgeltumwandlung" counts no test; a bare number only after
      // "die ersten" and "zusammen".
      if (noun === undefined && of === undefined && !/^(die ersten|zusammen)$/.test(lead)) continue;
      if (/^ der Entgeltumwandlung/.test(body.slice(m.index + whole.length))) continue;
      const about = named ?? (of === undefined ? name : AUSHILFE);
      const target = tests[about];
      if (!target) continue;
      const n = number(count);
      // "dahinter alle 33 Felder": behind the listed ones; "alle 33 Felder und ein Datum".
      const before = /dahinter $/.test(body.slice(0, m.index)) ? types.length : 0;
      const behind = /^ und (ein|das) \w*(Datum|datum)/.test(body.slice(m.index + whole.length))
        ? 1
        : 0;
      const sum = before + n + (of === undefined ? behind : 0);
      // "alle fünf Felder, dahinter …": the fields of the test this one is named after.
      const base = Object.entries(tests).some(
        ([other, t]) => other !== about && about.startsWith(other) && lengths(t).includes(n),
      );
      if (!lengths(target).includes(sum) && !base) {
        say(`„${whole}“ – ${about} takes ${lengths(target).join('/')}`);
      }
    }
    for (const m of body.matchAll(/(\d+|drei|vier|fünf|acht|elf) weitere:/g)) {
      if (number(m[1] ?? '') !== (test.optional ?? 0)) {
        say(`„${m[0]}“ – optional arguments: ${String(test.optional ?? 0)}`);
      }
    }
    // References to another test's list.
    const references = [...head.matchAll(/(?:Argumente|Felder) von `(\w+)`|\bwie `(\w+)`/g)].map(
      (m) => m[1] ?? m[2] ?? '',
    );
    const same = /^dieselben (?:Argumente|Felder)/.test(head);
    for (const reference of same && previous !== undefined && references.length === 0
      ? [previous]
      : references) {
      const target = tests[reference];
      if (!target) {
        out.push(`${name}: refers to an unknown test ${reference}`);
        continue;
      }
      let variants = [target.args, target.args.slice(0, mandatory(target))];
      // "dieselben Felder … und ein Datum": the one before, whose own last field may differ.
      if (same && /und ein Datum/.test(head)) {
        variants = variants.map((args) => args.slice(0, -1));
      }
      variants = [...variants, ...variants.map(withoutBav)];
      if (/ohne die Elternzeit/.test(head)) {
        variants = variants.map((args) => args.slice(0, args.lastIndexOf('boolean')));
      }
      if (!variants.some((block) => contains(test.args, block))) {
        say(
          `„${head.slice(0, 80)}“ – the arguments of ${reference} (${lengths(target).join('/')}) are not in it`,
        );
      } else if (/dazu ein Datum$/.test(head)) {
        const extended = variants.some((args) => args.join() + ',date' === test.args.join());
        if (!extended) say(`„${head.slice(0, 80)}“ – not ${reference} and one date`);
      }
    }
  }
  return out;
}

/** Every mention of a section checked; a mention of one name is what "dieselben" refers to next. */
export function hintProblems(section: string, tests: Tests): string[] {
  let previous: string | undefined;
  return mentions(section, tests).flatMap((mention) => {
    const out = problems(mention, previous, tests);
    previous = mention.names[0];
    return out;
  });
}

/** The pay tests named in the sentence about converted pay take kind, contribution and subsidy. */
export function payProblems(section: string, tests: Tests): string[] {
  const sentence = /Die Entgelt-Tests \(([^)]*)\)/.exec(section)?.[1] ?? '';
  return [...sentence.matchAll(NAME)]
    .map((m) => m[1] ?? '')
    .filter((name) => !contains(tests[name]?.args ?? [], ['choice', 'money', 'money']))
    .map((name) => `${name}: takes no bAV kind, contribution and subsidy`);
}

const START = '<!-- HINT_TESTS: npm run catalogue -->';
const END = '<!-- /HINT_TESTS -->';

/** The document with its list of arguments written anew from the code. */
export function withSignatures(doc: string, tests: Tests): string {
  const [from, to] = [doc.indexOf(START), doc.indexOf(END)];
  if (from < 0 || to < from) throw new Error('The list of arguments has lost its marks.');
  const list = (types: readonly FieldType[]) => types.map((type) => `\`${type}\``).join(', ');
  const lines = Object.entries(tests).map(([name, test]) => {
    const optional = test.args.slice(mandatory(test));
    return `- **\`${name}\`** ${String(test.args.length)}: ${list(test.args.slice(0, mandatory(test)))}${
      optional.length === 0
        ? ''
        : ` – wahlweise dahinter bis zu ${String(optional.length)}: ${list(optional)}`
    }`;
  });
  return `${doc.slice(0, from + START.length)}\n\n${lines.join('\n')}\n\n${doc.slice(to)}`;
}
