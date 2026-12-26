// Runs an example case (caseFormat.ts) through the engine and names every deviation from what the
// case wants. An answer counts only if the form takes it exactly as stored: a misspelt id, option or
// column, an answer to a question that is not asked and a value in another spelling are deviations.
import { derive, isRareCase, type DerivationResult } from '../../src/logic/derivations';
import { contradictions } from '../../src/logic/consistency';
import { mappingFor, type ExportMapping } from '../../src/logic/exportMapping';
import { fieldsById, missingRequired, sealableData, visibility } from '../../src/logic/form';
import { compareVersions, type RegisteredForm } from '../../src/logic/formRegistry';
import { activeExclusions, checkHints, type HintResult } from '../../src/logic/hints';
import { canonicalize } from '../../src/logic/jcs';
import { buildLugImport, NOT_WRITTEN } from '../../src/logic/lugImport';
import type { FieldDefinition, Questionnaire, Seal } from '../../src/logic/model';
import {
  adoptFromOtherRoles,
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { transitionMessage } from '../../src/logic/session';
import {
  NO_VALUE,
  OPEN,
  type Fall,
  type VersionRange,
  type Wanted,
  type WantedHandOver,
  type Words,
} from './caseFormat';
import { note, ok, QUESTIONNAIRE_ID } from './sample';

/** Today for every case that names no day: bounds such as „not after today“ must not move. */
export const CASE_DAY = '2026-12-25';

export const versionsIn = (versions: readonly RegisteredForm[], range: VersionRange) =>
  versions.filter(
    ({ definition: { version } }) =>
      compareVersions(version, range.ab) >= 0 &&
      (range.bis === undefined || compareVersions(version, range.bis) <= 0),
  );

/** What only other versions of the case's range know: such an answer is left out, not misspelt. */
interface Known {
  /** Questions and table columns. */
  fields: ReadonlySet<string>;
  hints: ReadonlySet<string>;
  exclusions: ReadonlySet<string>;
}
export function knownIn(versions: readonly RegisteredForm[]): Known {
  const of = <T extends { id: string }>(items: (form: RegisteredForm) => readonly T[]) =>
    new Set(versions.flatMap(items).map(({ id }) => id));
  return {
    fields: of(({ definition }) =>
      definition.sections.flatMap((s) => s.fields.flatMap((f) => [f, ...(f.columns ?? [])])),
    ),
    hints: of(({ definition }) => definition.checkHints ?? []),
    exclusions: of(({ definition }) => definition.exclusions ?? []),
  };
}

/** A value without its empty cells and without columns this version does not have. */
function filledCells(value: unknown, field: FieldDefinition, known?: Known): unknown {
  if (!Array.isArray(value) || field.columns === undefined) return value;
  const columns = new Set(field.columns.map((column) => column.id));
  return value.map((row: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(row).filter(
        ([id, cell]) =>
          cell !== null && (known === undefined || columns.has(id) || !known.fields.has(id)),
      ),
    ),
  );
}

/** For comparing: the order of a multiple choice says nothing. */
const comparable = (value: unknown): string =>
  canonicalize(
    JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
      Array.isArray(item) && item.every((entry) => typeof entry === 'string')
        ? [...item].sort()
        : item,
    ),
  );

/** The part as the next role sees it once this one is completed; the seal is a stand-in. */
function completed(q: Questionnaire, form: RegisteredForm, role: string, minute: number) {
  const part = currentPart(q, role);
  if (!part) throw new Error(role);
  const time = `2026-01-02T10:${String(minute).padStart(2, '0')}:00`;
  const seal = {
    contentHash: String(minute).padStart(64, '0'),
    payload: {
      systemNote: note(`${time}+01:00`, `${time.replace('T10', 'T09')}Z`),
      receivedParts: Object.entries(q.parts).flatMap(([other, versions]) => {
        const received = versions.at(-1)?.seal;
        return received ? [{ role: other, contentHash: received.contentHash }] : [];
      }),
      acknowledgements: [],
    },
  } as unknown as Seal;
  const data = sealableData(form.definition, role, part.data);
  return { ...q, parts: { ...q.parts, [role]: [{ role, status: 'sealed' as const, data, seal }] } };
}

interface Filled {
  questionnaire: Questionnaire;
  /** Answers the form refused, with its message. */
  refused: Map<string, string>;
  /** Answers to questions that are not asked. */
  notAsked: Set<string>;
  problems: string[];
}

/** Puts the answers in as the app would; a follow-up may stand before the answer that opens it. */
export function fillIn(fall: Fall, form: RegisteredForm, known: Known): Filled {
  const fields = fieldsById(form.definition);
  const refused = new Map<string, string>();
  const notAsked = new Set<string>();
  const problems: string[] = [];
  let q = createQuestionnaire(QUESTIONNAIRE_ID, form);
  const roles = fall.reihenfolge ?? Object.keys(fall.antworten);
  roles.forEach((role, index) => {
    q = ok(startPart(q, form, role));
    if (fall.reihenfolge) q = adoptFromOtherRoles(q, form, role).questionnaire;
    let pending = Object.entries(fall.antworten[role] ?? {}).filter(([id, value]) => {
      const field = fields.get(id);
      if (!field) {
        if (!known.fields.has(id)) problems.push(`${role}.${id}: unknown question`);
        return false;
      }
      if (value === null && field.initial === undefined) {
        problems.push(`${role}.${id}: null only empties a preselected question; leave it out`);
        return false;
      }
      return true;
    });
    for (let before = -1; pending.length !== before;) {
      before = pending.length;
      pending = pending.filter(([id, value]) => {
        const field = fields.get(id);
        const raw = field ? filledCells(value, field, known) : value;
        const result = setValue(q, form, role, id, raw);
        if (result.ok) q = result.questionnaire;
        else if (result.code === 'fieldNotAvailable') return true;
        else refused.set(id, transitionMessage(form, result).message);
        return false;
      });
    }
    for (const [id] of pending) notAsked.add(id);
    const data = currentPart(q, role)?.data ?? {};
    const visible = visibility(form.definition, role, data);
    for (const [id, value] of Object.entries(fall.antworten[role] ?? {})) {
      const field = fields.get(id);
      if (!field || value === null || refused.has(id)) continue;
      if (field.role === role && visible.get(id) !== true) {
        notAsked.add(id);
        continue;
      }
      const given = comparable(filledCells(value, field, known));
      const stored = comparable(filledCells(data[id] ?? null, field));
      if (given !== stored) problems.push(`${role}.${id}: ${given} is stored as ${stored}`);
    }
    if (fall.reihenfolge) q = completed(q, form, role, index);
  });
  return { questionnaire: q, refused, notAsked, problems };
}

const textOf = ({ reason, detail }: DerivationResult) => [reason, ...detail].join(' ');

function wordProblems(what: string, text: string, { nennt = [], nenntNicht = [] }: Words) {
  return [
    ...nennt.filter((w) => !text.includes(w)).map((w) => `${what} does not name „${w}“`),
    ...nenntNicht.filter((w) => text.includes(w)).map((w) => `${what} names „${w}“`),
  ].map((problem) => `${problem} in: ${text}`);
}

/** Hints or exclusions that must appear, each with its words. */
function named(what: string, found: readonly HintResult[], wanted: Record<string, Words | true>) {
  return Object.entries(wanted).flatMap(([id, words]) => {
    const hint = found.find((h) => h.id === id);
    if (!hint) return [`${what} "${id}" is missing`];
    const text = [hint.message, ...hint.detail].join(' ');
    return words === true ? [] : wordProblems(`${what} "${id}"`, text, words);
  });
}

const fits = (value: string, pattern: string) =>
  value.length === pattern.length &&
  [...pattern].every((digit, i) => digit === '?' || digit === value[i]);

function handOverProblems(
  wanted: WantedHandOver,
  q: Questionnaire,
  form: RegisteredForm,
  mappings: readonly ExportMapping[],
): string[] {
  const mapping = mappings.find((m) => mappingFor(m, form.definition));
  if (!mapping) return ['no mapping of the payroll hand-over for this version'];
  const { sheet, problems, notes, checks, stays, confirm } = buildLugImport(
    q,
    form.definition,
    mapping,
    wanted.angaben,
  );
  // What the sheet shows as left out stands in no file, wanted or not (audit 2026-12-26).
  const written = sheet.filter((row) => row.note?.endsWith(NOT_WRITTEN) !== true);
  const rows = (wanted.schreibt ?? []).filter(
    ({ wert, maske, feld }) =>
      !written.some(
        (row) =>
          row.value === wert &&
          (maske === undefined || row.mask === maske) &&
          (feld === undefined || row.field === feld),
      ),
  );
  const unwanted = (wanted.schreibtNicht ?? []).filter((wert) =>
    written.some((row) => row.value === wert),
  );
  const remarks = [
    ...problems,
    ...notes,
    ...checks,
    ...stays,
    confirm,
    ...sheet.flatMap((row) => [row.problem, row.note]),
  ];
  return [
    ...rows.map(({ wert, maske, feld }) =>
      ['the hand-over does not write', maske, feld, `„${wert}“`].filter(Boolean).join(' '),
    ),
    ...unwanted.map((wert) => `the hand-over writes „${wert}“`),
    ...wordProblems('the hand-over', remarks.filter(Boolean).join(' '), wanted),
  ];
}

/** Every deviation of one form version from what is wanted; [] = the case holds. */
export function deviations(
  fall: Fall,
  wanted: Wanted,
  form: RegisteredForm,
  known: Known,
  mappings?: readonly ExportMapping[],
): string[] {
  const { definition } = form;
  const { questionnaire, refused, notAsked, problems } = fillIn(fall, form, known);
  const found = [...problems];
  const expectRefusal = wanted.abgelehnt ?? {};
  for (const [id, message] of refused) {
    const expected = expectRefusal[id];
    if (expected === undefined) found.push(`the form refuses "${id}": ${message}`);
    else if (!message.includes(expected)) found.push(`"${id}" is refused with: ${message}`);
  }
  for (const id of Object.keys(expectRefusal)) {
    if (!refused.has(id)) found.push(`the form does not refuse "${id}"`);
  }

  const states = new Map<string, { asked: boolean; missing: boolean }>();
  const about = [wanted.gefragt, wanted.nichtGefragt, wanted.fehlend, wanted.nichtFehlend];
  for (const role of about.some(Boolean) ? Object.keys(questionnaire.parts) : []) {
    const data = currentPart(questionnaire, role)?.data ?? {};
    const missing = new Set(missingRequired(definition, role, data));
    for (const [id, asked] of visibility(definition, role, data)) {
      states.set(id, { asked, missing: missing.has(id) });
    }
  }
  const questions = (
    ids: readonly string[] | undefined,
    is: 'asked' | 'missing',
    want: boolean,
  ) => {
    for (const id of ids ?? []) {
      const state = states.get(id);
      if (!state && !known.fields.has(id)) found.push(`unknown question "${id}"`);
      if ((state?.[is] ?? false) !== want) found.push(`"${id}" is ${want ? 'not ' : ''}${is}`);
    }
  };
  questions(wanted.gefragt, 'asked', true);
  questions(wanted.nichtGefragt, 'asked', false);
  questions(wanted.fehlend, 'missing', true);
  questions(wanted.nichtFehlend, 'missing', false);
  for (const id of notAsked) {
    if (!wanted.nichtGefragt?.includes(id)) found.push(`the form does not ask "${id}"`);
  }

  if (wanted.vorschlaege || wanted.begruendung || wanted.selten !== undefined) {
    const proposals = derive(questionnaire, definition);
    for (const [id, want] of Object.entries(wanted.vorschlaege ?? {})) {
      const proposal = proposals.find((p) => p.id === id);
      if (!proposal) {
        found.push(`no proposal "${id}" in this form`);
        continue;
      }
      const { status, value = '–', check } = proposal;
      if (want.wert !== undefined && !fits(value, want.wert)) {
        found.push(`${id} is ${value}, wanted ${want.wert} (${textOf(proposal)})`);
      }
      const stands =
        want.stand === OPEN
          ? status === 'proposed' && /^\?+$/.test(value)
          : want.stand === undefined || status === NO_VALUE[want.stand];
      if (!stands) {
        found.push(`${id} is ${status} ${value}, wanted ${want.stand ?? ''}`);
      }
      if (want.pruefen !== undefined && (status !== 'proposed' || check !== want.pruefen)) {
        const mark = check ? 'asks for a check' : 'asks for no check';
        found.push(`${id} ${value} ${mark} (${textOf(proposal)})`);
      }
      found.push(...wordProblems(id, textOf(proposal), want));
    }
    if (wanted.begruendung) {
      found.push(
        ...wordProblems('the reasons', proposals.map(textOf).join(' '), wanted.begruendung),
      );
    }
    if (
      wanted.selten !== undefined &&
      isRareCase(questionnaire, definition, proposals) !== wanted.selten
    ) {
      found.push(`the case is ${wanted.selten ? 'not ' : ''}marked as rare`);
    }
  }

  if (wanted.hinweise || wanted.keineHinweise) {
    const hints = checkHints(questionnaire, definition);
    const must = wanted.hinweise ?? {};
    found.push(...named('hint', hints, must));
    for (const id of wanted.keineHinweise ?? []) {
      const generated = id.includes(':') && known.fields.has(id.slice(id.indexOf(':') + 1));
      if (id !== '*' && !generated && !known.hints.has(id)) found.push(`unknown hint "${id}"`);
      const wrong = hints.filter((h) => (id === '*' ? !Object.hasOwn(must, h.id) : h.id === id));
      found.push(...wrong.map((h) => `hint "${h.id}" appears: ${h.message}`));
    }
  }
  if (wanted.ausschluesse) {
    const exclusions = activeExclusions(questionnaire, definition);
    const must = wanted.ausschluesse;
    const more = exclusions.filter((e) => !Object.hasOwn(must, e.id));
    found.push(
      ...named('exclusion', exclusions, must),
      ...more.map((e) => `exclusion "${e.id}" holds: ${e.message}`),
    );
  }
  if (wanted.widersprueche) {
    // Compared are completed parts; an open one is taken as it would be completed.
    const sealed = Object.keys(questionnaire.parts).reduce(
      (q, role, i) => (currentPart(q, role)?.seal ? q : completed(q, form, role, i)),
      questionnaire,
    );
    const messages = contradictions(sealed, definition).map((c) => c.message);
    const open = [...messages];
    for (const text of wanted.widersprueche) {
      const at = open.findIndex((message) => message.includes(text));
      if (at < 0) found.push(`no contradiction names „${text}“`);
      else open.splice(at, 1);
    }
    found.push(...open.map((message) => `contradiction: ${message}`));
  }
  if (wanted.lohnuebergabe && mappings) {
    found.push(...handOverProblems(wanted.lohnuebergabe, questionnaire, form, mappings));
  }
  return found;
}

/** Every deviation of a case in all versions it holds for, each with its version. */
export function runCase(
  fall: Fall,
  versions: readonly RegisteredForm[],
  mappings?: readonly ExportMapping[],
): string[] {
  const spans = [fall, ...fall.frueher].map(({ fassungen, erwartet }) => ({
    fassungen,
    erwartet,
    forms: versionsIn(versions, fassungen),
  }));
  const covered = spans.flatMap(({ forms }) => forms);
  const known = knownIn(covered);
  const twice = covered.filter((form, i) => covered.indexOf(form) !== i);
  return [
    ...twice.map(({ definition }) => `${definition.version} is named twice`),
    ...spans.flatMap(({ fassungen, erwartet, forms }) =>
      forms.length === 0
        ? [`no version from ${fassungen.ab} to ${fassungen.bis ?? 'the newest'}`]
        : forms.flatMap((form) =>
            deviations(fall, erwartet, form, known, mappings).map(
              (problem) => `${form.definition.version}: ${problem}`,
            ),
          ),
    ),
  ];
}

/** Whether the case also asks for the payroll hand-over, which needs the local mapping. */
export const asksHandOver = (fall: Fall) =>
  [fall, ...fall.frueher].some(({ erwartet }) => erwartet.lohnuebergabe !== undefined);
