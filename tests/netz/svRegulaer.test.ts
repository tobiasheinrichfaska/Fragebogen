// Safety net for the social-security keys around regular work (Personalfragebogen 1.5.0): thousands of
// drawn cases against a reference calculator written from the law (svRechner.ts). The rule of the owner
// (2026-12-25): the right key, or a message that names the doubt; nothing goes under unnoticed. A failure
// is shrunk to its smallest case and listed once per cause. More cases: NETZ=weit, in parts with
// NETZ_TEIL=1, 2, … Fictitious data.
import { derive, isRareCase, type DerivationResult } from '../../src/logic/derivations';
import { activeExclusions, checkHints, hintLine } from '../../src/logic/hints';
import { activeInfoBlocks, visibility } from '../../src/logic/form';
import type { Part, Questionnaire, RoleId } from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import {
  createQuestionnaire,
  currentPart,
  sealPart,
  startPart,
} from '../../src/logic/questionnaire';
import { fill, notAsked } from '../support/nichtsGehtUnter';
import { CASES as COMPLETE } from '../support/nichtsGehtUnterFaelle';
import {
  NONCE_EMPLOYER,
  NONCE_PERSON,
  note,
  ok,
  QUESTIONNAIRE_ID,
  STROKES,
} from '../support/sample';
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
import { mitZiffern, ZIFFERN } from './svAusbildungApp';
import { judge, ragDay, type Case } from './svRechner';

const WIDE = process.env['NETZ'] === 'weit';
const PART = Number(process.env['NETZ_TEIL'] ?? '1');
const CASES = WIDE ? 1_500 : 250;
/** Findings that read alike are shrunk only so often; the smallest cases tell the causes apart. */
const SHRUNK = WIDE ? 30 : 2;
/** Cases of a family answered the way a person does. */
const SAMPLE = 8;
const FIRST = WIDE ? 10_000 * PART : 0;

const KEYS = ['personengruppe', ...ZIFFERN, 'uebergangsbereich'] as const;
const NAMES = ['Personengruppe', 'KV', 'RV', 'AV', 'PV', 'Übergangsbereich'];
/** „101 1111 0“ as the six keys of `KEYS`. */
const keysOf = (reading: string): string[] => {
  const [group = '', digits = '', midi = ''] = reading.split(' ');
  return [group, ...digits, midi];
};

/** Text that names another value of a key: „101“, „mit ihm ergibt sich „9““, „bei Selbstzahlern 0“, „dann 5 melden“. */
const names = (key: number, value: string) => {
  // Above the JAEG it is 9 or 0, by who pays; either names the limit.
  const wanted = key === 1 && /[09]/.test(value) ? '[09]' : value;
  return key === 0
    ? new RegExp(`\\b${wanted}\\b`)
    : new RegExp(`(?:„|gilt |dann |oder |Selbstzahlern )${wanted}\\b|\\b${wanted} als `);
};
type Cause = 'shortTerm' | 'minijob' | 'exemption' | 'jaeg' | 'midi' | 'age';
/** What decides between two readings of one case. */
function causeBetween(got: readonly string[], other: readonly string[]): Cause {
  const minijobs = [got, other].filter(([group]) => group === '109').length;
  if (other[0] === '110') return 'shortTerm';
  if (minijobs === 1) return 'minijob';
  if (minijobs === 2) return 'exemption';
  if (got[1] !== other[1]) return 'jaeg';
  return got[5] !== other[5] ? 'midi' : 'age';
}

const without = (c: Case, answer: 'more' | 'exemptionPaper' | 'end') =>
  Object.fromEntries(Object.entries(c).filter(([key]) => key !== answer)) as unknown as Case;
const noExtras = (c: Case): Case => ({ ...without(c, 'more'), allowances: [], benefits: [] });
const noClaim = ({ wage, ...c }: Case): Case => ({
  ...c,
  hours: 1,
  per: 'woche',
  ...(wage === undefined ? {} : { flat: 'leistungslohn' }),
});
const paidInTheJob = (c: Case): Case => ({
  ...c,
  oneOffs: c.oneOffs.map((one) => ({ ...one, month: Number(c.start.slice(5, 7)) })),
});
const requestThere = (c: Case): Case => ({ ...c, exemptionPaper: c.start });
const requestGone = (c: Case): Case => without(c, 'exemptionPaper');
const ageSettled = (c: Case): Case => ({
  ...c,
  ...(c.ragAnswer === undefined ? {} : { ragAnswer: ragDay(c.born) <= c.start ? 'ja' : 'nein' }),
});
const openEnded = (c: Case): Case => without(c, 'end');
const shareStated = (c: Case): Case => ({
  ...c,
  contracts: c.contracts.map((contract) => ({ ...contract, subsidy: contract.subsidy ?? 0 })),
});
const oneLimit = (c: Case): Case => ({ ...c, oneCap: true });

interface Message {
  causes: Cause[];
  /** The case with what the message speaks of settled. */
  settled: (c: Case) => Case;
  /** Counts only where the reason of the proposal names the other key as well: the check sheet prints no hints. */
  inReason?: true;
}
/**
 * The check hints that may stand for a „prüfen“, each for its causes only. Where the case still has the other
 * key once all of its messages are settled, something else decides and has to be named too.
 */
const HINTS: Record<string, Message> = {
  arbeitstageNichtBekannt: { causes: ['shortTerm'], settled: openEnded },
  weitereBezuegeImMinijob: { causes: ['minijob'], settled: noExtras },
  weitereBezuegeImUebergangsbereich: { causes: ['midi'], settled: noExtras },
  weitereBezuegeAnJaeg: { causes: ['jaeg'], settled: noExtras },
  minijobAnspruchUeberGrenze: { causes: ['minijob'], settled: noClaim },
  minijobAbruf: { causes: ['minijob'], settled: noClaim },
  entgeltAnspruchUeberUebergangsbereich: { causes: ['midi'], settled: noClaim },
  einmalzahlungAusserhalb: { causes: ['minijob', 'jaeg', 'midi'], settled: paidInTheJob },
  befreiungsantragFehlt: { causes: ['exemption'], settled: requestThere, inReason: true },
  // The same missing request where the Minijob only changes: an earlier exemption goes on (1.5.0).
  befreiungGiltWeiter: { causes: ['exemption'], settled: requestThere, inReason: true },
  befreiungsantragOhneWunsch: { causes: ['exemption'], settled: requestGone },
  befreiungsantragNichtGefragt: { causes: ['exemption'], settled: requestGone },
};
const stockKnown = (c: Case): Case => (c.stock === 'unbekannt' ? { ...c, stock: 'ja' } : c);
const PAY: Cause[] = ['minijob', 'jaeg', 'midi'];
/** What a „prüfen“ at one of the keys may say without naming the other value: the circumstance that decides. */
const REASONS: (Message & { text: string })[] = [
  { text: 'ohne Angabe zum Zuschuss des Arbeitgebers', causes: PAY, settled: shareStated },
  { text: 'gerechnet ist mit einer gemeinsamen Grenze', causes: PAY, settled: oneLimit },
  { text: '§ 6 Abs. 8 SGB V): Traf das zu', causes: ['jaeg'], settled: stockKnown },
  { text: 'laut Geburtsdatum', causes: ['age', 'exemption', 'minijob'], settled: ageSettled },
];

type Kind =
  | 'wrong without a message'
  | 'open without a message'
  | 'needless „prüfen“'
  | 'rare without the mark'
  | 'common with the mark'
  | 'false hint'
  | 'excluded';
/** Required answers of such cases that decide nothing here. */
const REST_PERSON = { versorgungswerkName: 'Muster-Versorgungswerk' };
const REST_EMPLOYER = {
  agAenderungWas: 'mehr Stunden',
  agVwlInstitut: 'Musterbank',
  agVwlVertrag: '4711',
  agVwlSeit: '2026-01',
  agVwlIban: 'DE89370400440532013000',
};

const SPLIT = mitZiffern(form.definition);
const textOf = ({ reason, detail }: DerivationResult) => [reason, ...detail].join(' ');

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
  const verdict = judge(c);
  const excluded = activeExclusions(q, form.definition);
  if (excluded.length > 0) {
    // Nothing drawn here is a special case the form leaves to people.
    return [{ kind: 'excluded', text: excluded.map(({ id }) => id).join(', ') }];
  }
  const results = derive(q, SPLIT);
  const marked = isRareCase(q, form.definition, results);
  // The mark is the message of a rare case (owner, 2026-12-25), of no other one.
  const rare = marked && verdict.common === false;
  const hints = checkHints(q, form.definition);
  const findings: Finding[] = [];
  if (verdict.common === false && !marked) {
    findings.push({ kind: 'rare without the mark', text: verdict.why.join(', ') });
  }
  if (verdict.common === true && marked) {
    findings.push({ kind: 'common with the mark', text: '' });
  }
  for (const { id, message } of hints) {
    if (!rare && verdict.falseHints.includes(id)) {
      findings.push({ kind: 'false hint', text: `${id}: ${message.slice(0, 120)}` });
    }
  }
  for (const said of verdict.toldAs) {
    if (!rare && !hints.some((hint) => said.test(hintLine(hint)))) {
      findings.push({ kind: 'open without a message', text: `no hint says ${said.source}` });
    }
  }
  const seen = KEYS.map((id) => results.find((r: DerivationResult) => r.id === id));
  const got = seen.map((r) => (r?.status === 'proposed' ? (r.value ?? '–') : '–'));
  const shown = `${got[0]} ${got.slice(1, 5).join('')} ${got[5]}`;
  // One of the keys that differ says „prüfen“ and names its other value, or the messages name what decides.
  const told = (reading: string) => {
    const other = keysOf(reading);
    const doubts = seen.flatMap((r, i) =>
      other[i] !== got[i] && r?.check === true ? [{ i, text: textOf(r) }] : [],
    );
    if (doubts.some(({ i, text }) => names(i, other[i] ?? '').test(text))) return true;
    const cause = causeBetween(got, other);
    const inReason = seen.some(
      (r, i) => r && other[i] !== got[i] && names(i, other[i] ?? '').test(textOf(r)),
    );
    const messages = [
      ...REASONS.filter((r) =>
        doubts.some(({ text }) => text.toLowerCase().includes(r.text.toLowerCase())),
      ),
      ...hints.flatMap(({ id }) => HINTS[id] ?? []),
    ].filter((m) => m.causes.includes(cause) && (m.inReason !== true || inReason));
    if (messages.length === 0) return false;
    const rest = messages.reduce((one, { settled }) => settled(one), c);
    return !judge(rest).readings.includes(reading);
  };
  const missed = rare ? [] : verdict.readings.filter((r) => r !== shown && !told(r));
  if (missed.length > 0) {
    findings.push({
      kind: verdict.readings.includes(shown) ? 'open without a message' : 'wrong without a message',
      text: `${shown}, by the law ${missed.join(' or ')}`,
    });
  }
  NAMES.forEach((name, i) => {
    const result = seen[i];
    const right = verdict.readings.every((reading) => keysOf(reading)[i] === got[i]);
    if (right && verdict.settled && verdict.common === true && result?.check === true) {
      const text = `${name} ${got[i]}: ${textOf(result).slice(0, 160)}`;
      findings.push({ kind: 'needless „prüfen“', text });
    }
  });
  return findings;
}

const alikeTo = (a: Finding) => (b: Finding) => a.kind === b.kind && a.text === b.text;

/** The smallest case that still shows the finding: every simplification tried once, twice over. */
function shrunk(c: Case, finding: Finding): Case {
  const shows = (next: Case) => {
    if (!isSensible(next)) return false;
    try {
      return findingsOf(next).some(alikeTo(finding));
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
  const rest = [...alike].filter(([, count]) => count > SHRUNK);
  return [
    ...[...causes.values()].map(({ count, line }) => `${count} × ${line}`),
    // Not looked at one by one: another cause may hide among them.
    ...rest.map(([key, count]) => `${count - SHRUNK} more, not shrunk: ${key}`),
  ];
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

  // The cases above are put into the drafts as a whole; this proves on a sample that the app asks for these
  // answers, takes and seals them, and proposes the same from the sealed parts.
  it.each(FAMILIES)('%s, answered question by question and sealed', (family) => {
    const differences = Array.from({ length: SAMPLE }, (_, seed) => {
      const c = drawCase(family, seed);
      const drawn = { person: personOf(c), arbeitgeber: employerOf(c) };
      const second = c.kind === 'minijob' && c.others.some(({ kind }) => kind === 'svpflichtig');
      const filled = fill(
        form,
        COMPLETE.feste(
          { ...REST_PERSON, ...(second ? { dienstverhaeltnis: 'weiteres' } : {}), ...drawn.person },
          { ...REST_EMPLOYER, ...drawn.arbeitgeber },
        ),
      );
      const problems = [...filled.refused, ...notAsked(filled, drawn)];
      const sealed = (['person', 'arbeitgeber'] as const).reduce((q, role) => {
        const outcome = sealPart(q, form, role, {
          nonce: role === 'person' ? NONCE_PERSON : NONCE_EMPLOYER,
          systemNote: note('2028-01-10T12:00:00.000+01:00', '2028-01-10T11:00:00.000Z'),
          acknowledged: activeInfoBlocks(
            form.definition,
            role,
            currentPart(q, role)?.data ?? {},
          ).map(({ id }) => id),
          signature: { method: 'drawn', strokes: STROKES },
        });
        if (!outcome.ok) problems.push(`${role} ${outcome.code}: ${outcome.detail.join(', ')}`);
        return outcome.ok ? outcome.questionnaire : q;
      }, filled.questionnaire);
      const said = (q: Questionnaire) =>
        derive(q, SPLIT)
          .map((r) => `${r.id} ${r.value} ${r.check} ${textOf(r)}`)
          .join('\n');
      if (said(sealed) !== said(questionnaireOf(c))) problems.push('other proposals');
      return problems.length === 0 ? [] : [`seed ${seed}: ${problems.join('; ')} ${shownCase(c)}`];
    }).flat();
    expect(differences).toEqual([]);
  });
});
