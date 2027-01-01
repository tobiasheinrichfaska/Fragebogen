// One random walk through a questionnaire on a device, step by step as the screens drive the session
// (InterviewScreen, TableStep, RolesScreen, App `continueRole`/`withLink`). Beside the session the
// walk keeps its own book: what the person answered, which notices were confirmed, what was shown
// and what was saved. After every step the two must agree; a difference ends the walk as a `Breach`.
// What must hold comes from CLAUDE.md (Data Model, Known Limitations) and from what a person may
// expect, not from what the functions return.
import { activeExclusions, hintFields } from '../../src/logic/hints';
import { displayValue } from '../../src/logic/display';
import { compareVersions, registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { sha256Hex } from '../../src/logic/hash';
import { canonicalize } from '../../src/logic/jcs';
import {
  addToInbox,
  decide,
  EMPTY_INBOX,
  mergeInbox,
  withKanzleiReceipts,
  type Inbox,
} from '../../src/logic/kanzlei';
import type { MergeGroup } from '../../src/logic/merge';
import { joinedMasterData, linkValue, type MasterData } from '../../src/logic/masterData';
import { masterDataFragment, parseMasterDataFragment } from '../../src/logic/masterDataLink';
import type { InterviewStep } from '../../src/logic/interview';
import type {
  FieldDefinition,
  FormDefinition,
  Questionnaire,
  RoleDefinition,
} from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { availableOptions } from '../../src/logic/optionConditions';
import { TRANSITION_MESSAGES } from '../../src/logic/questionnaire';
import { decodeQuestionnaire } from '../../src/logic/questionnaireFile';
import { blockerLine, completenessGaps, transmissionBlockers } from '../../src/logic/requirements';
import {
  readResume,
  resumeArrivals,
  resumeMasterData,
  resumePackageText,
  resumeRecord,
} from '../../src/logic/resume';
import * as device from '../../src/logic/session';
import type { Session, SessionResult } from '../../src/logic/session';
import {
  compactText,
  expandText,
  parseTransferFragment,
  transferFragment,
} from '../../src/logic/transferLink';
import { findingLines, verifyQuestionnaire } from '../../src/logic/verify';
import { fromPackageText, fromResumeText } from '../../src/ui/pdfActions';
import { note, STROKES } from '../support/sample';
import * as book from './orakel';
import type { Data } from './orakel';
import { goodEntries, oddEntries, table, untouched, type Asked, type Entry } from './werte';
import { dice, type Dice } from './zufall';

/** A promise the app broke. `rule` names it, `about` what it concerns (to group equal ones). */
export class Breach extends Error {
  constructor(
    readonly rule: string,
    readonly about: string,
    text: string,
  ) {
    super(text);
  }
}

export const ACTIONS = {
  enter: 10,
  walk: 26,
  odd: 3,
  back: 5,
  skip: 5,
  clear: 5,
  missing: 3,
  catchUp: 3,
  summary: 5,
  edit: 9,
  settle: 4,
  unknown: 2,
  month: 2,
  notice: 3,
  leave: 3,
  complete: 9,
  sign: 4,
  reopen: 5,
  version: 6,
  drop: 3,
  save: 4,
  load: 2,
  link: 3,
  resume: 4,
  takeOver: 4,
  firm: 4,
  kanzlei: 3,
  fork: 2,
  finish: 2,
  tomorrow: 1,
} as const;
export type Kind = keyof typeof ACTIONS;
/** What happens next and the seed of every choice within it. */
export interface Action {
  kind: Kind;
  r: number;
}

export interface World {
  form: RegisteredForm;
  published: readonly RegisteredForm[];
  /** Other questionnaires answers can be taken over from. */
  donors: readonly { questionnaire: Questionnaire; form: RegisteredForm; name: string }[];
  /** Sets the device clock (ms). */
  setClock: (ms: number) => void;
  /** How often each thing really happened, so a run that does nothing does not pass. */
  counts?: Map<Event, number>;
  /** Another questionnaire of the same form: its id, and answers its people give there too. */
  other?: { id: string; answers: Data };
}

/** What a run has to have done; see the floors in zufallslaeufe.ts. */
export type Event =
  | 'finished'
  | 'special case'
  | 'sealed'
  | 'merged'
  | 'version chosen'
  | 'choice still holds'
  | 'choices contradict'
  | 'taken over'
  | 'resumed'
  | 'hint while filling'
  | 'filled by the link'
  | 'preselection stopped at'
  | 'joined';

const START = Date.parse('2026-11-13T10:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const FIRST_ID = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
/** A date proposed as today, like the day of signing: asked anew every time (model.ts). */
const isToday = (field: FieldDefinition) =>
  field.type === 'date' && [field.suggestedText].flat().includes('today');
export const canon = (value: unknown) => canonicalize(value ?? null);
const CODE_OF = new Map(Object.entries(TRANSITION_MESSAGES).map(([code, text]) => [text, code]));

export interface File {
  questionnaire: Questionnaire;
  text: string;
  at: number;
  /** The confirmed notices of the open drafts when it was saved. */
  confirmed: ReadonlyMap<string, ReadonlySet<string>>;
  answers: ReadonlyMap<string, ReadonlySet<string>>;
  /** The steps that had been on the screen, and the roles whose person went past some on purpose. */
  seen?: ReadonlyMap<string, ReadonlySet<string>>;
  jumped?: ReadonlySet<string>;
  carries?: Carried | undefined;
  /** Saved by the Kanzlei from the files of `carries`, so it holds nothing they did not have. */
  result?: boolean;
}
/** What a merge at the Kanzlei left in a file: its choices and the files it was made from. */
interface Carried {
  choices: readonly { role: string; contentHash: string }[];
  sources: ReadonlySet<string>;
}
const shaOf = (file: File) => sha256Hex(file.text);

/** One version of a role among the files the Kanzlei reads. */
interface Version {
  hash: string;
  number: number;
  supersedes: string | undefined;
  signed: string;
  data: Data;
  files: Set<string>;
}

export class Walk {
  readonly log: string[] = [];
  session: Session;
  private now = START;
  /** The part is being completed now. */
  private whole = false;
  private nonces = 0;
  private readonly def: FormDefinition;
  private readonly fields: ReadonlyMap<string, FieldDefinition>;
  /** Per role the fields of the open draft that hold an answer the person gave. */
  private answers = new Map<string, Set<string>>();
  /** Per role the fields the person emptied or left empty in this visit. */
  private emptied = new Map<string, Set<string>>();
  /** The same as it stood before the open draft was begun: dropping it goes back there. */
  private readonly emptiedBefore = new Map<string, Set<string>>();
  /** Per role the notices the person confirmed. */
  private confirmed = new Map<string, Set<string>>();
  private readonly files: File[] = [];
  /** What the questionnaire at the device brought from a merge. */
  private carries: Carried | undefined;
  /** How many files lie on the device that made the link, not on this one. */
  private savedSince = 0;
  /** Every state a file holds, and the empty questionnaire: going back to one loses nothing. */
  private readonly saved = new Set<string>();
  /** The state a link in the address bar holds, until something is done with it. */
  private inLink: string | undefined;
  /** What a link brought: dropping a draft may lead back to it once a file holds its parts. */
  private brought: string | undefined;
  /** The master-data link of the visit (App `remembered`). */
  private firm: MasterData | undefined;
  /** The master data that fill this questionnaire: the first link to do so, or the one continued. */
  private filling: MasterData | undefined;
  /** Master data the app said it could not take, by field label. */
  private refusedFirm = new Set<string>();
  /** The link says nothing to a questionnaire of another firm (App `foreign`). */
  private broughtIn = false;
  /** Steps shown since the role was entered fresh, while only „Weiter“ and „Zurück“ were used. */
  private shown: Set<string> | undefined;
  /** Per role the steps of the open draft that stood on the screen. */
  private readonly seen = new Map<string, Set<string>>();
  /** Per role those of them the person went on from, so a button may pass over them. */
  private readonly left = new Map<string, Set<string>>();
  /**
   * Roles whose person went past questions on purpose, to the summary or the next missing one: a file
   * of the draft does not say so.
   */
  private readonly jumped = new Set<string>();
  /** Roles whose draft came with a file and was not opened yet: the app has to guess what was seen. */
  private readonly fromElsewhere = new Set<string>();
  /** Roles whose draft took answers over; a file of it does not say which questions nobody has seen. */
  private readonly takenInto = new Set<string>();
  /** While changing an answer from the summary: the steps there were before, and those shown since. */
  private change:
    { field: string; value: string; before: Set<string>; shown: Set<string> } | undefined;

  /** The steps last compared, so that moving between them costs nothing. */
  private checked:
    { questionnaire: Questionnaire; role: string; steps: InterviewStep[] } | undefined;

  constructor(private readonly world: World) {
    this.def = world.form.definition;
    this.fields = new Map(this.def.sections.flatMap((s) => s.fields.map((f) => [f.id, f])));
    world.setClock(this.now);
    this.session = device.startSession(world.form, world.other?.id ?? FIRST_ID);
    this.saved.add(canon(this.session.questionnaire));
  }

  /** Whether the walk stands still because the form is not made for the case (a stated reason). */
  excluded = false;

  // --- the book --------------------------------------------------------------------------------

  private get q(): Questionnaire {
    return this.session.questionnaire;
  }
  private get role(): string {
    if (this.session.role === undefined) throw new Error('no role at the device');
    return this.session.role;
  }
  private data(role = this.role): Data {
    return book.draftOf(this.q, role)?.data ?? {};
  }
  private field(id: string): FieldDefinition {
    const field = this.fields.get(id);
    if (!field) throw new Error(`unknown field ${id}`);
    return field;
  }
  private label = (id: string) => this.fields.get(id)?.label ?? id;
  private today(): string {
    return new Date(this.now).toISOString().slice(0, 10);
  }
  private static of<T>(map: Map<string, Set<T>>, role: string): Set<T> {
    const known = map.get(role) ?? new Set<T>();
    map.set(role, known);
    return known;
  }
  private time() {
    const local = new Date(this.now + 60 * MINUTE).toISOString().replace('Z', '+01:00');
    return { local, utc: new Date(this.now).toISOString() };
  }
  say(text: string) {
    this.log.push(text);
  }
  fail(rule: string, about: string, text: string): never {
    throw new Breach(rule, about, text);
  }

  count(event: Event) {
    this.world.counts?.set(event, (this.world.counts.get(event) ?? 0) + 1);
  }

  /** Texts people read: German, complete and without the form's internal ids. */
  private read(lines: readonly string[], where: string) {
    for (const line of lines) {
      const [id] = book.idsIn(this.def, line);
      if (id !== undefined)
        this.fail('interne Kennung im Text', where, `${where}: „${line}“ nennt „${id}“`);
      if (/undefined|\[object|NaN|\{\w+\}/.test(line))
        this.fail('unfertiger Text', where, `${where}: „${line}“`);
    }
  }

  private readonly names = (lines: readonly string[], id: string) =>
    lines.some((line) => book.mentions(line, this.label(id)));

  /**
   * Takes the session a step led to and compares it with the one before: every change must be the
   * person's own (`targets`), concern a preselection, or be named in what the app `said`.
   */
  private take(
    next: Session,
    what: string,
    change: {
      targets?: readonly string[];
      said?: readonly string[];
      /** The role whose versions this step begins, seals, takes back or drops. */
      versionsOf?: string;
      /** Answers from another file: they count as given here. */
      takenOver?: boolean;
      /** The link still fills this part before anything is shown. */
      linkFollows?: boolean;
    } = {},
  ) {
    const before = this.q;
    const after = next.questionnaire;
    const said = change.said ?? [];
    this.read(said, what);
    for (const role of this.def.roles.map((r) => r.id)) {
      const old = book.versions(before, role);
      const now = book.versions(after, role);
      if (old === now) continue;
      const mine = change.versionsOf === role;
      if (!mine && old.length !== now.length && change.takenOver !== true) {
        this.fail('Teil einer anderen Rolle geändert', role, `${what}: Fassungen von ${role}`);
      }
      old.forEach((part, i) => {
        const later = now[i];
        if (part.seal === undefined || part === later || (mine && i === old.length - 1)) return;
        if (later === undefined || canon(later) !== canon(part)) {
          this.fail('abgeschlossene Fassung geändert', role, `${what}: ${role} Fassung ${i + 1}`);
        }
      });
      const draft = book.draftOf(before, role);
      const draftNow = book.draftOf(after, role);
      if (!draft || !draftNow || draft === draftNow || old.length !== now.length) continue;
      const answers = Walk.of(this.answers, role);
      for (const id of new Set([...Object.keys(draft.data), ...Object.keys(draftNow.data)])) {
        if (change.targets?.includes(id) === true && role === next.role) continue;
        const [was, is] = [canon(draft.data[id]), canon(draftNow.data[id])];
        const mark = draftNow.preset?.[id];
        // The other file's answer, also one that only makes a preselection an answer.
        const taken = change.takenOver === true && is !== 'null' && mark === undefined;
        // Another preselection than the one that stood on the screen.
        if (was !== is)
          for (const steps of [this.seen, this.left]) Walk.of(steps, role).delete(`question:${id}`);
        if (was === is) {
          if (taken) answers.add(id);
          if (answers.has(id) && mark !== undefined)
            this.fail(
              'Angabe gilt als Vorbelegung',
              id,
              `${what}: „${this.label(id)}“ = ${is} ist als Vorbelegung (${mark}) markiert`,
            );
          continue;
        }
        // The wage types of a link join the table; the people in it stay as they were.
        if (
          this.field(id).type === 'payrollTable' &&
          book.sameButColumns(draftNow.data[id] ?? null, draft.data[id] ?? null)
        )
          continue;
        if (answers.has(id)) {
          const changeable = this.field(id).fromRole?.changeable === true;
          // That an answer was kept says nothing about one that changed.
          const lost = said.filter((line) => !line.includes('vorhandene behalten'));
          if (changeable || !this.names(lost, id))
            this.fail(
              'Angabe geht unbemerkt verloren',
              id,
              `${what}: „${this.label(id)}“ war ${was}, ist ${is}; gesagt wurde: ${said.join(' | ') || 'nichts'}`,
            );
          answers.delete(id);
        } else if (is !== 'null' && mark === undefined && change.takenOver !== true) {
          this.fail(
            'Wert ohne Herkunft',
            id,
            `${what}: „${this.label(id)}“ = ${is} gilt als Angabe, aber niemand hat sie gemacht`,
          );
        }
        if (taken) answers.add(id);
      }
    }
    this.session = next;
    this.consistent(what, change.linkFollows);
  }

  /** What holds after every step. */
  private consistent(what: string, linkFollows = false) {
    const s = this.session;
    // A link's state stays in the address bar until the first change, and is held nowhere after it.
    const inLink = s.onlyInLink === true ? this.inLink : undefined;
    if (s.dirty) this.inLink = undefined;
    if (!s.dirty && canon(this.q) !== inLink && !this.isSaved()) {
      this.fail(
        'Änderung gilt als gespeichert',
        'dirty',
        `${what}: ungespeichert, aber ohne Rückfrage`,
      );
    }
    for (const role of this.def.roles) {
      const draft = book.draftOf(this.q, role.id);
      const stale = draft?.deferred?.find((id) => (draft.data[id] ?? null) !== null);
      if (stale !== undefined)
        this.fail('beantwortet, aber „übersprungen“', stale, `${what}: „${this.label(stale)}“`);
    }
    this.specialCases(what);
    if (s.role === undefined) return;
    const data = this.data();
    // A voluntary question near the end of a long form is seldom reached by its own step.
    const visible = book.visibleIds(this.def, s.role, data);
    for (const field of book.fieldsOf(this.def, s.role))
      if (visible.has(field.id) && field.options?.some((o) => o.showIf)) this.offered(field, data);
    const seen = this.checked;
    const same = seen?.questionnaire === s.questionnaire && seen.role === s.role;
    const steps = same ? seen.steps : device.stepsFor(s);
    if (!steps.some((step) => step.key === s.stepKey)) {
      this.fail('Schritt verschwunden', 'step', `${what}: steht auf ${s.stepKey ?? '–'}`);
    }
    if (!same) {
      this.checked = { questionnaire: s.questionnaire, role: s.role, steps };
      this.stepsAreRight(what, steps, data);
    }
    const confirmed = [...Walk.of(this.confirmed, s.role)].sort();
    if (canon([...(s.acknowledged[s.role] ?? [])].sort()) !== canon(confirmed))
      this.fail(
        'Bestätigung verändert',
        s.role,
        `${what}: bestätigt ${confirmed}, gilt ${s.acknowledged[s.role] ?? []}`,
      );
    if (linkFollows) {
      this.checked = undefined;
      return;
    }
    if (!same) this.firmData(what);
    for (const key of this.onScreen(s.stepKey)) {
      Walk.of(this.seen, s.role).add(key);
      this.shown?.add(key);
      this.change?.shown.add(key);
    }
  }

  private judged: { questionnaire: Questionnaire; there: boolean } | undefined;
  /** Whether the form is not made for this case; the app must see each one the answers alone decide. */
  private specialCases(what: string): boolean {
    const { q } = this;
    if (this.judged?.questionnaire === q) return this.judged.there;
    const { certain, possible } = book.specialCases(q, this.def);
    const told = activeExclusions(q, this.def).map((x) => x.id);
    const wrong =
      certain.find((id) => !told.includes(id)) ??
      told.find((id) => !certain.includes(id) && !possible.includes(id));
    if (wrong !== undefined)
      this.fail(
        'Sonderfall falsch erkannt',
        wrong,
        `${what}: ${wrong} ${told.includes(wrong) ? 'gemeldet, liegt aber nicht vor' : 'liegt vor, die App meldet ihn nicht'}`,
      );
    this.judged = { questionnaire: q, there: told.length > 0 };
    return told.length > 0;
  }

  /** Whether closing now loses nothing: a file holds this state, or every part a link brought. */
  private isSaved(): boolean {
    const now = canon(this.q);
    if (this.saved.has(now)) return true;
    const parts = Object.values(this.q.parts).flat().map(canon);
    return (
      now === this.brought &&
      this.files.slice(this.savedSince).some(({ questionnaire }) => {
        const held = new Set(Object.values(questionnaire.parts).flat().map(canon));
        return parts.every((part) => held.has(part));
      })
    );
  }

  /** The questions and notices put are those the book expects. */
  private stepsAreRight(what: string, steps: readonly InterviewStep[], data: Data) {
    const { role } = this;
    const asked = steps.flatMap((x) => (x.kind === 'question' && !x.page ? [x.fieldId] : []));
    const visible = book.visibleIds(this.def, role, data);
    const should = book
      .fieldsOf(this.def, role)
      .filter((f) => visible.has(f.id))
      .filter((f) => f.fromRole?.onlyTaken !== true && !this.isFixed(f))
      .map((f) => f.id);
    if (canon(asked) !== canon(should)) {
      const [odd = ''] = [...asked, ...should].filter(
        (id) => !(asked.includes(id) && should.includes(id)),
      );
      this.fail(
        'falsche Fragen',
        odd,
        `${what}: „${this.label(odd)}“ gefragt: ${asked.includes(odd)}`,
      );
    }
    const notices = steps.flatMap((x) => (x.kind === 'notice' ? [x.infoBlockId] : []));
    const due = book.activeNotices(this.def, role, data).map((b) => b.id);
    if (canon([...notices].sort()) !== canon([...due].sort()))
      this.fail('falsche Hinweise', String(due), `${what}: gezeigt ${notices}, nötig ${due}`);
  }

  /** The link's value stands in every open question of its key, unless the person says otherwise. */
  private firmData(what: string) {
    const record = this.filling;
    if (canon(this.session.masterData?.record) !== canon(record))
      this.fail('Stammdaten fehlen', 'record', `${what}: der Stammdaten-Link gilt nicht mehr`);
    if (record === undefined) return;
    const role = this.role;
    const draft = book.draftOf(this.q, role);
    const shown = book.visibleIds(this.def, role, this.data());
    const read = book.reader(this.def, role, this.data());
    for (const field of book.fieldsOf(this.def, role)) {
      if (!shown.has(field.id) || this.isFixed(field)) continue;
      const single = book.singleKey(this.def, field);
      const key = single === undefined ? book.linkKey(field, read) : { key: single };
      if (key === undefined || !Object.hasOwn(record, key.key)) continue;
      const value = this.data()[field.id] ?? null;
      const answered = Walk.of(this.answers, role).has(field.id);
      const left = Walk.of(this.emptied, role).has(field.id);
      if (answered || left) continue;
      const wanted = book.linkAnswer(field, key, record);
      if (wanted === undefined) {
        if (!this.refusedFirm.has(field.label))
          this.fail('Stammdaten verschwiegen', field.id, `${what}: „${field.label}“ passt nicht`);
        // Refused and said so; the value of another case must not stand in its place.
        if (value !== null && draft?.preset?.[field.id] === 'link')
          this.fail('Stammdaten eines anderen Falls', field.id, `${what}: ${canon(value)}`);
        continue;
      }
      // A date on the wrong side of another one is refused, and the app says so.
      const ordered = [...this.fields.values()].some((f) =>
        [f.notBefore, f.notAfter].some((other) => other && [f.id, other].includes(field.id)),
      );
      if (value === null && ordered && this.refusedFirm.has(field.label)) continue;
      if (canon(wanted) !== canon(value) || draft?.preset?.[field.id] !== 'link')
        this.fail(
          'Stammdaten fehlen',
          field.id,
          `${what}: „${field.label}“ ist ${canon(value)}, im Link steht ${canon(record[key.key])}`,
        );
    }
  }

  private isFixed(field: FieldDefinition): boolean {
    return (
      field.fromRole !== undefined &&
      field.fromRole.changeable !== true &&
      book.given(this.q, field) !== null
    );
  }

  /** A result of the session: taken, or its reason checked against the book. */
  private result(
    result: SessionResult,
    what: string,
    change: Parameters<Walk['take']>[2],
    about?: { field: FieldDefinition; entry?: Entry },
  ): boolean {
    if (result.ok) {
      if (about?.entry?.good === 'no')
        this.fail('Falsches angenommen', about.field.id, `${what}: ${canon(about.entry.raw)}`);
      this.take(result.session, what, {
        ...change,
        said: [...(change?.said ?? []), ...result.warnings],
      });
      return true;
    }
    const lines = [result.message, ...result.detail];
    this.read(lines, what);
    if (about) this.trueReason(result.message, about, what);
    this.say(`   abgelehnt: ${lines.join(' · ')}`);
    return false;
  }

  /** A refused answer: the reason given must be the case. */
  private trueReason(
    message: string,
    { field, entry }: { field: FieldDefinition; entry?: Entry },
    what: string,
  ) {
    const wrong = (why: string): never =>
      this.fail('falscher Ablehnungsgrund', field.id, `${what}: „${message}“, aber ${why}`);
    const code = CODE_OF.get(message);
    if (code === 'fieldNotAvailable') {
      if (book.visibleIds(this.def, field.role, this.data(field.role)).has(field.id))
        wrong('die Frage ist gerade gestellt');
      return;
    }
    if (code === 'fixedByOtherRole') {
      if (!this.isFixed(field)) wrong('keine andere Rolle gibt etwas vor');
      return;
    }
    if (entry?.good === 'yes') wrong(`${canon(entry.raw)} ist nach dem Formular in Ordnung`);
    if (entry?.reason && !entry.reason.test(message))
      wrong(`der Grund ist ein anderer (${entry.reason.source})`);
  }

  // --- answering ---------------------------------------------------------------------------------

  /** The answers a choice offers, the same in the app as by the form. */
  private offered(field: FieldDefinition, data: Data) {
    const options = book.offered(this.q, this.def, field, data);
    const sealedData = (role: string) => book.sealedOf(this.q, role)?.data;
    const held = data[field.id] ?? null;
    const shown = availableOptions(this.def, field, data, sealedData, held).map((o) => o.id);
    if (canon(shown) !== canon(options.map((o) => o.id)))
      this.fail(
        'falsche Auswahl',
        field.id,
        `„${field.label}“ bietet ${shown}, gehören dazu: ${options.map((o) => o.id)}`,
      );
    return options;
  }

  private asked(field: FieldDefinition, page?: string, inPeriod = false): Asked {
    const data = this.data();
    const isChoice = field.type === 'choice' || field.type === 'multiChoice';
    const options = isChoice ? this.offered(field, data) : undefined;
    return {
      definition: this.def,
      field,
      whole: this.whole,
      data,
      today: this.today(),
      ...(options ? { options } : {}),
      inPeriod,
      page,
    };
  }

  /** Stores one entry as „Weiter“ or a tap does; the book follows. */
  private enterAnswer(field: FieldDefinition, entry: Entry, what: string): boolean {
    const id = field.id;
    const before = canon(this.data()[id]);
    const mark = book.draftOf(this.q, this.role)?.preset?.[id];
    const result = device.answer(this.session, id, entry.raw);
    if (!result.ok) return this.result(result, what, {}, { field, entry });
    const draft = result.session.questionnaire.parts[this.role]?.at(-1);
    const after = canon(draft?.data[id]);
    const answers = Walk.of(this.answers, this.role);
    if (after === before && draft?.preset?.[id] !== mark)
      this.fail(
        'Vorbelegung verändert',
        id,
        `${what}: ${mark ?? '–'} → ${draft?.preset?.[id] ?? '–'}`,
      );
    if (after !== before) {
      if (after === 'null') {
        // Emptied by the person; the link may not bring it back, another link value may not either.
        answers.delete(id);
        Walk.of(this.emptied, this.role).add(id);
      } else {
        answers.add(id);
        Walk.of(this.emptied, this.role).delete(id);
      }
      if (draft?.preset?.[id] !== undefined)
        this.fail('Angabe gilt als Vorbelegung', id, `${what}: ${after} (${draft.preset[id]})`);
    } else if (after === 'null') {
      Walk.of(this.emptied, this.role).add(id);
    }
    for (const line of result.warnings) this.noteRefused(line);
    const taken = this.result(result, what, { targets: [id] }, { field, entry });
    this.nothingToCome(result.warnings, id);
    return taken;
  }

  /** A hint while filling in speaks only once every question it reads has been on the screen. */
  private nothingToCome(warnings: readonly string[], id: string) {
    const { shown } = this;
    if (!shown) return;
    const said = (this.def.checkHints ?? []).filter(
      (hint) =>
        hint.showWhileFilling === true && warnings.some((line) => line.startsWith(hint.message)),
    );
    if (said.length === 0) return;
    // What the link answered is passed over, so it is not to come either.
    const asked = this.toAsk(device.stepsFor(this.session));
    for (const hint of said) {
      const read = hintFields(hint);
      const ahead = asked.find(
        (step) => step.kind === 'question' && read.includes(step.fieldId) && !shown.has(step.key),
      );
      if (ahead)
        this.fail(
          'Hinweis kommt zu früh',
          hint.id,
          `nach „${this.label(id)}“, dabei kommt ${ahead.key} erst noch`,
        );
    }
    this.count('hint while filling');
  }

  /** „Feld: Grund“ of a link value the form refused. */
  private noteRefused(line: string) {
    for (const field of this.fields.values()) {
      if (line.startsWith(`${field.label}: `)) this.refusedFirm.add(field.label);
    }
  }

  /** A good answer for the field, tried until the form takes one; false when it takes none. */
  private fill(field: FieldDefinition, d: Dice, page?: string, inPeriod = false): boolean {
    let last = '';
    const own = this.world.other?.answers[field.id];
    const usual = goodEntries(this.asked(field, page, inPeriod), d).slice(0, 8);
    const entries: Entry[] =
      own === undefined || own === null ? usual : [{ raw: own, good: 'yes' }, ...usual];
    for (const entry of entries) {
      const what = `„${field.label}“ (${field.id}) = ${canon(entry.raw)}`;
      this.say(what);
      if (!this.enterAnswer(field, entry, what)) {
        last = this.log.at(-1) ?? '';
        continue;
      }
      // A person who meets „nicht gedacht“ mostly made a mistake and corrects it.
      if (this.specialCases(what) && !d.chance(4)) continue;
      return true;
    }
    this.say(`   keine Antwort bleibt für „${field.label}“ ${last}`);
    return !this.specialCases('Antwort') && (this.data()[field.id] ?? null) !== null;
  }

  /** What is on the screen with a step: the other questions of a joint page, too. */
  private onScreen(key = ''): string[] {
    const page = this.def.jointPages?.find((one) =>
      one.fields.some((id) => key === `question:${id}`),
    );
    return page ? page.fields.map((id) => `question:${id}`) : [key];
  }

  private step() {
    return device.currentStep(this.session);
  }

  /** „Weiter“ on the step at hand, answering it first where it asks. */
  private weiter(d: Dice) {
    if (!this.answerStep(d)) return;
    this.onward('Weiter');
    this.arrived();
  }

  /** Answers or confirms what the step at hand asks; false where it leads no further. */
  private answerStep(d: Dice): boolean {
    const step = this.step();
    if (!step || step.kind === 'summary') return false;
    if (step.kind === 'notice') {
      this.confirm(step.infoBlockId, true);
    } else {
      const field = this.field(step.fieldId);
      const asked = this.asked(field, step.page);
      const value = this.data()[field.id] ?? null;
      const locked = value === null && step.required && step.state !== 'deferred' && !step.page;
      if (step.page !== undefined) {
        const entry = table(asked, d);
        this.enterAnswer(field, entry, `Seite ${step.page} von „${field.label}“`);
        this.say(`Seite ${step.page} von „${field.label}“ = ${canon(entry.raw)}`);
        // „Weiter“ stays locked while the page's required cells are empty.
        if (book.missingIds(this.def, this.role, this.data()).includes(field.id)) return false;
      } else if (!locked && (step.state === 'answered' || d.chance(25))) {
        this.keep(field, untouched(asked));
        if (book.missingIds(this.def, this.role, this.data()).includes(field.id)) return false;
      } else if (!this.fill(field, d)) {
        this.skip(field);
        return false;
      }
    }
    return true;
  }

  /** On with „Zur nächsten fehlenden Angabe“ wherever it is offered, often from an early summary. */
  private catchUp(d: Dice) {
    if (this.session.role === undefined) this.enterSome(d);
    if (this.session.role === undefined) return;
    if (d.chance(70)) {
      if (this.session.stepKey !== 'summary') this.toSummary();
      const first = d.one(device.stepsFor(this.session).filter((step) => step.kind === 'question'));
      if (first?.kind !== 'question') return;
      this.move(device.editFromSummary(this.session, first.fieldId), 'beantworten');
    }
    for (let left = 25; left > 0 && this.answerStep(d); left--) {
      if (device.nextChoice(this.session).skip) this.toMissing();
      else this.onward('Weiter');
      if (this.session.stepKey === 'summary') return this.arrived();
    }
  }

  /** „Weiter“ on a question nobody touched: the answer stays what it was. */
  private keep(field: FieldDefinition, raw: unknown) {
    const before = canon(this.data()[field.id]);
    const suggested = before === 'null' && raw !== null;
    // The other date was moved past this one since: „Weiter“ says so.
    const broken = book
      .wrongOrder(this.def, this.role, this.data())
      .some(({ later }) => later === field.id);
    this.say(`„${field.label}“ (${field.id}) unverändert`);
    this.enterAnswer(
      field,
      { raw, good: suggested || broken ? 'maybe' : 'yes' },
      `Weiter ohne Änderung`,
    );
    if (!suggested && canon(this.data()[field.id]) !== before)
      this.fail(
        'Weiter ohne Änderung ändert die Angabe',
        field.id,
        `„${field.label}“ war ${before}, ist ${canon(this.data()[field.id])}`,
      );
  }

  private move(next: Session, what: string) {
    // Turned back from, a preselected question is not passed yet.
    if (what !== 'Zurück')
      for (const key of this.onScreen(this.session.stepKey)) Walk.of(this.left, this.role).add(key);
    this.take(next, what);
    this.say(`→ ${next.stepKey ?? ''} (${what})`);
  }

  /** The summary reached: nothing that must be answered or confirmed may be news there. */
  private arrived() {
    if (this.session.stepKey !== 'summary') return;
    const open = device
      .stepsFor(this.session)
      .filter((step) =>
        step.kind === 'question'
          ? step.state === 'open'
          : step.kind === 'notice' && !Walk.of(this.confirmed, this.role).has(step.infoBlockId),
      );
    const passed = open.find((step) => this.shown?.has(step.key) === false);
    if (passed)
      this.fail(
        'nie gezeigt',
        passed.key,
        `${passed.key} fehlt in der Zusammenfassung, wurde aber nie gezeigt`,
      );
    if (this.shown) this.nothingPassed('Weiter', device.stepsFor(this.session), this.role);
    const { change } = this;
    const unseen = device
      .stepsFor(this.session)
      .filter((step) => this.neverSeen(step, this.role, Walk.of(this.left, this.role)));
    const opened = [...open, ...unseen].find(
      (step) =>
        step.kind === 'question' &&
        change !== undefined &&
        !change.before.has(step.key) &&
        !change.shown.has(step.key),
    );
    if (opened)
      this.fail(
        'Folgefrage nie gezeigt',
        opened.key,
        `${opened.key} nach einer Änderung nie gezeigt`,
      );
    // A table's further pages belong to a change of it: a new row has nothing there yet.
    const changed = change && canon(this.data()[change.field] ?? null) !== change.value;
    const page = device
      .stepsFor(this.session)
      .find((s) => s.kind === 'question' && s.page !== undefined && s.fieldId === change?.field);
    if (page && changed && !change.shown.has(page.key))
      this.fail('Folgefrage nie gezeigt', page.key, `${page.key} nach einer Änderung nie gezeigt`);
    this.change = undefined;
    this.shown = undefined;
    this.summary();
  }

  /** The summary says what is missing — all of it and nothing else. */
  private summary() {
    const summary = device.summaryOf(this.session);
    if (!summary) return;
    const data = this.data();
    const missing = book.missingIds(this.def, this.role, data);
    if (canon([...summary.missingRequired].sort()) !== canon([...missing].sort()))
      this.fail(
        'Zusammenfassung nennt Fehlendes falsch',
        String(missing),
        `genannt ${summary.missingRequired}, es fehlt ${missing}`,
      );
    const shown = book.visibleIds(this.def, this.role, data);
    const dropped = [...Walk.of(this.answers, this.role)].filter(
      (id) => !shown.has(id) && !this.isFixed(this.field(id)),
    );
    const named = summary.inactive.map((x) => x.fieldId);
    const silent = dropped.find((id) => !named.includes(id));
    if (silent !== undefined)
      this.fail(
        'verworfene Angabe nicht genannt',
        silent,
        `„${this.label(silent)}“ wird nicht unterschrieben`,
      );
    this.read(
      summary.inactive.map((x) => x.reason),
      'Zusammenfassung',
    );
    const ready = this.ready();
    if (summary.readyToSign !== (ready === undefined))
      this.fail(
        'bereit oder nicht',
        ready ?? '',
        `Zusammenfassung bereit: ${summary.readyToSign}, es fehlt: ${ready ?? 'nichts'}`,
      );
  }

  /** What still stands between the role and its signature, by the book. */
  private obstacles(role = this.role): string[] {
    const data = this.data(role);
    const confirmed = Walk.of(this.confirmed, role);
    const { def } = this;
    const checks: [string, () => boolean][] = [
      ['missingRequired', () => book.missingIds(def, role, data).length > 0],
      [
        'noticeNotAcknowledged',
        () => book.activeNotices(def, role, data).some((b) => !confirmed.has(b.id)),
      ],
      ['dateOrder', () => book.wrongOrder(def, role, data).length > 0],
      ['outsideValidity', () => book.outsidePeriod(def, role, data)],
      ['outOfScope', () => this.specialCases('Abschluss')],
    ];
    return checks.flatMap(([code, there]) => (there() ? [code] : []));
  }

  private ready(): string | undefined {
    return this.obstacles()[0];
  }

  private confirm(id: string, on: boolean) {
    const confirmed = Walk.of(this.confirmed, this.role);
    if (on) confirmed.add(id);
    else confirmed.delete(id);
    this.say(`Hinweis ${id} ${on ? 'bestätigt' : 'nicht mehr bestätigt'}`);
    this.take(device.acknowledge(this.session, id, on), 'Hinweis');
  }

  /** „Vorerst überspringen“. */
  private skip(field: FieldDefinition) {
    const had = (this.data()[field.id] ?? null) !== null;
    this.say(`„${field.label}“ (${field.id}) überspringen`);
    if (had) {
      Walk.of(this.answers, this.role).delete(field.id);
      Walk.of(this.emptied, this.role).add(field.id);
    }
    const done = this.result(
      device.deferEmptied(this.session, field.id),
      'Überspringen',
      { targets: [field.id] },
      { field },
    );
    if (!done) this.fail('Überspringen abgelehnt', field.id, `„${field.label}“`);
    this.onward('überspringen');
    this.arrived();
  }

  // --- the actions ---------------------------------------------------------------------------------

  run(action: Action) {
    const d = dice(action.r);
    this.now += MINUTE;
    this.world.setClock(this.now);
    const atSummary = this.session.role !== undefined && this.session.stepKey === 'summary';
    switch (action.kind) {
      case 'enter':
        return this.session.role === undefined ? this.enterSome(d) : undefined;
      case 'walk': {
        if (this.session.role === undefined) this.enterSome(d);
        for (let left = 1 + d.int(12); left > 0 && this.session.role !== undefined; left--) {
          if (this.session.stepKey === 'summary') break;
          this.weiter(d);
        }
        return;
      }
      case 'unknown':
        return this.unknown(d);
      case 'month':
        return this.otherMonth(d);
      case 'leave':
        if (this.session.role === undefined) return;
        this.say('Unterbrechen: zur Übersicht');
        return this.leave();
      case 'tomorrow':
        this.now += DAY;
        this.world.setClock(this.now);
        return this.say('Am nächsten Tag');
      case 'save':
        this.save();
        return;
      case 'load':
        return this.load(d);
      case 'link':
        return this.byLink(d);
      case 'resume':
        return this.resume(d);
      case 'takeOver':
        return this.takeOver(d);
      case 'firm':
        return this.firmLink(d);
      case 'kanzlei':
        return this.kanzlei(d);
      case 'fork':
        return this.fork(d);
      case 'finish':
        return this.finish(d);
      case 'complete': {
        const role = this.session.role ?? this.someRole(d)?.id;
        if (role !== undefined && this.open(role)) this.complete(d);
        return;
      }
      case 'reopen':
      case 'version':
        return this.fromSealed(action.kind, d);
      case 'drop': {
        const drafts = this.def.roles.filter((r) => book.draftOf(this.q, r.id));
        const role = d.one(drafts);
        return role ? this.drop(role.id) : undefined;
      }
      case 'sign':
        return atSummary ? this.sign(d) : undefined;
      case 'catchUp':
        return this.catchUp(d);
      case 'settle':
      case 'edit':
        // A change begins with „Unterschrift zurücknehmen“ or a new version where all is signed.
        if (this.session.role === undefined)
          this.fromSealed(d.chance(50) ? 'version' : 'reopen', d);
        if (this.session.role === undefined) this.enterSome(d);
        if (this.session.role === undefined) return;
        if (this.session.stepKey !== 'summary') this.toSummary();
        return action.kind === 'edit' ? this.edit(d) : this.settle(d);
      case 'notice':
        return this.toggleNotice(d, atSummary);
      case 'summary':
        return this.session.role === undefined ? undefined : this.toSummary();
      case 'odd':
      case 'back':
      case 'skip':
      case 'clear':
      case 'missing':
        if (this.session.role === undefined) this.enterSome(d);
        return this.session.role === undefined ? undefined : this.onStep(action.kind, d);
    }
  }

  private onStep(kind: 'odd' | 'back' | 'skip' | 'clear' | 'missing', d: Dice) {
    const step = this.step();
    if (!step) return;
    if (kind === 'missing') return this.toMissing();
    if (kind === 'back') {
      // „Zurück“ takes over what was typed there too.
      if (step.kind === 'question' && step.page === undefined && d.chance(40))
        this.fill(this.field(step.fieldId), d);
      const steps = this.toAsk(device.stepsFor(this.session));
      const at = steps.findIndex((x) => x.key === this.session.stepKey);
      this.move(device.previousStep(this.session), 'Zurück');
      if (this.session.stepKey !== steps[Math.max(0, at - 1)]?.key)
        this.fail(
          'Zurück führt woandershin',
          step.key,
          `von ${step.key} nach ${this.session.stepKey}`,
        );
      return;
    }
    if (step.kind !== 'question' || step.page !== undefined) return;
    const field = this.field(step.fieldId);
    if (kind === 'odd') {
      const entry = d.one(oddEntries(this.asked(field)));
      if (!entry) return;
      const what = `„${field.label}“ (${field.id}) = ${canon(entry.raw)}`;
      this.say(what);
      this.enterAnswer(field, entry, what);
      return;
    }
    if (kind === 'skip') return step.state === 'deferred' ? undefined : this.skip(field);
    // „Auswahl aufheben“, an emptied box and a quick answer that stores nothing: voluntary ones only.
    if (step.required) return;
    this.say(`„${field.label}“ (${field.id}) leeren`);
    const quick = field.quickAnswers?.some((q) => q.value === null) === true && d.chance(50);
    if (quick) this.quickNull(field);
    else this.enterAnswer(field, { raw: null, good: 'yes' }, 'Leeren');
    this.onward('Weiter');
    this.arrived();
  }

  /** Days are marked in a calendar, then the month turns out to be another one, then more are marked. */
  private otherMonth(d: Dice) {
    const table = [...this.fields.values()].find((f) =>
      f.columns?.some((c) => c.type === 'calendar' && c.monthFrom !== undefined),
    );
    const calendar = table?.columns?.find((c) => c.monthFrom !== undefined);
    if (!table || calendar?.monthFrom === undefined) return;
    if (this.session.role === undefined) this.enterSome(d);
    if (this.session.role !== table.role) return;
    const page = table.pages?.find((p) => p.columns.includes(calendar.id))?.id;
    if (this.session.stepKey !== 'summary') this.toSummary();
    for (const field of [this.field(calendar.monthFrom), table, table]) {
      this.move(device.editFromSummary(this.session, field.id), `„${field.label}“ ändern`);
      if (!this.fill(field, d)) return this.toSummary();
      if (field === table && page !== undefined && !this.fill(field, d, page))
        return this.toSummary();
      this.toSummary();
      if (field !== table) continue;
      this.move(device.editFromSummary(this.session, calendar.monthFrom), 'Monat ändern');
      this.fill(this.field(calendar.monthFrom), d);
      this.toSummary();
    }
  }

  /** Skips a question first and then gives the quick answer that says the person does not know. */
  private unknown(d: Dice) {
    if (this.session.role === undefined) this.enterSome(d);
    if (this.session.role === undefined) return;
    const read = book.reader(this.def, this.role, this.data());
    const shown = book.visibleIds(this.def, this.role, this.data());
    const field = d.one(
      book
        .fieldsOf(this.def, this.role)
        .filter((f) => shown.has(f.id) && !this.isFixed(f) && !book.isRequired(f, read))
        .filter((f) => f.quickAnswers?.some((q) => q.value === null) === true),
    );
    if (!field) return;
    if (this.session.stepKey !== 'summary') this.toSummary();
    this.move(device.editFromSummary(this.session, field.id), `„${field.label}“ beantworten`);
    this.skip(field);
    this.toSummary();
    this.move(device.editFromSummary(this.session, field.id), `„${field.label}“ beantworten`);
    this.quickNull(field);
    this.onward('Weiter');
    this.arrived();
  }

  /** A quick answer that stores nothing („Kenne ich nicht“) settles a voluntary question. */
  private quickNull(field: FieldDefinition) {
    this.say(`„${field.label}“ Schnellantwort ohne Wert`);
    Walk.of(this.answers, this.role).delete(field.id);
    Walk.of(this.emptied, this.role).add(field.id);
    this.result(
      device.quickAnswer(this.session, field.id, null),
      'Schnellantwort',
      { targets: [field.id] },
      { field },
    );
    const required = book.isRequired(field, book.reader(this.def, this.role, this.data()));
    if (!required && book.draftOf(this.q, this.role)?.deferred?.includes(field.id) === true)
      this.fail('beantwortet, aber „übersprungen“', field.id, 'nach der Schnellantwort');
  }

  private toSummary() {
    this.jumped.add(this.role);
    this.shown = undefined;
    this.change = undefined;
    this.move(device.goTo(this.session, 'summary'), 'Zur Zusammenfassung');
    this.summary();
  }

  /** „Zur nächsten fehlenden Angabe“, where the screen offers it. */
  private toMissing() {
    const choice = device.nextChoice(this.session);
    if (!choice.skip) return;
    if (choice.skip.key === choice.next?.key)
      this.fail('Knopf wie „Weiter“', choice.skip.key, 'beide führen zur selben Frage');
    const { role } = this;
    const from = this.session.stepKey;
    const steps = device.stepsFor(this.session);
    // With the page at hand: a joint page shows all its questions, not only the one it is named after.
    const seen = new Set([...Walk.of(this.left, role), ...this.onScreen(from)]);
    const fromSummary = this.session.editing !== undefined;
    this.jumped.add(role);
    this.shown = undefined;
    this.move(device.skipToMissing(this.session), 'Zur nächsten fehlenden Angabe');
    const step = this.step();
    if (step?.key !== choice.skip.key)
      this.fail('Knopf führt woandershin', choice.skip.key, `versprochen ${choice.skip.key}`);
    // The month of last month's report moved on by itself: looked at like the table.
    const waits = book
      .fieldsOf(this.def, role)
      .some(
        (field) =>
          step?.kind === 'question' &&
          [field.id, field.monthFrom].includes(step.fieldId) &&
          book.onlyLastMonth(field, this.data()[field.id]),
      );
    if (
      step?.kind === 'question' &&
      step.state === 'answered' &&
      !waits &&
      !this.neverSeen(step, role, seen)
    )
      this.fail('fehlende Angabe nicht fehlend', step.key, `von ${from ?? ''} nach ${step.key}`);
    if (step?.kind === 'question' && step.state === 'answered')
      this.count('preselection stopped at');
    // Everything between here and there, and from the summary also what lies before.
    const at = steps.findIndex((x) => x.key === from);
    const to = steps.findIndex((x) => x.key === step?.key);
    const between =
      to > at
        ? [
            ...steps.slice(at + 1, to),
            ...(fromSummary && step?.kind === 'summary' ? steps.slice(0, at) : []),
          ]
        : [...steps.slice(at + 1), ...steps.slice(0, to)];
    this.nothingPassed('Zur nächsten fehlenden Angabe', between, role, seen);
    if (step?.kind === 'summary') this.change = undefined;
  }

  private edit(d: Dice) {
    const steps = device.stepsFor(this.session);
    const questions = steps.flatMap((s) => (s.kind === 'question' && !s.page ? [s] : []));
    const answered = questions.filter((s) => s.state === 'answered');
    const steering = book.steering(this.def, this.role);
    const deciding = answered.filter((s) => steering.has(s.fieldId));
    const step =
      deciding.length > 0 && d.chance(45)
        ? d.one(deciding)
        : d.one(d.chance(70) && answered.length > 0 ? answered : questions);
    if (!step) return;
    const field = this.field(step.fieldId);
    this.change = {
      field: field.id,
      value: canon(this.data()[field.id] ?? null),
      before: new Set(steps.map((s) => s.key)),
      shown: new Set(),
    };
    this.move(device.editFromSummary(this.session, field.id), `„${field.label}“ ändern`);
    // Some see there that an earlier answer is the wrong one, and go back to it first.
    if (d.chance(20)) {
      this.move(device.previousStep(this.session), 'Zurück');
      const earlier = this.step();
      if (earlier?.kind !== 'question' || earlier.page !== undefined) return;
      if (!this.fill(this.field(earlier.fieldId), d)) return this.skip(this.field(earlier.fieldId));
    } else if (!this.fill(field, d)) return this.skip(field);
    this.onward('Weiter');
    // The follow-ups, then back: never the whole questionnaire again.
    for (let left = steps.length + 60; this.session.stepKey !== 'summary'; left--) {
      if (left === 0)
        this.fail('kein Weg zurück', step.key, 'Weiter führt nicht zur Zusammenfassung');
      if (d.chance(8)) return;
      const at = this.session.stepKey;
      this.weiter(d);
      if (this.session.stepKey === at) return;
    }
    this.arrived();
  }

  /** „leer lassen“ on a question skipped before. */
  private settle(d: Dice) {
    const id = d.one(device.summaryOf(this.session)?.deferred ?? []);
    if (id === undefined) return;
    const field = this.field(id);
    if (field.quickAnswers?.some((q) => q.value === null) === true && d.chance(50)) {
      this.move(device.editFromSummary(this.session, id), `„${field.label}“ beantworten`);
      this.quickNull(field);
      this.onward('Weiter');
      return this.arrived();
    }
    const required = book.isRequired(field, book.reader(this.def, this.role, this.data()));
    this.say(`„${field.label}“ leer lassen`);
    const result = device.leaveEmpty(this.session, id);
    if (result.ok === required)
      this.fail('leer lassen', id, `Pflicht: ${required}, angenommen: ${result.ok}`);
    if (required) return;
    Walk.of(this.emptied, this.role).add(id);
    this.result(result, 'Leer lassen', { targets: [id] });
  }

  private toggleNotice(d: Dice, atSummary: boolean) {
    const step = this.step();
    if (this.session.role === undefined || !step) return;
    if (step.kind === 'notice') return this.confirm(step.infoBlockId, !d.chance(40));
    const open = device.summaryOf(this.session)?.missingNotices ?? [];
    const id = d.one(open);
    if (!atSummary || id === undefined) return;
    this.move(device.noticeFromSummary(this.session, id), 'ansehen und bestätigen');
    this.confirm(id, true);
    this.onward('Weiter');
    if (this.session.stepKey !== 'summary')
      this.fail('kein Weg zurück', id, `nach dem Hinweis ${id} auf ${this.session.stepKey ?? ''}`);
  }

  private leave() {
    this.shown = undefined;
    this.change = undefined;
    this.take(device.leaveRole(this.session), 'Unterbrechen');
  }

  // --- beginning a part ------------------------------------------------------------------------------

  private someRole(d: Dice): RoleDefinition | undefined {
    const open = device
      .roleStates(this.session)
      .filter((s) => !s.notNeeded && (s.state === 'missing' || s.state === 'draft'))
      // A conditional role comes once its condition is settled, as people do it.
      .filter((s) => !s.role.requiredIf || s.requirement.required || d.chance(3));
    return d.one(open)?.role;
  }

  private enterSome(d: Dice) {
    const role = this.someRole(d);
    if (role) this.open(role.id);
  }

  /** Puts the role at the device, whatever its part's state; false when that is refused. */
  private open(role: string): boolean {
    if (this.session.role === role) return true;
    if (this.session.role !== undefined) this.leave();
    if (book.versions(this.q, role).length > 0 && !book.draftOf(this.q, role)) {
      return this.begin('version', role);
    }
    this.say(`Ich bin: ${role}`);
    const fresh = !book.draftOf(this.q, role);
    if (fresh) this.fresh(role);
    const done = this.continueRole(device.enterRole(this.session, role), role, `Rolle ${role}`);
    if (done && fresh) {
      const first = this.toAsk(device.stepsFor(this.session), '')[0]?.key;
      if (this.session.stepKey !== first)
        this.fail(
          'beginnt nicht vorn',
          role,
          `auf ${this.session.stepKey ?? ''} statt ${first ?? ''}`,
        );
      this.shown = new Set([this.session.stepKey ?? '']);
    } else if (done) this.nothingPassedOver(role);
    return done;
  }

  /** Whether the question's answer is the link's: it is not asked again (Tobias 2026-12-26). */
  private fromLink(step: InterviewStep, role = this.role): boolean {
    if (step.kind !== 'question' || step.page !== undefined) return false;
    const draft = book.draftOf(this.q, role);
    // Of a payroll table the link gives the wage types only; its people are still to come.
    if (book.nobodyYet(this.field(step.fieldId), draft?.data[step.fieldId])) return false;
    return draft?.preset?.[step.fieldId] === 'link';
  }

  /** The steps the interview walks through; a page of several questions stays whole. */
  private toAsk(steps: readonly InterviewStep[], here = this.session.stepKey): InterviewStep[] {
    const asked = (step: InterviewStep) => step.key === here || !this.fromLink(step);
    return steps.filter((step) => {
      if (asked(step)) return true;
      const page = step.kind === 'question' ? step.joint : undefined;
      return steps.some(
        (x) => page !== undefined && x.kind === 'question' && x.joint === page && asked(x),
      );
    });
  }

  /** „Weiter“ never leads to a question the link has answered. */
  private onward(what: string) {
    const from = this.session.stepKey;
    const before = device.stepsFor(this.session);
    this.move(device.nextStep(this.session), what);
    const step = this.step();
    if (!step || step.key === from || !this.fromLink(step)) return;
    if (!this.toAsk(before, '').some((x) => x.key === step.key))
      this.fail('Angabe aus dem Link gefragt', step.key, `von ${from ?? ''} nach ${step.key}`);
  }

  /** A preselected question that never stood on the screen as it is now; none the link answered. */
  private neverSeen(step: InterviewStep, role: string, seen: ReadonlySet<string>): boolean {
    if (step.kind !== 'question' || step.page !== undefined || seen.has(step.key)) return false;
    const preset = book.draftOf(this.q, role)?.preset?.[step.fieldId];
    return preset !== undefined && preset !== 'link';
  }

  /** What a button passes over was given or stood on the screen (Tobias 2026-12-26). */
  private nothingPassed(
    what: string,
    over: readonly InterviewStep[],
    role: string,
    seen: ReadonlySet<string> = Walk.of(this.left, role),
  ) {
    const passed = over.find((step) => this.neverSeen(step, role, seen));
    if (passed)
      this.fail(
        'Vorbelegung nie gezeigt',
        passed.key,
        `${role}, „${what}“ auf ${this.session.stepKey ?? ''}: ${passed.key} sah noch niemand`,
      );
  }

  /**
   * „Weitermachen“ goes on behind no preselected question that nobody has seen. Of a draft from a file
   * the app takes what stands before that place for seen; where the person had only gone on with
   * „Weiter“, that must be true of the form's own preselections.
   */
  private nothingPassedOver(role: string) {
    const steps = device.stepsFor(this.session);
    const at = steps.findIndex((step) => step.key === this.session.stepKey);
    const before = steps.slice(0, Math.max(at, 0));
    if (!this.fromElsewhere.delete(role)) {
      // The summary itself lists every preselected answer as one.
      if (this.session.stepKey !== 'summary') this.nothingPassed('Weitermachen', before, role);
      return;
    }
    const preset = book.draftOf(this.q, role)?.preset ?? {};
    const own = before.filter((x) => x.kind === 'question' && preset[x.fieldId] === 'initial');
    if (!this.jumped.has(role))
      this.nothingPassed('Weitermachen', own, role, Walk.of(this.seen, role));
    this.left.set(role, new Set(before.map((step) => step.key)));
    this.jumped.delete(role);
    this.takenInto.delete(role);
  }

  private fresh(role: string) {
    this.seen.set(role, new Set());
    this.left.set(role, new Set());
    this.jumped.delete(role);
    this.fromElsewhere.delete(role);
    this.takenInto.delete(role);
    this.answers.set(role, new Set());
    this.emptiedBefore.set(role, new Set(this.emptied.get(role)));
  }

  /** After a part was sealed its values are signed answers, except a day proposed as today. */
  private signedAnswers(role: string) {
    const last = book.sealedOf(this.q, role);
    const kept = Object.entries(last?.data ?? {}).filter(
      ([id, value]) => value !== null && !isToday(this.field(id)),
    );
    this.answers.set(role, new Set(kept.map(([id]) => id)));
    return Object.fromEntries(kept);
  }

  private begin(kind: 'reopen' | 'version', role: string): boolean {
    const last = book.sealedOf(this.q, role);
    const relied = book.reliedOn(this.q, role, last?.seal?.contentHash ?? '');
    if (this.session.role !== undefined) this.leave();
    this.say(kind === 'reopen' ? `Unterschrift ${role} zurücknehmen` : `Neue Fassung ${role}`);
    const result =
      kind === 'reopen'
        ? device.reopen(this.session, role)
        : device.startNewVersion(this.session, role);
    const offered = device.roleStates(this.session).find((s) => s.role.id === role)?.canReopen;
    if (kind === 'reopen' && (result.ok === relied || offered === relied))
      this.fail(
        'Zurücknehmen',
        role,
        `weitergegeben: ${relied}, angeboten: ${offered}, geht: ${result.ok}`,
      );
    // Nobody reads this refusal: the button is not offered then.
    if (!result.ok) return false;
    if (kind === 'version') this.emptiedBefore.set(role, new Set(this.emptied.get(role)));
    const signed = this.signedAnswers(role);
    // Every signed answer is in the draft again, or the app says what became of it.
    const now = book.draftOf(result.session.questionnaire, role)?.data ?? {};
    const today = book.fieldsOf(this.def, role).find((f) => isToday(f) && f.id in now);
    if (today)
      this.fail(
        'altes Datum der Unterschrift',
        today.id,
        `${kind}: „${today.label}“ steht noch da`,
      );
    for (const [id, value] of Object.entries(signed)) {
      if (canon(now[id]) === canon(value)) continue;
      if (this.field(id).type === 'payrollTable' && book.sameButColumns(now[id] ?? null, value))
        continue;
      if (this.field(id).fromRole?.changeable === true || !this.names(result.warnings, id))
        this.fail(
          'Angabe geht unbemerkt verloren',
          id,
          `${kind}: „${this.label(id)}“ war ${canon(value)}, ist ${canon(now[id])}; gesagt: ${result.warnings.join(' | ')}`,
        );
      Walk.of(this.answers, role).delete(id);
    }
    // What was signed stood above the signature; whatever else is preselected now nobody has seen.
    const kept = Object.entries(signed).filter(([id, value]) => canon(now[id]) === canon(value));
    for (const steps of [this.seen, this.left])
      steps.set(role, new Set(kept.map(([id]) => `question:${id}`)));
    [this.jumped, this.takenInto, this.fromElsewhere].forEach((roles) => roles.delete(role));
    return this.continueRole(result, role, kind);
  }

  private fromSealed(kind: 'reopen' | 'version', d: Dice) {
    const done = this.def.roles.filter(
      (r) => book.sealedOf(this.q, r.id) && !book.draftOf(this.q, r.id),
    );
    const role = d.one(done);
    if (role && this.begin(kind, role.id) && d.chance(60)) this.summary();
  }

  /** App `continueRole` with `withLink`: opens the part and lets the master-data link fill it. */
  private continueRole(result: SessionResult, role: string, what: string): boolean {
    if (!result.ok) return this.result(result, what, {});
    const next = result.session;
    this.fixedTaken(next, role, what);
    const data = this.filling ?? this.firm;
    this.take(next, what, {
      versionsOf: role,
      said: result.warnings,
      linkFollows: data !== undefined,
    });
    if (!data) return true;
    // Asked before the link fills it, as the app does (App `withLink`).
    if (
      this.broughtIn &&
      this.filling === undefined &&
      book.otherFirm(next.questionnaire, this.def, data)
    ) {
      this.say('   Stammdaten eines anderen Fragebogens: nicht übernommen (gesagt)');
      return true;
    }
    const filled = device.fillMasterData(next, data);
    if (!filled.ok)
      return this.fail('Stammdaten fehlen', role, `${what}: der Link füllt den Teil nicht`);
    this.filling = data;
    if (filled.applied.length > 0) this.count('filled by the link');
    filled.skipped.forEach((line) => this.noteRefused(line));
    this.take(filled.session, 'Stammdaten-Link', { said: filled.skipped });
    // What an earlier link filled stays when this one lacks its key (CLAUDE.md, late filling).
    const before = book.draftOf(next.questionnaire, role);
    const shown = book.visibleIds(this.def, role, this.data());
    for (const field of book.fieldsOf(this.def, role)) {
      const { id } = field;
      const key = field.masterData ?? book.singleKey(this.def, field);
      const value = before?.data[id] ?? null;
      if (key === undefined || Object.hasOwn(data, key) || before?.preset?.[id] !== 'link')
        continue;
      if (value !== null && shown.has(id) && canon(this.data()[id]) !== canon(value))
        this.fail(
          'Stammdaten fehlen',
          id,
          `„${field.label}“ war ${canon(value)} aus einem früheren Link und ist jetzt fort`,
        );
    }
    return true;
  }

  /** What another role decided stands in the part as that role signed it. */
  private fixedTaken(next: Session, role: string, what: string) {
    const data = book.draftOf(next.questionnaire, role)?.data ?? {};
    for (const field of book.fieldsOf(this.def, role)) {
      if (!field.fromRole || field.fromRole.changeable === true) continue;
      const value = book.given(next.questionnaire, field);
      if (value !== null && canon(data[field.id]) !== canon(value))
        this.fail(
          'Vorgabe der anderen Rolle fehlt',
          field.id,
          `${what}: „${field.label}“ ist ${canon(data[field.id])}, vorgegeben ${canon(value)}`,
        );
      if (value === null && field.fromRole.onlyTaken === true && (data[field.id] ?? null) !== null)
        this.fail('Vorgabe ohne Grundlage', field.id, `${what}: „${field.label}“`);
    }
  }

  private drop(role: string) {
    if (this.session.role !== undefined) this.leave();
    this.say(`Entwurf ${role} verwerfen`);
    const question = device.dropDraftQuestion(this.session, role);
    this.read([question], 'Frage vor dem Verwerfen');
    const before = this.q;
    const result = device.dropDraft(this.session, role);
    this.confirmed.set(role, new Set(result.ok ? result.session.acknowledged[role] : []));
    this.signedAnswers(role);
    this.emptied.set(role, new Set(this.emptiedBefore.get(role)));
    if (!this.result(result, 'Verwerfen', { versionsOf: role }))
      this.fail('Verwerfen', role, 'abgelehnt');
    const left = book.versions(this.q, role);
    if (canon(left) !== canon(book.versions(before, role).filter((p) => p.seal)))
      this.fail('Verwerfen', role, 'übrig bleibt nicht genau das Abgeschlossene');
  }

  // --- completing a part -------------------------------------------------------------------------------

  /** Answers what the summary names as missing until the part can be signed, then signs it. */
  private complete(d: Dice): boolean {
    this.whole = true;
    const done = this.untilReady(d);
    this.whole = false;
    return done;
  }

  private untilReady(d: Dice): boolean {
    const { role } = this;
    if (this.session.stepKey !== 'summary') this.toSummary();
    for (let left = 260; left > 0; left--) {
      const missing = this.ready();
      if (missing === undefined) {
        this.toSummary();
        return this.sign(d);
      }
      if (missing === 'outOfScope') {
        this.say(`   nicht gedacht: ${activeExclusions(this.q, this.def)[0]?.message ?? ''}`);
        this.read(device.outOfScopeOf(this.session), 'Sonderfall');
        this.excluded = true;
        return false;
      }
      if (missing === 'noticeNotAcknowledged') {
        const confirmed = Walk.of(this.confirmed, role);
        const block = book
          .activeNotices(this.def, role, this.data())
          .find((b) => !confirmed.has(b.id));
        this.confirm(block?.id ?? '', true);
        continue;
      }
      const id =
        missing === 'missingRequired'
          ? book.missingIds(this.def, role, this.data())[0]
          : missing === 'dateOrder'
            ? book.wrongOrder(this.def, role, this.data())[0]?.later
            : this.def.validity?.field;
      const field = this.field(id ?? '');
      const steps = device.stepsFor(this.session);
      if (!steps.some((s) => s.kind === 'question' && s.fieldId === field.id))
        this.fail(
          'Pflichtangabe nicht zu beantworten',
          field.id,
          `„${field.label}“ wird nie gefragt`,
        );
      this.move(device.editFromSummary(this.session, field.id), `„${field.label}“ beantworten`);
      if (!this.answerOnce(field, d)) return false;
    }
    return this.fail('kein Ende', role, 'auch nach 260 Antworten nicht bereit');
  }

  /** One good answer to a question in the way; a table also on its further pages. */
  private answerOnce(field: FieldDefinition, d: Dice): boolean {
    const isDone = () =>
      !book.missingIds(this.def, this.role, this.data()).includes(field.id) &&
      !book.wrongOrder(this.def, this.role, this.data()).some((pair) => pair.later === field.id);
    // The day decides whether this version of the form fits: one within its period.
    const inPeriod = this.def.validity?.field === field.id;
    for (const page of [undefined, ...(field.pages ?? []).map((p) => p.id)]) {
      if (page !== undefined && isDone()) break;
      const filled = this.fill(field, page === undefined ? d : dice(0), page, inPeriod);
      if (isDone()) continue;
      // Two earlier dates that leave no day between them: the refusal names them.
      const bound = [field.notBefore, field.notAfter].filter((id) => id !== undefined);
      const stuck = bound.length > 0 && goodEntries(this.asked(field), d).length === 0;
      if (stuck) this.say(`   kein Tag passt zu ${bound.map(this.label).join(' und ')}`);
      if (stuck || (!filled && this.specialCases('Antwort'))) {
        this.excluded = true;
        return false;
      }
      if (!filled)
        this.fail(
          'Pflichtangabe nicht zu beantworten',
          field.id,
          `„${field.label}“: jede Antwort abgelehnt`,
        );
    }
    return true;
  }

  /** Signs (or completes) the part; what is sealed must be what was shown. */
  private sign(d: Dice): boolean {
    const { role } = this;
    const definition = this.def.roles.find((r) => r.id === role);
    const data = this.data();
    const wanted = book.sealed(this.def, role, data);
    const notices = book.activeNotices(this.def, role, data).map((b) => b.id);
    const obstacles = this.obstacles();
    const missing = obstacles[0];
    const overview = device.signingOverview(this.session);
    const shown = (overview?.own ?? []).flatMap((s) => s.rows.map((r) => [r.fieldId, r.value]));
    const should = book
      .fieldsOf(this.def, role)
      .filter((f) => Object.hasOwn(wanted, f.id))
      .map((f) => [f.id, displayValue(f, wanted[f.id] ?? null)]);
    if (canon(shown) !== canon(should))
      this.fail(
        'Übersicht vor der Unterschrift',
        role,
        `gezeigt ${canon(shown)}, unterschrieben ${canon(should)}`,
      );
    const others = this.def.roles.filter((r) => r.id !== role && book.sealedOf(this.q, r.id));
    const { local, utc } = this.time();
    const signs = definition?.signature !== 'none';
    const name = definition?.signerNameField;
    const stated = name === undefined ? undefined : data[name];
    // A name too long for the box (100 characters) is signed with its beginning.
    const typed = typeof stated === 'string' ? stated.slice(0, 100).trim() : 'Erika Muster';
    this.nonces += 1;
    this.say(`Abschließen als ${role}`);
    const result = device.seal(this.session, {
      nonce: sha256Hex(`nonce ${this.nonces}`).slice(0, 32),
      systemNote: note(local, utc),
      ...(signs
        ? {
            signature: d.chance(30)
              ? { method: 'drawn' as const, strokes: STROKES }
              : {
                  method: 'typed' as const,
                  name: typed,
                },
          }
        : {}),
      now: { local, utc },
    });
    const trigger = definition?.requiredIf ? book.triggerOf(this.def, role) : undefined;
    const unbound = trigger !== undefined && !book.sealedOf(this.q, trigger);
    if (!result.ok) {
      this.say(`   abgelehnt: ${[result.message, ...result.detail].join(' · ')}`);
      // The button is locked while something is missing; the refusal behind it must still be true.
      if (missing === undefined) this.read([result.message, ...result.detail], 'Abschließen');
      const code = CODE_OF.get(result.message) ?? 'dateOrder';
      if (missing !== undefined ? !obstacles.includes(code) : !unbound || code !== 'mustBindPart')
        this.fail(
          'falscher Ablehnungsgrund',
          'seal',
          `„${result.message}“, es fehlt aber: ${obstacles.join(', ') || 'nichts'}`,
        );
      return false;
    }
    if (missing !== undefined || unbound)
      this.fail(
        'unfertig unterschrieben',
        role,
        `es fehlt noch: ${missing ?? 'der Teil, den sie bestätigt'}`,
      );
    this.shown = undefined;
    this.change = undefined;
    const part = book.sealedOf(result.session.questionnaire, role);
    const payload = part?.seal?.payload;
    if (canon(part?.data) !== canon(wanted)) {
      const [id = ''] = this.def.sections
        .flatMap((s) => s.fields.map((f) => f.id))
        .filter((x) => canon(part?.data[x]) !== canon(wanted[x]));
      this.fail('unterschrieben ist nicht, was gezeigt wurde', id, `„${this.label(id)}“`);
    }
    if (
      canon(payload?.acknowledgements.map((a) => a.infoBlockId).sort()) !==
      canon([...notices].sort())
    )
      this.fail('bestätigte Hinweise im Siegel', role, `nötig ${notices}`);
    for (const other of others) {
      const current = book.sealedOf(this.q, other.id)?.seal?.contentHash;
      const received = payload?.receivedParts.find((r) => r.role === other.id);
      const came = this.session.arrivals[current ?? ''];
      if (received?.contentHash !== current)
        this.fail('Eingang nicht vermerkt', other.id, `${role} bestätigt ${other.id} nicht`);
      if (came && (received?.receivedAtUtc !== came.utc || received.source !== came.source))
        this.fail('Eingang falsch vermerkt', other.id, `${canon(received)} statt ${canon(came)}`);
    }
    this.result(result, 'Abschließen', { versionsOf: role });
    this.count('sealed');
    this.signedAnswers(role);
    if (this.session.role !== undefined)
      this.fail('nach dem Abschluss', role, 'Rolle noch am Gerät');
    return true;
  }

  /** Brings the questionnaire to its end from wherever it stands: every needed part must be possible. */
  private finish(d: Dice) {
    this.say('— fertigstellen —');
    if (this.session.role !== undefined) this.leave();
    this.excluded = false;
    for (let left = 24; left > 0; left--) {
      const [next] = this.stillOpen();
      if (next === undefined) return;
      const { role, why } = next;
      if (why === 'unnecessary') {
        this.drop(role);
        continue;
      }
      if (!this.open(role))
        this.fail('nicht fertigzustellen', role, 'Teil lässt sich nicht öffnen');
      if (!this.complete(d)) {
        if (this.excluded) return this.count('special case');
        this.fail('nicht fertigzustellen', role, this.log.at(-1) ?? '');
      }
    }
    const open = this.stillOpen().map(({ role, why }) => `${role} ${why}`);
    if (open.length > 0) this.fail('nicht fertigzustellen', 'Ende', open.join(', '));
  }

  /** What is left to do by the book; the overview must say the same, and „Vollständig“ only then. */
  private stillOpen(): book.Open[] {
    const { form } = this.world;
    const open = book.unfinished(this.q, this.def);
    const special = this.specialCases('Übersicht');
    const lines = [...completenessGaps(this.q, form), ...transmissionBlockers(this.q, form)].map(
      blockerLine,
    );
    this.read(lines, 'Übersicht');
    const complete = open.length === 0 && !special;
    if (device.allPartsDone(this.session) !== complete)
      this.fail(
        'vollständig oder nicht',
        open[0] ? `${open[0].role} ${open[0].why}` : special ? 'Sonderfall' : 'nichts',
        `Übersicht vollständig: ${!complete}, offen ist: ${open.map((x) => `${x.role} ${x.why}`).join(', ') || (special ? 'der Sonderfall' : 'nichts')}`,
      );
    const unsaid = open.find(({ role }) => {
      const label = this.def.roles.find((r) => r.id === role)?.label ?? role;
      return !lines.some((line) => line.includes(label));
    });
    if (unsaid)
      this.fail(
        'Übersicht nennt den Teil nicht',
        unsaid.role,
        `${unsaid.why}: ${lines.join(' | ')}`,
      );
    if (complete) this.count('finished');
    else if (open.length === 0) this.count('special case');
    return open;
  }

  // --- files, links, browser memory ----------------------------------------------------------------------

  /** „Zwischenstand speichern“; the questionnaire read back must be the same. */
  private save(): File {
    const text = packageText(buildPackage(this.q, this.world.form));
    const open = (map: Map<string, Set<string>>) =>
      new Map(
        [...map]
          .filter(([role]) => book.draftOf(this.q, role))
          .map(([role, ids]) => [role, new Set(ids)]),
      );
    const file: File = {
      questionnaire: this.q,
      text,
      at: this.now,
      confirmed: open(this.confirmed),
      answers: open(this.answers),
      seen: open(this.seen),
      jumped: new Set([...this.jumped, ...this.takenInto]),
      carries: this.carries,
    };
    this.files.push(file);
    this.say(`Zwischenstand gespeichert (Datei ${this.files.length})`);
    this.saved.add(canon(this.q));
    this.take(device.markSaved(this.session), 'Speichern');
    this.genuine(this.q, 'Speichern');
    return file;
  }

  /** A questionnaire nobody tampered with verifies without an error. */
  genuine(q: Questionnaire, what: string) {
    const verdict = verifyQuestionnaire(q, { registry: registryOf([this.world.form]) });
    const lines = findingLines(verdict);
    if (verdict.level === 'invalid')
      this.fail('Prüfung meldet Veränderung', 'verify', `${what}: ${lines.join(' | ')}`);
    this.read(lines, `Prüfung nach ${what}`);
  }

  /** The same questionnaire and drafts as before, whatever way it took. */
  private same(next: Questionnaire, before: Questionnaire, what: string) {
    if (canon(next) !== canon(before))
      this.fail('Speichern und Öffnen verändert', what, `${what}: der Fragebogen ist ein anderer`);
  }

  private opened(
    next: Session,
    file: Pick<File, 'confirmed' | 'answers' | 'seen' | 'jumped'>,
    what: string,
  ) {
    this.shown = undefined;
    this.change = undefined;
    this.session = next;
    this.answers = new Map([...file.answers].map(([role, ids]) => [role, new Set(ids)]));
    this.confirmed = new Map([...file.confirmed].map(([role, ids]) => [role, new Set(ids)]));
    for (const role of this.def.roles.map((r) => r.id)) {
      if (!book.draftOf(next.questionnaire, role)) this.signedAnswers(role);
      const kept = [...(next.acknowledged[role] ?? [])].sort();
      if (canon(kept) !== canon([...(file.confirmed.get(role) ?? [])].sort()))
        this.fail('Bestätigung verändert', role, `${what}: ${kept}`);
    }
    this.takenInto.forEach((role) => this.jumped.add(role));
    file.seen?.forEach((steps, role) => this.seen.set(role, new Set(steps)));
    if (file.jumped) {
      this.jumped.clear();
      file.jumped.forEach((role) => this.jumped.add(role));
    }
    for (const { id } of this.def.roles)
      if (book.draftOf(next.questionnaire, id)) this.fromElsewhere.add(id);
      else this.fromElsewhere.delete(id);
    this.emptied = new Map();
    this.emptiedBefore.clear();
    this.broughtIn = true;
    this.consistent(what);
  }

  private fromFile(file: File, what: string) {
    const { local, utc } = this.time();
    const arrival = { local, utc, source: 'file' as const, fileSha256: sha256Hex(file.text) };
    const opened = fromPackageText(file.text, registryOf(this.world.published), arrival, []);
    if (opened.kind !== 'session')
      return this.fail('Datei nicht lesbar', what, opened.message.text);
    if (opened.altered) this.fail('Prüfung meldet Veränderung', what, opened.message.text);
    this.read([opened.message.text], what);
    this.same(opened.session.questionnaire, file.questionnaire, what);
    this.refusedFirm = new Set();
    this.filling = undefined;
    this.carries = file.carries;
    this.saved.add(canon(file.questionnaire));
    this.opened(opened.session, file, what);
  }

  private load(d: Dice) {
    const file = d.one([...this.files].reverse());
    if (!file) return;
    this.say(`Datei ${this.files.indexOf(file) + 1} öffnen`);
    this.anotherVisit(d);
    this.fromFile(file, 'Datei öffnen');
  }

  /** „Als Link weitergeben“: opened elsewhere it is the same questionnaire. */
  private byLink(d: Dice) {
    const { q } = this;
    const made = transferFragment(q);
    let text = expandText(compactText(q));
    if (made.ok) {
      const parsed = parseTransferFragment(made.fragment);
      if (parsed?.ok !== true || parsed.kind !== 'open')
        return this.fail('Link nicht lesbar', 'link', 'Link zur Weitergabe');
      text = parsed.questionnaireText;
    }
    const decoded = decodeQuestionnaire(JSON.parse(text ?? 'null'));
    if (!decoded.ok) return this.fail('Link nicht lesbar', 'link', canon(decoded.issues));
    this.same(decoded.questionnaire, q, 'Link');
    this.say('Link zur Weitergabe geprüft');
    this.genuine(decoded.questionnaire, 'Link');
    // The one who gets the first part by link is asked for the part left.
    const { local, utc } = this.time();
    const next = device.sessionFromFile(
      { questionnaire: decoded.questionnaire, form: this.world.form, origin: 'published' },
      { local, utc, source: 'file' },
    );
    const role = device.roleToFillNext(next);
    if (role !== undefined && book.versions(q, role).length > 0)
      this.fail('Link öffnet falschen Teil', role, `${role} ist schon begonnen`);
    if (!made.ok || !d.chance(50)) return;
    this.say('   weiter auf dem anderen Gerät');
    const open = <T>(map: Map<string, Set<T>>) =>
      new Map([...map].filter(([r]) => book.draftOf(q, r)));
    this.saved.clear();
    this.savedSince = this.files.length;
    this.inLink = canon(q);
    this.brought = this.inLink;
    this.anotherVisit(d);
    this.refusedFirm = new Set();
    this.filling = undefined;
    this.opened(
      { ...next, onlyInLink: true },
      { confirmed: open(this.confirmed), answers: open(this.answers) },
      'Link öffnen',
    );
    // App `received`: straight into the part left, with nothing to keep yet.
    if (role === undefined || !this.open(role)) return;
    this.session = { ...this.session, dirty: false };
    this.inLink = canon(this.q);
  }

  /** The tab was closed: „Angefangener Fragebogen gefunden“, „Fortsetzen“. */
  private resume(d: Dice) {
    if (!this.session.dirty) return;
    const { form } = this.world;
    const record = resumeRecord({
      title: this.def.title,
      definitionHash: form.definitionHash,
      questionnaire: this.q,
      arrivals: this.session.arrivals,
      masterData: this.session.masterData,
      savedAt: new Date(this.now).toISOString(),
    });
    const read = readResume(JSON.stringify(record), new Date(this.now + MINUTE).toISOString());
    if (read.kind !== 'found') return this.fail('Merker nicht lesbar', read.kind, 'Fortsetzen');
    const text = resumePackageText(read.record, () => form.definition);
    const opened =
      text === undefined
        ? undefined
        : fromResumeText(text, registryOf(this.world.published), resumeArrivals(read.record));
    if (opened?.kind !== 'session') return this.fail('Merker nicht lesbar', 'text', 'Fortsetzen');
    this.say('Browser geschlossen, „Fortsetzen“');
    const { arrivals, masterData, questionnaire } = this.session;
    this.same(opened.session.questionnaire, questionnaire, 'Fortsetzen');
    if (canon(opened.session.arrivals) !== canon({ ...opened.session.arrivals, ...arrivals }))
      this.fail('Eingang falsch vermerkt', 'resume', 'Fortsetzen vergisst, wann Teile kamen');
    const kept = resumeMasterData(read.record);
    if (canon(kept ?? null) !== canon(masterData ?? null))
      this.fail('Stammdaten fehlen', 'resume', 'Fortsetzen vergisst den Stammdaten-Link');
    this.anotherVisit(d);
    // What App `continueResumed` asks the app for, and the book beside it.
    const joined =
      kept && joinedMasterData(kept.record, this.firm ?? {}, opened.session.questionnaire, form);
    this.filling =
      this.filling && book.joined(questionnaire, this.def, this.filling, this.firm ?? {});
    if (canon(joined) !== canon(this.filling))
      this.fail('Stammdaten fehlen', 'resume', `„Fortsetzen“ füllt aus ${canon(joined)}`);
    this.count('resumed');
    const next: Session = {
      ...opened.session,
      dirty: true,
      ...(kept && joined ? { masterData: { ...kept, record: joined } } : {}),
    };
    const emptied = this.emptied;
    const open = <T>(map: Map<string, Set<T>>) =>
      new Map([...map].filter(([role]) => book.draftOf(questionnaire, role)));
    this.opened(
      next,
      { confirmed: open(this.confirmed), answers: open(this.answers) },
      'Fortsetzen',
    );
    // What the person emptied stays empty: the memory keeps the link's fills.
    if (next.masterData) this.emptied = emptied;
    if (next.masterData === undefined) this.refusedFirm = new Set();
  }

  // --- answers from elsewhere ------------------------------------------------------------------------------

  /** The firm's bookmark link: read once at the start, like the app does. */
  private firmLink(d: Dice) {
    if (this.firm !== undefined || this.session.masterData || this.session.role !== undefined)
      return;
    this.firm = this.newLink(d);
  }

  /** A bookmark link as the link screen makes it, read back from the address. */
  private newLink(d: Dice): MasterData | undefined {
    const data: MasterData = {};
    const excluding = JSON.stringify(this.def.exclusions ?? []);
    for (const field of this.fields.values()) {
      const cases = field.masterDataCases?.map((c) => ({ key: c.key, options: c.options }));
      const single = book.singleKey(this.def, field);
      const own = field.masterData ?? single;
      const keys = own === undefined ? (cases ?? []) : [{ key: own }];
      for (const key of keys) {
        // Any other question seldom: a link names a few of them, not the whole form, and nobody makes
        // one for a case the form is not made for.
        if (d.chance(single === undefined ? 25 : excluding.includes(`"${field.id}"`) ? 100 : 88))
          continue;
        const asked: Asked = { definition: this.def, field, data: {}, today: this.today() };
        const allowed = 'options' in key ? key.options : undefined;
        for (const entry of goodEntries(asked, d)) {
          const value = normalizeFieldValue(field, entry.raw);
          if (!value.ok || value.value === null) continue;
          if (allowed && !allowed.includes(String(value.value)) && !d.chance(15)) continue;
          data[key.key] = linkValue(value.value);
          break;
        }
      }
    }
    if (Object.keys(data).length === 0) return undefined;
    const made = masterDataFragment(data, this.def.id);
    if (!made.ok) return undefined;
    const read = parseMasterDataFragment(made.fragment);
    if (!read.ok || read.data === undefined || canon(read.data) !== canon(data))
      return this.fail('Stammdaten-Link verändert', 'firm', `${canon(data)} → ${canon(read)}`);
    this.say(`Stammdaten-Link: ${canon(data)}`);
    return read.data;
  }

  /** Opened again without the link, with the same one, or with another (one key less, or all new). */
  private anotherVisit(d: Dice) {
    const again = d.int(10);
    if (again > 8) this.firm = undefined;
    else if (again > 6) this.firm = this.newLink(d);
    else if (this.firm && again > 2) {
      const [dropped, ...kept] = d.mixed(Object.entries(this.firm));
      this.firm = kept.length > 0 ? Object.fromEntries(kept) : undefined;
      this.say(`Stammdaten-Link ohne ${dropped?.[0] ?? ''}`);
    }
  }

  /** „Angaben aus einer anderen Datei übernehmen …“. */
  private takeOver(d: Dice) {
    if (this.session.role !== undefined) this.leave();
    if (!device.takeOverOffered(device.roleStates(this.session))) return;
    const donor = d.one(this.world.donors);
    if (!donor) return;
    // Often the station that decides for the others is done when the file is read in.
    const deciding = this.def.roles.find((r) =>
      [...this.fields.values()].some((f) => f.fromRole?.role === r.id),
    );
    if (deciding && Object.keys(this.q.parts).length === 0 && d.chance(50)) {
      if (this.open(deciding.id)) this.complete(d);
      if (this.session.role !== undefined) this.leave();
    }
    this.say(`Übernehmen aus ${donor.name}`);
    const before = this.q;
    const result = device.takeOver(this.session, { ...donor, altered: false });
    if (!result.ok) return this.fail('Übernahme abgelehnt', donor.name, result.message);
    result.lines.forEach((line) => this.say(`   ${line}`));
    for (const role of this.def.roles.map((r) => r.id)) {
      const draft = book.draftOf(result.session.questionnaire, role);
      if (draft && !book.draftOf(before, role)) {
        // A part nobody has to fill in would block the PDF (CLAUDE.md, taking answers over).
        const conditional = this.def.roles.find((r) => r.id === role)?.requiredIf !== undefined;
        if (conditional && book.needed(before, this.def, role) !== 'yes')
          this.fail('Teil ohne Bedarf begonnen', role, `Übernahme beginnt ${role}`);
        this.fresh(role);
        for (const id of Object.keys(draft.data)) {
          if (draft.preset?.[id] === undefined && (draft.data[id] ?? null) !== null)
            Walk.of(this.answers, role).add(id);
        }
      }
      if (draft) this.takenInto.add(role);
      const notices = result.session.acknowledged[role] ?? [];
      const confirmed = Walk.of(this.confirmed, role);
      notices.forEach((id) => confirmed.add(id));
      this.named(donor, result.session.questionnaire, before, role, result.lines);
    }
    if (result.applied > 0) this.count('taken over');
    this.take(result.session, 'Übernehmen', { takenOver: true, said: result.lines });
  }

  /** Every answer of the other file is here now, or a line says why not. */
  private named(
    donor: World['donors'][number],
    after: Questionnaire,
    before: Questionnaire,
    role: string,
    lines: readonly string[],
  ) {
    const source =
      book.sealedOf(donor.questionnaire, role) ?? book.draftOf(donor.questionnaire, role);
    if (!source) return;
    const label = this.def.roles.find((r) => r.id === role)?.label ?? role;
    const own = lines.filter((line) => line.startsWith(label));
    if (book.versions(before, role).length > 0 && !book.draftOf(before, role)) {
      if (own.length === 0)
        this.fail('Übernahme verschweigt', role, `Teil ${role} schon abgeschlossen`);
      return;
    }
    const target = book.draftOf(after, role);
    const shown = target
      ? book.visibleIds(this.def, role, book.opened(after, this.def, role))
      : new Set<string>();
    const theirs = new Map(
      donor.form.definition.sections.flatMap((s) => s.fields.map((f) => [f.id, f])),
    );
    this.rightValues(donor.questionnaire, theirs, source, after, before, role);
    for (const field of book.fieldsOf(this.def, role)) {
      const origin = theirs.get(field.id);
      const value = source.data[field.id] ?? null;
      if (value === null || source.preset?.[field.id] !== undefined) continue;
      if (origin?.role !== role || origin.type !== field.type) continue;
      // Left out on purpose (model.ts: `carryOver`, `onlyTaken`, a day proposed as today).
      if (field.carryOver === false || field.fromRole?.onlyTaken === true) continue;
      if (isToday(field)) {
        if (target && !book.draftOf(before, role) && field.id in target.data)
          this.fail('altes Datum der Unterschrift', field.id, `Übernahme: „${field.label}“`);
        continue;
      }
      if (book.carried(field, origin, value) === null) continue;
      const here = target?.data[field.id] ?? null;
      const refused = own.filter((l) => l.includes(`„${field.label}“ nicht übernommen`));
      if (refused.length > 0) {
        const twins = book.fieldsOf(this.def, role).filter((f) => f.label === field.label);
        const hidden = refused.some((l) => l.includes(TRANSITION_MESSAGES.fieldNotAvailable));
        if (hidden && twins.every((f) => shown.has(f.id)))
          this.fail(
            'falscher Ablehnungsgrund',
            `takeOver ${field.id}`,
            `„${field.label}“ nicht übernommen, weil angeblich nicht verfügbar; die Frage ist aber gestellt`,
          );
        continue;
      }
      const silent = here === null && !this.names(own, field.id);
      if (silent)
        this.fail(
          'Übernahme verschweigt',
          field.id,
          `„${field.label}“ fehlt, gesagt: ${own.join(' | ')}`,
        );
    }
  }

  /**
   * What stands in the part now is the person's own answer from before, what another role decides, a
   * preselection — or exactly the other file's answer, a month moved on where the form says so.
   */
  private rightValues(
    donor: Questionnaire,
    theirs: ReadonlyMap<string, FieldDefinition>,
    source: { data: Data; preset?: unknown },
    after: Questionnaire,
    before: Questionnaire,
    role: string,
  ) {
    const target = book.draftOf(after, role);
    if (!target) return;
    const was = book.draftOf(before, role);
    const answers = was ? Walk.of(this.answers, role) : new Set<string>();
    const answered = book.draftOf(donor, role)?.preset ?? {};
    for (const field of book.fieldsOf(this.def, role)) {
      const { id } = field;
      const here = target.data[id] ?? null;
      const old = was?.data[id] ?? null;
      const given = field.fromRole ? book.given(after, field) : null;
      const fixed = field.fromRole !== undefined && field.fromRole.changeable !== true;
      if (fixed && given !== null) continue;
      if (answers.has(id)) {
        // What another role decides or withdraws may change it, and `take` asks for the word on it.
        if (canon(here) !== canon(old) && (!field.fromRole || field.fromRole.changeable === true))
          this.fail('Übernahme ändert eine Angabe', id, `„${field.label}“ war ${canon(old)}`);
        continue;
      }
      if (target.preset?.[id] !== undefined || here === null) continue;
      const origin = theirs.get(id);
      const travels =
        origin?.role === role &&
        origin.type === field.type &&
        field.carryOver !== false &&
        !isToday(field) &&
        (book.sealedOf(donor, role) !== undefined || answered[id] === undefined);
      const wanted = travels ? book.carried(field, origin, source.data[id] ?? null) : null;
      if (canon(here) === canon(wanted)) continue;
      if (field.type === 'payrollTable' && book.sameButColumns(here, wanted)) continue;
      // Rows taken over answer the yes/no question that opens their table.
      const opens = book
        .fieldsOf(this.def, role)
        .some(
          (f) =>
            (f.type === 'repeatGroup' || f.type === 'payrollTable') &&
            canon(f.showIf) === canon({ field: id, equals: true }) &&
            (target.data[f.id] ?? null) !== null,
        );
      if (here === true && wanted === null && opens) continue;
      this.fail(
        'falsch übernommen',
        id,
        `„${field.label}“ ist ${canon(here)}, in der anderen Datei steht ${canon(source.data[id])}, also ${canon(wanted)}`,
      );
    }
  }

  // --- the Kanzlei -----------------------------------------------------------------------------------------

  /** A part is signed again from the same file on two devices, and both files reach the Kanzlei. */
  private fork(d: Dice) {
    if (this.session.role !== undefined) this.leave();
    const role = d.one(this.def.roles.filter((r) => book.sealedOf(this.q, r.id)))?.id;
    if (role !== undefined && this.competing(role, d)) this.kanzlei(d);
  }

  /** The part signed again from one file on two devices; undefined where that was not possible. */
  competing(role: string, d: Dice): [File, File] | undefined {
    if (book.draftOf(this.q, role)) return undefined;
    const common = this.save();
    const again = (times: number): File | undefined => {
      for (let i = 0; i < times; i++) {
        if (!this.begin('version', role) || !this.complete(d)) return undefined;
      }
      return this.save();
    };
    const one = again(1 + d.int(2));
    if (!one) return undefined;
    this.say('Dieselbe frühere Datei auf einem zweiten Gerät');
    this.fromFile(common, 'Datei öffnen');
    const two = again(1 + d.int(2));
    return two && [one, two];
  }

  /** A file the Kanzlei saved of what it merged. */
  kept(questionnaire: Questionnaire, carries?: Carried): File {
    const file: File = {
      questionnaire,
      text: packageText(buildPackage(questionnaire, this.world.form)),
      at: this.now,
      confirmed: new Map(),
      answers: new Map(),
      carries,
      result: carries !== undefined,
    };
    this.files.push(file);
    return file;
  }

  inboxOf(list: readonly { file: File; name: string }[]): Inbox {
    return list.reduce<Inbox>((inbox, { file, name }, i) => {
      const at = this.now + i * 1000;
      return addToInbox(inbox, {
        name,
        fileSha256: shaOf(file),
        questionnaire: file.questionnaire,
        form: this.world.form,
        origin: 'published',
        received: {
          local: new Date(at + 60 * MINUTE).toISOString().replace('Z', '+01:00'),
          utc: new Date(at).toISOString(),
          timeZone: 'Europe/Berlin',
        },
      }).inbox;
    }, EMPTY_INBOX);
  }

  /** The Kanzlei reads files of this questionnaire in, in any order, and merges them. */
  private kanzlei(d: Dice) {
    if (this.session.role !== undefined) this.leave();
    if (!this.saved.has(canon(this.q))) this.save();
    const last = this.files.at(-1);
    if (!last) return;
    const older = d.mixed(this.files.slice(0, -1)).slice(0, d.int(6));
    const files = d.mixed([...older, last]);
    this.say(`Kanzlei liest ${files.map((f) => this.files.indexOf(f) + 1).join(', ')}`);
    const inboxOf = (list: readonly File[]) =>
      this.inboxOf(list.map((f) => ({ file: f, name: `Datei ${this.files.indexOf(f) + 1}.pdf` })));
    const registry = registryOf([this.world.form]);
    let inbox = inboxOf(files);
    const first = mergeInbox(inbox, registry).groups;
    let [group] = first;
    if (!group || first.length > 1)
      return this.fail('Zusammenführen', 'groups', 'ein Fragebogen, mehrere Gruppen');
    const settled = new Map<string, { head: Version; versions: Map<string, Version> }>();
    const choices: { role: string; contentHash: string }[] = [];
    for (const role of this.def.roles.map((r) => r.id)) {
      const versions = this.versionsAmong(files, role);
      const { ask, holds, chosen } = this.expected(files, role, versions);
      const clash = group.conflicts.find((c) => c.role === role);
      const asked = clash?.candidates.map((c) => c.contentHash) ?? [];
      const code = ask.length > 1 ? 'versionConflict' : undefined;
      if (clash?.code !== code || canon([...asked].sort()) !== canon(code ? [...ask].sort() : []))
        return this.fail(
          code ? 'Fassungen verwechselt' : 'Konflikt ohne Grund',
          role,
          `${clash?.code ?? 'kein Konflikt'}, zur Wahl ${asked}; offen sind ${code ? ask : 'keine'}${chosen === undefined ? '' : ', eine Wahl liegt vor'}`,
        );
      const picked = code ? d.one(ask) : holds;
      const line = Walk.line(versions, picked ?? '').length;
      if (!code && chosen !== undefined && line < versions.size) this.count('choice still holds');
      if (code && picked !== undefined) {
        const decision = {
          kind: 'chooseVersion' as const,
          questionnaireId: this.q.questionnaireId,
          role,
          contentHash: picked,
        };
        inbox = decide(inbox, decision, group.sourceIds);
        this.say(`   ${role}: eine von ${ask.length} Fassungen gewählt`);
        this.count('version chosen');
      }
      const head = versions.get(picked ?? '');
      if (head) settled.set(role, { head, versions });
      const kept = code ? picked : chosen;
      if (kept !== undefined) choices.push({ role, contentHash: kept });
      const draft = files.some((f) => book.draftOf(f.questionnaire, role));
      if (draft && !group.notes.some((n) => n.code === 'draftIgnored' && n.role === role))
        return this.fail('Entwurf fehlt unbemerkt', role, 'kein Vermerk über den Entwurf');
    }
    [group] = mergeInbox(inbox, registry).groups;
    const merged = group?.questionnaire;
    if (settled.size === 0) return;
    if (!group || !merged)
      return this.fail('Zusammenführen', 'conflicts', canon(group?.conflicts.map((c) => c.code)));
    for (const [role, { head, versions }] of settled)
      this.rightVersions(group, merged, role, head, versions);
    this.count('merged');
    this.read(
      [...group.notes, ...group.gaps, ...group.conflicts].flatMap((n) => n.detail),
      'Zusammenführen',
    );
    this.read(
      group.contradictions.flatMap((c) => [c.message]),
      'Widersprüche',
    );
    const again =
      inbox.decisions.length > 0 ? undefined : mergeInbox(inboxOf([...files].reverse()), registry);
    if (again && canon(again.groups[0]?.questionnaire) !== canon(merged))
      this.fail('Reihenfolge entscheidet', 'merge', 'andere Reihenfolge, anderes Ergebnis');
    const done = withKanzleiReceipts(group, inbox, '0.1.0');
    if (!done || done.refused.length > 0)
      return this.fail('Eingangsvermerk', 'receipts', canon(done?.refused));
    this.genuine(done.questionnaire, 'Zusammenführen');
    const read = decodeQuestionnaire(JSON.parse(canon(done.questionnaire)));
    if (!read.ok) return this.fail('Datei nicht lesbar', 'merged', canon(read.issues));
    const carried =
      new Set(files.map(shaOf)).size > 1 || choices.length > 0 || files.some((f) => f.carries);
    const sources = new Set(files.flatMap((f) => [shaOf(f), ...(f.carries?.sources ?? [])]));
    const file = this.kept(done.questionnaire, carried ? { choices, sources } : undefined);
    this.readAgain(file, files, settled);
    for (const one of files) this.readAgain(file, [one], settled);
    if (!d.chance(35)) return;
    this.say('   weiter mit der Datei der Kanzlei');
    this.fromFile(file, 'Datei der Kanzlei');
  }

  /** The result read in once more beside files it was made from: nothing is asked or decided anew. */
  private readAgain(
    result: File,
    files: readonly File[],
    settled: ReadonlyMap<string, { head: Version }>,
  ) {
    const among = [result, ...files];
    const inbox = this.inboxOf(among.map((file, i) => ({ file, name: `Datei ${i}.pdf` })));
    const [group] = mergeInbox(inbox, registryOf([this.world.form])).groups;
    // An older merged file with another choice is among them: the rule then asks (`expected`), and as
    // long as one role is asked about, the group has no merged questionnaire to compare the others with.
    const contested = [...settled.keys()].filter((role) => {
      const made = among.flatMap((f) => (f.carries?.choices ?? []).filter((c) => c.role === role));
      return new Set(made.map((c) => c.contentHash)).size > 1;
    });
    for (const [role, { head }] of settled) {
      const { ask, holds } = this.expected(among, role, this.versionsAmong(among, role));
      const clash = group?.conflicts.find((c) => c.role === role);
      if (contested.includes(role)) {
        const asked = (clash?.candidates ?? []).map((c) => c.contentHash).sort();
        if (canon(asked) !== canon([...ask].sort()))
          this.fail('Fassungen verwechselt', role, `noch einmal gelesen: zur Wahl ${asked}`);
        this.count('choices contradict');
        continue;
      }
      if (holds !== head.hash) throw new Error(`the book forgets its own choice for ${role}`);
      const now = group?.questionnaire && book.sealedOf(group.questionnaire, role);
      if (clash || (contested.length === 0 && now?.seal?.contentHash !== head.hash))
        this.fail(
          'schon Entschiedenes wird wieder gefragt',
          role,
          `Ergebnis noch einmal gelesen: ${canon(group?.conflicts.map((c) => c.code))}`,
        );
    }
  }

  private versionsAmong(files: readonly File[], role: string): Map<string, Version> {
    const versions = new Map<string, Version>();
    for (const file of files) {
      for (const { seal, data } of book.versions(file.questionnaire, role)) {
        if (!seal) continue;
        const { version, supersedes, systemNote } = seal.payload;
        const known = versions.get(seal.contentHash) ?? {
          hash: seal.contentHash,
          number: version,
          supersedes,
          signed: systemNote.signedAtLocal,
          data,
          files: new Set<string>(),
        };
        known.files.add(shaOf(file));
        versions.set(seal.contentHash, known);
      }
    }
    return versions;
  }

  /** A version and all it builds on, the newest first. */
  private static line(versions: ReadonlyMap<string, Version>, from: string): Version[] {
    const line: Version[] = [];
    for (let v = versions.get(from); v; v = versions.get(v.supersedes ?? '')) line.push(v);
    return line;
  }

  /**
   * The merge rule by the book (CLAUDE.md, „Merge rule“): the newer version wins along one line;
   * competing ones are asked about — unless a file carries a choice between them. Such a choice
   * settles the versions of the files it was made among; one that arrives by another file reopens it,
   * and files that carry different choices hold none.
   */
  private expected(
    files: readonly File[],
    role: string,
    versions: ReadonlyMap<string, Version>,
  ): { ask: string[]; holds?: string | undefined; chosen?: string | undefined } {
    const followed = new Set([...versions.values()].map((v) => v.supersedes));
    const heads = [...versions.keys()].filter((hash) => !followed.has(hash));
    const made = files.flatMap((f) =>
      (f.carries?.choices ?? [])
        .filter((c) => c.role === role)
        .map((c) => [c.contentHash, f] as const),
    );
    const [chosen, ...others] = new Set(made.map(([hash]) => hash));
    if (chosen === undefined || others.length > 0 || !versions.has(chosen))
      return heads.length > 1 ? { ask: heads } : { ask: [], holds: heads[0] };
    const ends = heads.filter((h) => Walk.line(versions, h).some((v) => v.hash === chosen));
    if (ends.length > 1) return { ask: ends, chosen };
    const line = Walk.line(versions, ends[0] ?? '');
    const against = [...versions.values()].filter((v) => !line.includes(v));
    const known = new Set(made.flatMap(([, f]) => [...(f.carries?.sources ?? [])]));
    for (const f of files) {
      const { sources } = f.carries ?? {};
      if (f.result && sources && [...sources].every((sha) => known.has(sha))) known.add(shaOf(f));
    }
    if (against.some((v) => ![...v.files].some((sha) => known.has(sha))))
      return { ask: heads, chosen };
    return { ask: [], holds: ends[0], chosen };
  }

  /** The merged part is the line of the version that holds, and a note names every other one. */
  private rightVersions(
    group: MergeGroup,
    merged: Questionnaire,
    role: string,
    head: Version,
    versions: ReadonlyMap<string, Version>,
  ) {
    const line = Walk.line(versions, head.hash);
    const parts = book.versions(merged, role).map((p) => p.seal?.contentHash);
    if (canon([...parts].reverse()) !== canon(line.map((v) => v.hash)))
      this.fail('Fassungen verwechselt', role, `es gelten ${parts}, richtig ist ${head.hash}`);
    const name = (v: Version) => {
      const [year, month, day] = v.signed.slice(0, 10).split('-');
      return `Fassung ${v.number} vom ${day}.${month}.${year}, ${v.signed.slice(11, 16)} Uhr`;
    };
    const notes = group.notes.filter((n) => n.role === role);
    const noted = (code: string, ...texts: string[]) =>
      notes.some((n) => n.code === code && texts.every((text) => n.detail.includes(text)));
    const silent = (v: Version, why: string): never =>
      this.fail('Fassung fällt unbemerkt weg', role, `${name(v)} ${why}: ${canon(notes)}`);
    line.forEach((v, i) => {
      const older = line[i + 1];
      if (v.files.size > 1 && !noted('duplicateCollapsed', name(v), `aus ${v.files.size} Dateien`))
        silent(v, 'kam mehrfach');
      if (!older) return;
      const changed = book
        .fieldsOf(this.def, role)
        .filter(({ id }) => canon(v.data[id]) !== canon(older.data[id]))
        .map((f) => f.label);
      const what = notes.find(
        (n) =>
          n.code === 'newerVersionWins' && n.detail.includes(`${name(v)} ersetzt ${name(older)}`),
      );
      if (!what) return silent(older, 'ersetzt');
      const said = what.detail.at(-1) ?? '';
      const unnamed = changed.find((label) => !book.mentions(said, label));
      if (unnamed !== undefined || (changed.length === 0 && said !== 'keine Angabe geändert'))
        this.fail('Änderung nicht genannt', role, `geändert ${changed}, genannt: ${said}`);
    });
    const against = [...versions.values()].filter((v) => !line.includes(v));
    const missing = against.find((v) => !noted('versionChosen', `verworfen: ${name(v)}`));
    // A note names ten of them, then how many more.
    if (missing && against.length <= 10) silent(missing, 'verworfen');
    if (against.length > 0 && !noted('versionChosen', `gilt: ${name(head)}`))
      silent(head, 'gewählt');
    if (notes.some((n) => n.code === 'invalidExcluded'))
      this.fail('Prüfung meldet Veränderung', role, 'eine unveränderte Fassung gilt als verändert');
  }

  /** Another part of the same person or firm, begun as a questionnaire of its own. */
  finishedPart(role: string, d: Dice): File | undefined {
    for (let left = 4; left > 0; left--) {
      if (this.open(role) && this.complete(d)) return this.save();
      if (this.session.role !== undefined) this.leave();
    }
    return undefined;
  }
}

/** Newest version of the form with this id among `forms`. */
export const newestOf = (forms: readonly RegisteredForm[], id: string) =>
  forms
    .filter((f) => f.definition.id === id)
    .sort((a, b) => compareVersions(b.definition.version, a.definition.version))[0];

export interface Outcome {
  log: readonly string[];
  breach?: { rule: string; about: string; text: string };
}

export function walk(world: World, actions: readonly Action[]): Outcome & { walk: Walk } {
  const w = new Walk(world);
  for (const action of actions) {
    try {
      w.run(action);
    } catch (error) {
      if (error instanceof Breach) {
        const { rule, about, message } = error;
        return { walk: w, log: w.log, breach: { rule, about, text: message } };
      }
      const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
      return { walk: w, log: w.log, breach: { rule: 'Absturz', about: text.slice(0, 80), text } };
    }
  }
  return { walk: w, log: w.log };
}
