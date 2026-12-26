// Safety net of pairs for the common cases (docs/plan-testabdeckung.md; the owner on 2026-12-26: gaps are closed
// for common cases and the published examples, more when it is needed): a few hundred questionnaires in which
// every pair of answers a common case can hold occurs, the keys compared per branch with what the law says
// (haeufigeFaelle.ts). A failure names the branch and the answers the wrong questionnaires share. More:
// NETZ=weit, in parts with NETZ_TEIL=1, 2, …
import { derive, isRareCase } from '../../src/logic/derivations';
import { fieldStates } from '../../src/logic/form';
import { activeExclusions } from '../../src/logic/hints';
import type { FieldDefinition, FieldValue, Questionnaire } from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { optionsOf } from '../../src/logic/options';
import { createQuestionnaire, currentPart, startPart } from '../../src/logic/questionnaire';
import { ANLAGE_16 } from '../support/anlage16';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import { form } from '../support/svRegeln';
import { COMMON, draw, soll, type Drawn, type Soll } from './haeufigeFaelle';
import { dice } from './zufall';

const WIDE = process.env['NETZ'] === 'weit';
const PART = Number(process.env['NETZ_TEIL'] ?? '1');
/** Few of them are chosen and judged, with NETZ=weit all of them (about two minutes). */
const DRAWN = 6_000;
const FIRST = WIDE ? 100_000 * PART : 1;

/** The branches, as people name them, with the proposals that give their keys. */
const BRANCHES: Record<string, readonly (keyof Soll)[]> = {
  Personengruppe: ['personengruppe'],
  KV: ['bgrKv'],
  RV: ['bgrRv'],
  AV: ['bgrAv'],
  PV: ['bgrPv'],
  Übergangsbereich: ['uebergangsbereich'],
  Tätigkeitsschlüssel: ['tsSchule', 'tsAusbildung', 'tsUeberlassung', 'tsVertrag'],
};
const PROPOSALS = Object.values(BRANCHES).flat();

const { definition } = form;
const DERIVATIONS = (definition.derivations ?? []).filter(({ id }) =>
  (PROPOSALS as string[]).includes(id),
);
/** Each digit on its own: joined proposals hide which one is wrong. */
const SPLIT = { ...definition, derivations: DERIVATIONS };
const FIELDS = new Map<string, FieldDefinition>(
  definition.sections.flatMap(({ fields }) => fields.map((field) => [field.id, field])),
);
const TABLE_OF = new Map(
  [...FIELDS.values()].flatMap(({ id, columns = [] }) => columns.map((column) => [column.id, id])),
);

/** Fields a piece of a definition reads; a column stands for its table. */
function read(node: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(node)) for (const child of node) read(child, into);
  else if (typeof node === 'object' && node !== null) {
    const { field, args } = node as { field?: unknown; args?: unknown };
    for (const id of [field, ...(Array.isArray(args) ? args : [])]) {
      if (typeof id === 'string') into.add(TABLE_OF.get(id) ?? id);
    }
    for (const child of Object.values(node)) read(child, into);
  }
  return into;
}
const READ = Object.fromEntries(
  Object.entries(BRANCHES).map(([name, ids]) => [
    name,
    read(DERIVATIONS.filter(({ id }) => (ids as string[]).includes(id)).map(({ rules }) => rules)),
  ]),
);
/** Those the rules, or the list of common cases, read, and the questions that open them. */
const NEEDED = read([DERIVATIONS, definition.commonCases]);
for (const id of NEEDED) {
  const { showIf, requiredIf } = FIELDS.get(id) ?? {};
  read([showIf, requiredIf], NEEDED);
}

const EMPTY = ['person', 'arbeitgeber'].reduce(
  (q, role) => ok(startPart(q, form, role)),
  createQuestionnaire(QUESTIONNAIRE_ID, form),
);

/** The answers in the form; what it does not ask then is left out, what it needs and lacks is an error here. */
function questionnaireOf(drawn: Drawn): Questionnaire {
  const partOf = (role: 'person' | 'arbeitgeber') => {
    const part = currentPart(EMPTY, role);
    if (!part) throw new Error(role);
    const data: Record<string, FieldValue> = { ...part.data };
    for (const [id, raw] of Object.entries(drawn[role])) {
      const field = FIELDS.get(id);
      const value = field && normalizeFieldValue(field, raw);
      if (value?.ok !== true) throw new Error(`refused: ${id} = ${JSON.stringify(raw)}`);
      data[id] = value.value;
    }
    const states = fieldStates(definition, role, data);
    const kept = Object.entries(data).map(([id, value]) => [
      id,
      states.get(id)?.visible === true ? value : null,
    ]);
    const open = [...states].filter(([id, { missing }]) => missing && NEEDED.has(id));
    if (open.length > 0)
      throw new Error(`no answer drawn for ${open.map(([id]) => id).join(', ')}`);
    return [role, [{ ...part, data: Object.fromEntries(kept) as typeof data }]];
  };
  return { ...EMPTY, parts: Object.fromEntries([partOf('person'), partOf('arbeitgeber')]) };
}

const PAYS: readonly [limit: number, name: string][] = [
  [325, 'bis 325 €'],
  [633, 'Minijob'],
  [2000, 'Übergangsbereich'],
  [6450, 'bis zur JAEG'],
  [Infinity, 'über der JAEG'],
];
/** An answer as one of few: an option, yes or no, the class of a pay, the birth date against the Regelaltersgrenze. */
function answerOf(field: FieldDefinition, value: FieldValue): string | undefined {
  if (value === null) return undefined;
  if (field.type === 'money') return PAYS.find(([limit]) => Number(value) <= limit)?.[1];
  if (field.id === 'geburtsdatum') {
    return String(value) <= '1959-11-02'
      ? 'alt'
      : String(value) <= '1961-07-01'
        ? 'fraglich'
        : 'jung';
  }
  return field.type === 'boolean' || field.type === 'choice' ? String(value) : undefined;
}

interface Filled {
  fall: string;
  q: Questionnaire;
  wanted: Soll;
  answers: string[];
  pairs: string[];
}
function filled(seed: number): Filled {
  const drawn = draw(dice(seed));
  const q = questionnaireOf(drawn);
  const answers = (['person', 'arbeitgeber'] as const).flatMap((role) =>
    Object.entries(currentPart(q, role)?.data ?? {}).flatMap(([id, value]) => {
      const field = FIELDS.get(id);
      const answer = field && NEEDED.has(id) ? answerOf(field, value ?? null) : undefined;
      return answer === undefined ? [] : [`${id}=${answer}`];
    }),
  );
  answers.push(`Fall=${drawn.fall}`);
  answers.sort();
  // Not needed where all of them are judged. Two answers belong together when one branch reads both; the common case itself counts as an answer to all.
  const names = answers.map((answer) => answer.slice(0, answer.indexOf('=')));
  const pairs = (WIDE ? [] : answers).flatMap((a, i) =>
    answers.slice(i + 1).flatMap((b, j) => {
      const [x = '', y = ''] = [names[i], names[i + 1 + j]];
      return x === 'Fall' ||
        y === 'Fall' ||
        Object.values(READ).some((ids) => ids.has(x) && ids.has(y))
        ? [`${a} + ${b}`]
        : [];
    }),
  );
  return { fall: drawn.fall, q, wanted: soll(drawn), answers, pairs };
}

/** Few of them that together hold every pair of all: those that add most come first. */
function chosen(all: readonly Filled[]): Filled[] {
  const missing = new Set(all.flatMap(({ pairs }) => pairs));
  const list: Filled[] = [];
  for (const least of [400, 200, 100, 50, 25, 12, 6, 3, 1]) {
    for (const entry of all) {
      if (missing.size === 0) return list;
      if (entry.pairs.filter((pair) => missing.has(pair)).length < least) continue;
      entry.pairs.forEach((pair) => missing.delete(pair));
      list.push(entry);
    }
  }
  return list;
}

const POOL = Array.from({ length: DRAWN }, (_, i) => filled(FIRST + i));
const NET = WIDE ? POOL : chosen(POOL);

/** The questionnaires of the net with the keys the app gives. */
const JUDGED = NET.map((entry) => {
  const results = derive(entry.q, SPLIT);
  return { ...entry, results, of: (id: keyof Soll) => results.find((result) => result.id === id) };
});

/** The answers all of them share: what a cause has to be among. */
const shared = ([first, ...rest]: readonly Filled[]) =>
  (first?.answers ?? []).filter((answer) => rest.every(({ answers }) => answers.includes(answer)));

/** Where a common case still leaves something open, so that „prüfen“ is right. */
const OPEN: Partial<Record<keyof Soll, (answers: readonly string[]) => boolean>> = {
  // DEÜV Anlage 5: 9 only where nothing is known.
  tsSchule: (answers) => answers.includes('schulabschluss=unbekannt'),
  tsAusbildung: (answers) => answers.includes('berufsabschluss=unbekannt'),
  // Who pays the contribution, 9 or 0.
  bgrKv: (answers) => answers.includes('agFirmenzahler=unbekannt'),
  // School and a training at once: one of the two answers is old. And hours no working-time model tells.
  bgrAv: (answers) =>
    (answers.includes('status=schueler') && answers.includes('agBeschaeftigungsart=ausbildung')) ||
    (answers.includes('leistungArbeitslos=arbeitslosengeld') &&
      answers.includes('agArbeitszeitmodell=anderes')),
};

/**
 * Answers no common case can hold („*“: the question is not asked there): each one alone makes a case rare or
 * belongs to a kind of employment outside the list. An answer the form adds has to be drawn in
 * haeufigeFaelle.ts or named here.
 */
const NOT_COMMON: Record<string, readonly string[]> = {
  agAtzModell: ['*'],
  agAusserbetrieblich: ['true'],
  agBeschaeftigungsart: ['dualesStudium', 'freiwilligendienst', 'vorruhestand', 'pruefen'],
  agEntgeltArt: ['keines'],
  agArbeitszeitmodell: ['altersteilzeit'],
  // Says that nobody is insured by choice although the pay is above the limit.
  agFirmenzahler: ['nichtFreiwillig'],
  agPraktikumArt: [
    'pflichtVorNach',
    'orientierung',
    'begleitend',
    'freiwillig',
    'einstiegsqualifizierung',
  ],
  agRahmenvereinbarung: ['true'],
  agRandzeiten: ['*'],
  agSvAusland: ['true'],
  auslandsrenteArt: ['*'],
  beamtBeihilfe: ['*'],
  bezugPension: ['true'],
  elternzeitAnderswo: ['true'],
  krankenversicherung: ['anderweitig', 'keine'],
  kvBefreiung: ['ja', 'unbekannt'],
  kvBefreiungGrund: ['*'],
  pensionArt: ['*'],
  pkvBestand2002: ['ja', 'unbekannt'],
  ragErreicht: ['unbekannt'],
  rentenart: [
    'altersteil',
    'emVoll',
    'emTeil',
    'ausland',
    'alterskasse',
    'versorgungswerkAlter',
    'versorgungswerkAndere',
  ],
  ruhendeBeschaeftigung: ['elternzeitHier', 'unbezahlterUrlaub'],
  rvBefreiungWunsch: ['schonBefreit'],
  rvNieVersichert: ['*'],
  rvVerzicht: ['ja', 'beratung'],
  selbstHauptberuf: ['*'],
  status: ['ausbildungAnderswo', 'beamter', 'dienst', 'selbstaendig', 'sonstiges'],
  studienArt: ['teilzeit', 'dual', 'promotion'],
  teilrenteUeberZweiDrittel: ['*'],
  urlaubssemester: ['true'],
  versorgungswerk: ['befreit', 'beantragt', 'offen'],
};

describe('every pair of answers a common case can hold', { timeout: 300_000 }, () => {
  it.each(Object.entries(BRANCHES))('%s: the key the law gives', (_branch, ids) => {
    const wrong = new Map<string, Filled[]>();
    for (const entry of JUDGED) {
      for (const id of ids) {
        const { value = '–', reason = '' } = entry.of(id) ?? {};
        if (value === entry.wanted[id]) continue;
        const text = `${id}: ${value} instead of ${entry.wanted[id]} – ${reason}`;
        wrong.set(text, [...(wrong.get(text) ?? []), entry]);
      }
    }
    expect(
      [...wrong].map(([text, entries]) => ({
        text,
        times: entries.length,
        shared: shared(entries),
      })),
    ).toEqual([]);
  });

  it('says „prüfen“ only where an answer leaves something open', () => {
    const needless = JUDGED.flatMap(({ of, answers }) =>
      PROPOSALS.flatMap((id) => {
        const result = of(id);
        return result?.check === true && OPEN[id]?.(answers) !== true
          ? [`${id}: ${result.reason} (${answers.join(' ')})`]
          : [];
      }),
    );
    expect(needless).toEqual([]);
    // Who pays is asked for: 9 may be 0.
    const unknown = JUDGED.filter(({ of }) => of('bgrKv')?.value === '9').filter(({ answers }) =>
      answers.includes('agFirmenzahler=unbekannt'),
    );
    expect(unknown.length).toBeGreaterThan(0);
    expect(unknown.filter(({ of }) => of('bgrKv')?.check !== true)).toEqual([]);
  });

  it('is the common case it was drawn as: no mark of a rare one, no exclusion', () => {
    const { commonCases } = definition;
    if (!commonCases) throw new Error('the form names no common cases');
    const only = new Map(
      commonCases.cases.map((entry) => [
        entry.id,
        { ...definition, commonCases: { ...commonCases, cases: [entry] } },
      ]),
    );
    const others = JUDGED.filter(
      ({ q, fall, results }) =>
        isRareCase(q, only.get(fall) ?? definition, results) ||
        activeExclusions(q, definition).length > 0,
    );
    expect(others.map(({ fall, answers }) => `${fall}: ${answers.join(' ')}`)).toEqual([]);
  });

  it('gives only keys that may stand together (DEÜV Anlage 16)', () => {
    const digits = ['bgrKv', 'bgrRv', 'bgrAv', 'bgrPv'] as const;
    const refused = JUDGED.flatMap(({ of }) => {
      const group = of('personengruppe')?.value ?? '–';
      const key = digits.map((id) => of(id)?.value ?? '–');
      return key.every((digit, i) => ANLAGE_16[group]?.[i]?.includes(digit) === true)
        ? []
        : [`${group} ${key.join('')}`];
    });
    expect(refused).toEqual([]);
  });

  it('knows every common case and every answer the rules read', () => {
    expect(Object.keys(COMMON)).toEqual(definition.commonCases?.cases.map(({ id }) => id));
    const seen = new Set(POOL.flatMap(({ answers }) => answers));
    const read = new Set(Object.values(READ).flatMap((ids) => [...ids]));
    const unseen = [...read].flatMap((id) => {
      const field = FIELDS.get(id);
      if (!field) throw new Error(`no such field: ${id}`);
      const options =
        field.type === 'boolean'
          ? ['true', 'false']
          : field.type === 'choice'
            ? optionsOf(field).map((option) => option.id)
            : [];
      const missing = options.filter((option) => !seen.has(`${id}=${option}`));
      if (missing.length === 0) return [];
      return [[id, missing.length === options.length ? ['*'] : missing] as const];
    });
    expect(Object.fromEntries(unseen)).toEqual(NOT_COMMON);
  });
});
