// Safety net for the social-security keys around regular work (Personalfragebogen 1.4.0): thousands of
// drawn cases against a reference calculator written from the law (svRechner.ts). The rule of the owner
// (2026-12-25): the right key, or a message that names the doubt; nothing goes under unnoticed. A failure
// is shrunk to its smallest case and listed once per cause. More cases: NETZ=weit, in parts with
// NETZ_TEIL=1, 2, … Fictitious data.
import { derive, isRareCase, type DerivationResult } from '../../src/logic/derivations';
import { activeExclusions, checkHints, hintLine } from '../../src/logic/hints';
import { visibility } from '../../src/logic/form';
import type { Part, Questionnaire, RoleId } from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { createQuestionnaire, currentPart, startPart } from '../../src/logic/questionnaire';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import type { Answers } from '../support/svCase';
import { form } from '../support/svRegeln';
import {
  drawCase,
  employerOf,
  FAMILIES,
  isSensible,
  personOf,
  SIMPLER,
  type Family,
} from './svFaelle';
import { judge, type Case } from './svRechner';

const WIDE = process.env['NETZ'] === 'weit';
const PART = Number(process.env['NETZ_TEIL'] ?? '1');
const CASES = WIDE ? 1_500 : 250;
/** Findings that read alike are shrunk only so often; the smallest cases tell the causes apart. */
const SHRUNK = WIDE ? 30 : 2;
const FIRST = WIDE ? 10_000 * PART : 0;

const ASPECTS = [
  ['personengruppe', 'Personengruppe'],
  ['beitragsgruppen', 'Beitragsgruppen'],
  ['uebergangsbereich', 'Übergangsbereich'],
] as const;

/** What a check hint has to speak of, so that it names the doubt between two readings at one of the keys. */
function topic(aspect: number, got: readonly string[], other: readonly string[]): RegExp {
  if (aspect === 2) return /Übergangsbereich/;
  const minijobs = [got, other].filter(([group]) => group === '109').length;
  if (minijobs === 1) return /Minijob-Grenze|Geringfügigkeitsgrenze/;
  if (minijobs === 2) return /Befreiung/;
  if (got[1]?.[0] !== other[1]?.[0]) return /Jahresarbeitsentgeltgrenze|Firmenzahler/;
  return /Regelaltersgrenze/;
}

type Kind =
  | 'wrong without a message'
  | 'open without a message'
  | 'needless „prüfen“'
  | 'rare without the mark'
  | 'common with the mark'
  | 'false hint';
interface Finding {
  kind: Kind;
  text: string;
}

const EMPTY = ['person', 'arbeitgeber'].reduce(
  (q, role) => ok(startPart(q, form, role)),
  createQuestionnaire(QUESTIONNAIRE_ID, form),
);
const FIELDS = new Map(
  form.definition.sections.flatMap(({ fields }) => fields.map((field) => [field.id, field])),
);

/**
 * The answers in the form, all of a role at once: thousands of cases one answer after the other would take
 * minutes. An answer that is refused or not asked is a mistake of the drawn case, not of the app.
 */
function questionnaireOf(c: Case): Questionnaire {
  const answered = ([role, answers]: [RoleId, Answers]): [RoleId, Part[]] => {
    const part = currentPart(EMPTY, role);
    if (!part) throw new Error(role);
    const data = { ...part.data };
    for (const [id, raw] of Object.entries(answers)) {
      const field = FIELDS.get(id);
      const value = field && normalizeFieldValue(field, raw);
      if (value?.ok !== true) throw new Error(`refused: ${role}.${id} ${JSON.stringify(c)}`);
      data[id] = value.value;
    }
    const shown = visibility(form.definition, role, data);
    const lost = Object.keys(answers).filter((id) => shown.get(id) !== true);
    if (lost.length > 0) throw new Error(`not asked: ${lost.join(', ')} ${JSON.stringify(c)}`);
    return [role, [{ ...part, data }]];
  };
  return {
    ...EMPTY,
    parts: Object.fromEntries([
      answered(['person', personOf(c)]),
      answered(['arbeitgeber', employerOf(c)]),
    ]),
  };
}

function findingsOf(c: Case): Finding[] {
  const q = questionnaireOf(c);
  if (activeExclusions(q, form.definition).length > 0) return [];
  const results = derive(q, form.definition);
  const rare = isRareCase(q, form.definition, results);
  const hintResults = checkHints(q, form.definition);
  const hints = hintResults.map(hintLine);
  const verdict = judge(c);
  const findings: Finding[] = [];
  if (verdict.common === false && !rare) {
    findings.push({ kind: 'rare without the mark', text: verdict.why.join(', ') });
  }
  if (verdict.common === true && rare) {
    findings.push({ kind: 'common with the mark', text: '' });
  }
  const seen = ASPECTS.map(([id]) => results.find((r: DerivationResult) => r.id === id));
  for (const { id, message } of hintResults) {
    if (!rare && verdict.falseHints.includes(id)) {
      findings.push({ kind: 'false hint', text: `${id}: ${message.slice(0, 120)}` });
    }
  }
  for (const said of verdict.toldAs) {
    if (!rare && !hints.some((line) => said.test(line))) {
      findings.push({ kind: 'open without a message', text: `no hint says ${said.source}` });
    }
  }
  const got = seen.map((r) => (r?.status === 'proposed' ? (r.value ?? '–') : '–'));
  // A doubt told at one key (110 instead of 101, say) need not be told at the others again.
  const told = (reading: readonly string[]) =>
    rare ||
    ASPECTS.some(
      (_, i) =>
        reading[i] !== got[i] &&
        (seen[i]?.check === true || hints.some((line) => topic(i, got, reading).test(line))),
    );
  const missed = verdict.readings.filter((r) => r !== got.join(' ') && !told(r.split(' ')));
  if (missed.length > 0) {
    findings.push({
      kind: verdict.readings.includes(got.join(' '))
        ? 'open without a message'
        : 'wrong without a message',
      text: `${got.join(' ')}, by the law ${missed.join(' or ')}`,
    });
  }
  ASPECTS.forEach(([, name], i) => {
    const result = seen[i];
    const right = verdict.readings.every((reading) => reading.split(' ')[i] === got[i]);
    if (right && verdict.settled && verdict.common === true && result?.check === true) {
      const reason = [result.reason, ...result.detail].join(' ').replace(/^.*?\(prüfen\) /, '');
      const text = `${name} ${got[i]}: ${reason.slice(0, 160)}`;
      findings.push({ kind: 'needless „prüfen“', text });
    }
  });
  return findings;
}

const same = (a: Finding) => (b: Finding) => a.kind === b.kind && a.text === b.text;

/** The smallest case that still shows the finding: every simplification tried once, twice over. */
function shrunk(c: Case, finding: Finding): Case {
  const shows = (next: Case) => {
    if (!isSensible(next)) return false;
    try {
      return findingsOf(next).some(same(finding));
    } catch {
      return false; // A simplification that no longer fits the questions.
    }
  };
  let small = c;
  for (const step of [...SIMPLER, ...SIMPLER]) {
    const next = step(small);
    if (JSON.stringify(next) !== JSON.stringify(small) && shows(next)) small = next;
  }
  return small;
}

const PLAIN: Partial<Case> = {
  days: 5,
  per: 'woche',
  fullTime: false,
  change: false,
  status: 'arbeitnehmer',
  bav: 'keine',
  health: 'gesetzlich',
  overLimit: false,
};
/** A case without what every plain one has; amounts in cents. */
const shownCase = (c: Case) =>
  Object.entries(c)
    .filter(([key, value]) => value !== PLAIN[key as keyof Case])
    .filter(([, value]) => !Array.isArray(value) || value.length > 0)
    .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`)
    .join(', ')
    .replaceAll('"', '');

/** What is left of a shrunk case: the parts, not the amounts, name the cause. */
const causeOf = (c: Case) =>
  shownCase({
    ...c,
    pay: 0,
    hours: 0,
    per: 'woche',
    days: 5,
    start: '',
    born: '',
    fullTime: false,
  }).replace(/\d+/g, '');

function sweep(family: Family) {
  const causes = new Map<string, { count: number; line: string }>();
  const alike = new Map<string, number>();
  for (let seed = FIRST; seed < FIRST + CASES; seed += 1) {
    const c = drawCase(family, seed);
    for (const finding of findingsOf(c)) {
      const key = `${finding.kind} ${finding.text}`;
      const before = alike.get(key) ?? 0;
      alike.set(key, before + 1);
      if (before >= SHRUNK) continue;
      const small = shrunk(c, finding);
      const cause = `${finding.kind} | ${causeOf(small)}`;
      const known = causes.get(cause);
      if (known) known.count += 1;
      else {
        causes.set(cause, {
          count: 1,
          line: `${finding.kind}: ${finding.text} (seed ${seed})\n  ${shownCase(small)}`,
        });
      }
    }
  }
  return [...causes.values()].map(({ count, line }) => `${count} × ${line}`);
}

describe('social-security keys around regular work, against the law', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2028, 0, 10, 12) });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it.each(FAMILIES)('%s', { timeout: 300_000 }, (family) => {
    expect(sweep(family)).toEqual([]);
  });
});
