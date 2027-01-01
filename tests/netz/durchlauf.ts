// Everything the app does with a file somebody sends: opening it, every screen, the Kanzlei station,
// taking answers over, links, the browser memory and the logic of the PDF. Each step runs with a
// time limit that also stops an endless calculation, so a freeze costs the budget and not the run.
// The screens are the real ones, rendered as text: what a component computes while it renders is
// what would freeze or blank the page, because the app has no error boundary.
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { createElement, type ComponentProps, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InputTracker } from '../../src/io/environment';
import { calendarEntries, cycleDay, entryText } from '../../src/logic/calendar';
import { decodeDataLines, encodeDataLines, inflatePackage } from '../../src/logic/dataPages';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { derive, isRareCase, proposalLine } from '../../src/logic/derivations';
import {
  checkExportMapping,
  EMPLOYEE_MODES,
  mappingFor,
  parseExportMappings,
  type ExportMapping,
} from '../../src/logic/exportMapping';
import { parsePayrollFormat } from '../../src/logic/payrollFormat';
import { payrollImport, type PayrollEntries } from '../../src/logic/payrollImport';
import { fileNameFor } from '../../src/logic/fileNames';
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { fieldsById, roleLabel } from '../../src/logic/form';
import { printedValue } from '../../src/logic/display';
import { messageFor, pdfHead } from '../../src/logic/flowGuide';
import { sha256Hex } from '../../src/logic/hash';
import { checkHints, hintLine } from '../../src/logic/hints';
import {
  addToInbox,
  decide,
  EMPTY_INBOX,
  filesOfGroup,
  inboxRegistry,
  mergeInbox,
  removeFromInbox,
  typedForGroup,
  withdraw,
  withKanzleiReceipts,
  withTyped,
  type Inbox,
  type InboxFile,
} from '../../src/logic/kanzlei';
import {
  holdsOtherMasterData,
  offersTemplate,
  templateOf,
  joinedMasterData,
  linkDataFor,
  masterDataForRole,
  masterDataRolesText,
  unusableFieldKeys,
} from '../../src/logic/masterData';
import { canonicalize } from '../../src/logic/jcs';
import { answersBeside, buildLugImport } from '../../src/logic/lugImport';
import { linkDataOfRole } from '../../src/logic/masterDataFills';
import { fragmentOf, parseMasterDataFragment } from '../../src/logic/masterDataLink';
import type {
  FieldDefinition,
  FieldValue,
  FormDefinition,
  Questionnaire,
} from '../../src/logic/model';
import * as payroll from '../../src/logic/payrollDraft';
import { payrollSums, sumNotes } from '../../src/logic/payrollSums';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { cellField, isDayMark, readPayroll, supplementOf } from '../../src/logic/payrollTable';
import { printedNotices, shadedRoleLabels } from '../../src/logic/pdfContent';
import { signatureLayout } from '../../src/logic/provenance';
import { assembleQrPayloads, printOutOf, qrPayloads } from '../../src/logic/qrParts';
import { currentPart } from '../../src/logic/questionnaire';
import { blockerLine, completenessGaps, transmissionBlockers } from '../../src/logic/requirements';
import {
  readResume,
  resumeArrivals,
  resumeMasterData,
  resumePackageText,
  resumeRecord,
} from '../../src/logic/resume';
import {
  acknowledge,
  answer,
  deferEmptied,
  deferPage,
  dropDraft,
  dropDraftQuestion,
  editFromSummary,
  enterRole,
  fillMasterData,
  goTo,
  leaveEmpty,
  leaveRole,
  markSaved,
  nextStep,
  noticeFromSummary,
  passingWarnings,
  previousStep,
  quickAnswer,
  reopen,
  roleToFillNext,
  seal,
  skipToMissing,
  startNewVersion,
  startSession,
  stepsFor,
  summaryOf,
  takeOver,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import {
  lockedTransferLink,
  parseTransferFragment,
  transferFragmentsIn,
  transferFragment,
  transferOffer,
  transferPackageText,
  transferPlaintext,
  unlockedText,
} from '../../src/logic/transferLink';
import { findingLines, verifyQuestionnaire } from '../../src/logic/verify';
import { DoneScreen } from '../../src/ui/DoneScreen';
import type { BannerMessage } from '../../src/ui/common';
import { suggestionOptions } from '../../src/ui/fieldKinds';
import { FormView } from '../../src/ui/FormView';
import { filterOptions, optionsOf } from '../../src/logic/options';
import { InterviewScreen } from '../../src/ui/InterviewScreen';
import { KanzleiScreen } from '../../src/ui/KanzleiScreen';
import { LugExport } from '../../src/ui/LugExport';
import { PayrollImportCard } from '../../src/ui/PayrollImportCard';
import {
  fromPackageText,
  fromResumeText,
  fromTransferText,
  type OpenResult,
} from '../../src/ui/pdfActions';
import { RolesScreen } from '../../src/ui/RolesScreen';
import { SignatureScreen } from '../../src/ui/SignatureScreen';
import beispiel from '../fixtures/export/beispiel.json';
import { note, STROKES } from '../support/sample';
import type { Built, Crafted } from './praeparierteDateien';

/** The import refuses more (`MAX_PACKAGE_BYTES` of dataPages.ts). */
export const IMPORT_LIMIT = 2_000_000;
/**
 * How long the page may stand still for one step; measured by the coverage run, everything takes
 * several times as long.
 */
export const BUDGET_MS = process.env.npm_lifecycle_event === 'test:coverage' ? 10_000 : 2_000;
/**
 * A page of more text than this stops answering however quickly it was put together: measured in
 * Chromium (2026-12-25), 25 million characters of a table took 7.4 s to lay out, 5 million about 1 s.
 */
const MAX_TEXT = 5_000_000;
/** A message is read by a person; the import names a few details of each kind. */
const MAX_MESSAGE = 20_000;

export interface Problem {
  step: string;
  what: string;
}

/**
 * What went wrong in one file, and how long each step took: verbundeneTeile.ts compares the times to
 * find work that grows where two parts act on each other.
 */
export class Watch {
  readonly problems: Problem[] = [];
  readonly times: { step: string; ms: number }[] = [];

  private readonly frozen = new Set<string>();

  private readonly budget: number;

  constructor(budget: number = BUDGET_MS) {
    this.budget = Math.round(budget);
  }

  /**
   * Runs a step; a crash or a freeze is a problem, and the result is then undefined. One over the
   * limit whose time went to other programs has a second try with more patience, and then its own
   * time counts: a busy machine is no freeze. What froze once is not run again for this file, and
   * after three such steps the rest is left out: the file froze the app.
   */
  run<T>(step: string, work: () => T, patience = 1): T | undefined {
    if (this.frozen.has(step) || this.frozen.size === 3) return undefined;
    const started = performance.now();
    const used = process.cpuUsage();
    const ownTime = () => {
      const { user, system } = process.cpuUsage(used);
      return (user + system) / 1000;
    };
    const froze = () => {
      this.frozen.add(step);
      this.problems.push({ step, what: `longer than ${this.budget} ms` });
      return undefined;
    };
    try {
      const result = limited(work, this.budget * patience);
      return patience > 1 && ownTime() > this.budget * 1.1 ? froze() : result;
    } catch (error) {
      const { code, message } = error as { code?: string; message?: string };
      if (code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
        const what = `throws: ${(message ?? String(error)).slice(0, 200)}`;
        this.problems.push({ step, what });
        return undefined;
      }
      if (patience === 1 && ownTime() < this.budget * 0.9) return this.run(step, work, 3);
      return froze();
    } finally {
      this.times.push({ step, ms: performance.now() - started });
    }
  }

  /** The longest time each step took. */
  slowest(): Map<string, number> {
    const longest = new Map<string, number>();
    for (const { step, ms } of this.times) longest.set(step, Math.max(ms, longest.get(step) ?? 0));
    return longest;
  }

  /** What the app says about a file: some words, and not a flood of them. */
  message(step: string, { text, detail = [] }: BannerMessage): void {
    const said = [text, ...detail].join('\n');
    if (text.trim() === '') this.problems.push({ step, what: 'a message without words' });
    if (said.length > MAX_MESSAGE) {
      this.problems.push({ step, what: `a message of ${said.length} characters` });
    }
  }

  /** The result of a step that must not be refused: a refusal would leave the rest untested. */
  done(step: string, work: () => SessionResult): Session | undefined {
    const result = this.run(step, work);
    if (result?.ok === false) {
      this.problems.push({ step, what: `is refused: ${result.message.slice(0, 200)}` });
    }
    return result?.ok === true ? result.session : undefined;
  }

  /** A screen of the app with these properties. */
  screen<P extends object>(step: string, component: FunctionComponent<P>, props: P): void {
    const html = this.run(step, () => renderToStaticMarkup(createElement(component, props)));
    if (html !== undefined && html.length > MAX_TEXT) {
      this.problems.push({ step, what: `a page of ${html.length} characters` });
    }
  }
}

const slot = globalThis as unknown as { __netz?: () => unknown };
const call = new Script('globalThis.__netz()');
/** Synchronous code with a limit: the engine stops it wherever it stands. */
function limited<T>(work: () => T, timeout: number): T {
  slot.__netz = work;
  try {
    return call.runInThisContext({ timeout }) as T;
  } finally {
    delete slot.__netz;
  }
}

const nothing = () => undefined;
const NOW = { local: '2026-11-05T10:00:00.000+01:00', utc: '2026-11-05T09:00:00.000Z' };
export const ARRIVAL = { ...NOW, source: 'file' as const, fileSha256: 'e'.repeat(64) };
const RECEIVED = { ...NOW, timeZone: 'Europe/Berlin' };
export const NO_FORMS = registryOf([]);
const ADDRESS = 'https://fragebogen.invalid/';
const SEALING = {
  nonce: '00112233445566778899aabbccddeeff',
  systemNote: note(NOW.local, NOW.utc),
  signature: { method: 'drawn' as const, strokes: STROKES },
  now: NOW,
};

const mappings = parseExportMappings(beispiel);
if (!mappings.ok) throw new Error(JSON.stringify(mappings.issues));
const MAPPINGS = mappings.mappings;

const inboxFile = (
  name: string,
  questionnaire: Questionnaire,
  form: RegisteredForm,
): InboxFile => ({
  name,
  fileSha256: sha256Hex(name),
  questionnaire,
  form,
  origin: 'embedded',
  received: RECEIVED,
});

/** What the app does with the file, its message judged; `Datei öffnen` as `openAnyFile` does it. */
export function readFile(watch: Watch, text: string): OpenResult | undefined {
  const result = watch.run('Datei öffnen', () => fromPackageText(text, NO_FORMS, ARRIVAL, []));
  if (result) watch.message('Datei öffnen', result.message);
  return result;
}

/** The session of a file the app must read. */
export function opened(
  watch: Watch,
  form: RegisteredForm,
  questionnaire: Questionnaire,
): Session | undefined {
  const result = readFile(watch, packageText(buildPackage(questionnaire, form)));
  if (result?.kind === 'error') {
    // A net that is refused at the door finds nothing: the generator is at fault then.
    watch.problems.push({
      step: 'Datei öffnen',
      what: `the crafted file is refused: ${[result.message.text, ...(result.message.detail ?? [])].join(' | ').slice(0, 400)}`,
    });
  }
  return result?.kind === 'session' ? result.session : undefined;
}

/** The overview, the done screen and the form as a whole. */
export function overview(watch: Watch, session: Session, role: string): void {
  const { questionnaire, form } = session;
  const transfer = watch.run('Link anbieten', () => transferOffer(questionnaire, form, ADDRESS));
  if (!transfer) return;
  const shared = {
    session,
    onSaveInterim: nothing,
    onPdf: nothing,
    pdfBusy: false,
    madePdf: undefined,
    onProtectionChosen: nothing,
    transfer,
    onLinkCopied: nothing,
  };
  watch.screen('Übersicht', RolesScreen, {
    ...shared,
    onEnter: nothing,
    onNewVersion: nothing,
    onReopen: nothing,
    onDiscardDraft: nothing,
    onTakeOver: nothing,
    takingOver: false,
    onClose: nothing,
    onDiscard: nothing,
  } as unknown as ComponentProps<typeof RolesScreen>);
  watch.screen('Teil abgeschlossen', DoneScreen, {
    ...shared,
    role,
    onOverview: nothing,
  } as unknown as ComponentProps<typeof DoneScreen>);
  watch.screen('Formularansicht', FormView, { questionnaire, definition: form.definition });
  watch.run('nächste Rolle', () => roleToFillNext(session));
  watch.run('Text für die Nachricht', () =>
    (['next', 'forward', 'recipient'] as const).map((as) =>
      messageFor(
        form.definition,
        { label: roleLabel(form.definition, role), as },
        ADDRESS,
        true,
        true,
      ),
    ),
  );
  for (const { id } of form.definition.roles) {
    watch.run('Entwurf verwerfen', () => {
      dropDraftQuestion(session, id);
      dropDraft(session, id);
    });
  }
}

/** What `writeQuestionnairePdf` asks the logic for, and the data pages and QR codes both ways. */
export function pdfLogic(watch: Watch, session: Session): void {
  const { questionnaire, form } = session;
  const { definition } = form;
  watch.run('PDF: lesbarer Teil', () => [
    signatureLayout(questionnaire, definition),
    printedNotices(definition, questionnaire),
    shadedRoleLabels(definition, questionnaire),
    completenessGaps(questionnaire, form).map(blockerLine),
    transmissionBlockers(questionnaire, form).map(blockerLine),
    fileNameFor(definition.id, questionnaire.questionnaireId, 'complete'),
    pdfHead(questionnaire, form, completenessGaps(questionnaire, form), ADDRESS),
    [...fieldsById(definition).values()].map((field) =>
      printedValue(field, currentPart(questionnaire, field.role)?.data[field.id]),
    ),
  ]);
  watch.run('PDF: Prüfblatt', () => [
    findingLines(verifyQuestionnaire(questionnaire, { registry: registryOf([form]) })),
    checkHints(questionnaire, definition).map(hintLine),
    derive(questionnaire, definition).map(proposalLine),
    isRareCase(questionnaire, definition, derive(questionnaire, definition)),
  ]);
  const lines = watch.run('PDF: Datenseiten', () =>
    encodeDataLines(packageText(buildPackage(questionnaire, form)), questionnaire.questionnaireId),
  );
  if (!lines) return;
  watch.run('PDF: QR-Codes', () => {
    const codes = qrPayloads(lines.compressed, questionnaire.questionnaireId, lines.sha256);
    codes.forEach((code) => printOutOf(code));
    return assembleQrPayloads([...codes, ...codes]);
  });
  watch.run('PDF zurücklesen', () => {
    decodeDataLines([...lines.header, ...lines.lines]);
    inflatePackage(lines.compressed, { sha256Prefix: lines.sha256.slice(0, 16) });
  });
}

/** The browser memory, a link both ways and the entries of a bookmark link. */
export function memoryAndLinks(watch: Watch, session: Session, file: Crafted): void {
  const { questionnaire, form } = session;
  const record = watch.run('im Browser merken', () =>
    JSON.stringify(
      resumeRecord({
        title: form.definition.title,
        definitionHash: form.definitionHash,
        questionnaire,
        definition: form.definition,
        arrivals: session.arrivals,
        masterData: { record: file.master, fills: {} },
        savedAt: NOW.utc,
      }),
    ),
  );
  const read = watch.run('Gemerktes finden', () => readResume(record ?? '', NOW.utc));
  if (read?.kind === 'found') {
    const kept = watch.run('Gemerktes fortsetzen', () => {
      const text = resumePackageText(read.record, (hash) =>
        hash === form.definitionHash ? form.definition : undefined,
      );
      resumeMasterData(read.record);
      return fromResumeText(text ?? '', NO_FORMS, resumeArrivals(read.record));
    });
    if (kept) watch.message('Gemerktes fortsetzen', kept.message);
  } else if (read) {
    watch.problems.push({ step: 'Gemerktes finden', what: `answers "${read.kind}"` });
  }
  // The app opens a link of any length: only the one it makes itself is short.
  watch.run('Link erstellen und lesen', () => {
    const made = transferFragment(questionnaire);
    const long = canonicalize(questionnaire.parts);
    const fragment = made.ok ? made.fragment : `#weitergabe=3&pruef=x&daten=${long}`;
    lockedTransferLink(fragment);
    transferFragmentsIn(`${long}\n${ADDRESS}${fragment}\n${long}`).map(parseTransferFragment);
    parseMasterDataFragment(
      fragmentOf(`${ADDRESS}#stammdaten=1&firma=${encodeURIComponent(long)}`),
    );
  });
  // „Als Link speichern“: the part that goes on and what the bookmark link still fills in it.
  const goesOn = watch.run('Link zum Weitermachen', () => {
    const data = linkDataOfRole({ record: file.master, fills: {} }, form.definition, file.open);
    const on = { role: file.open, ...(data === undefined ? {} : { masterData: data }) };
    transferOffer(questionnaire, form, ADDRESS, false, on);
    return on;
  });
  watch.run('gespeicherten Link öffnen', () => {
    const saved = unlockedText(transferPlaintext(questionnaire, goesOn));
    const text = saved.ok ? saved.questionnaireText : '';
    return fromTransferText(text, registryOf([form]), 'Aus einem Link.');
  });
  watch.run('geschützter Link', () => unlockedText(transferPlaintext(questionnaire)));
  const carried = registryOf([form]);
  const text = JSON.stringify(questionnaire);
  watch.run('Link öffnen', () => {
    transferPackageText(text, (hash) => carried.byHash(hash)?.definition);
    return fromTransferText(text, carried, 'Aus einem Link.');
  });
  watch.run('Stammdaten vergleichen', () => {
    holdsOtherMasterData(questionnaire, form, file.master);
    offersTemplate(questionnaire, form.definition, file.open);
    templateOf(questionnaire, form.definition, form.definition, file.master);
    joinedMasterData({}, file.master, questionnaire, form);
    masterDataRolesText(form.definition, file.master);
    masterDataForRole(form.definition, file.open, file.master);
    linkDataFor({ data: file.master, form: 'anderes' }, form.definition.id);
    unusableFieldKeys(form.definition, file.master);
  });
}

/** The open draft: every kind of step, the summary, signing, and the steps between. */
export function interview(watch: Watch, session: Session, file: Crafted): void {
  const role = file.open;
  const entered = watch.done(`Rolle ${role} öffnen`, () => enterRole(session, role));
  if (!entered) return;
  const filled = watch.run('Stammdaten eintragen', () => fillMasterData(entered, file.master));
  const at = filled?.ok ? filled.session : entered;
  const { definition } = at.form;
  const steps = watch.run('Schritte', () => stepsFor(at)) ?? [];
  const fields = fieldsById(definition);
  const answers = currentPart(at.questionnaire, role)?.data ?? {};
  // Of every kind of field the first step, the last one, the largest field and the largest answer;
  // of tables every page of the largest ones.
  const kinds = new Map<string, { key: string; field: number; answer: number }[]>();
  for (const step of steps) {
    const field = step.kind === 'question' ? fields.get(step.fieldId) : undefined;
    const kind = field
      ? `${field.type}${field.multiline ? ', mehrzeilig' : ''}${field.suggestionsFrom || field.optionsFrom ? ' mit Liste' : ''}`
      : step.kind;
    const found = kinds.get(kind) ?? [];
    kinds.set(kind, found);
    found.push({
      key: step.key,
      field: field ? JSON.stringify(field).length : 0,
      answer: field ? JSON.stringify(answers[field.id] ?? null).length : 0,
    });
  }
  const shown = new Map<string, string>();
  const show = (name: string, step: { key: string } | undefined) => {
    if (step && ![...shown.values()].includes(step.key)) shown.set(name, step.key);
  };
  for (const [kind, found] of kinds) {
    const byAnswer = [...found].sort((x, y) => y.answer - x.answer);
    show(kind, found[0]);
    show(`${kind}, letzter`, found.at(-1));
    show(`${kind}, größter`, [...found].sort((x, y) => y.field - x.field)[0]);
    show(`${kind}, längste Antwort`, byAnswer[0]);
    if (kind !== 'repeatGroup') continue;
    byAnswer.slice(0, 12).forEach((step, i) => show(`${kind} ${i + 1}`, step));
  }
  for (const [kind, key] of shown) {
    const standing = goTo(at, key);
    watch.screen(`Schritt ${kind}`, InterviewScreen, {
      session: standing,
      forms: [at.form],
      onSession: nothing,
      onBanner: nothing,
      onTyped: nothing,
      onSign: nothing,
      onPause: nothing,
      onSaveInterim: nothing,
      onDiscard: nothing,
    } as unknown as ComponentProps<typeof InterviewScreen>);
    watch.run(`weiter und zurück bei ${kind}`, () => {
      nextStep(standing);
      previousStep(standing);
      skipToMissing(standing);
    });
  }
  // What the buttons of each step do with its answer: a table checks every row.
  const asked = steps.flatMap((step) =>
    step.kind === 'question' && [...shown.values()].includes(step.key) ? [step.fieldId] : [],
  );
  for (const id of new Set(asked)) {
    watch.run('Antwort eintragen', () => {
      const taken = answer(at, id, answers[id] ?? null);
      if (!taken.ok && taken.message.trim() === '') throw new Error('refused without a word');
    });
    watch.run('Antwort ändern', () => {
      const editing = answer(editFromSummary(at, id), id, 'x');
      if (editing.ok) nextStep(editing.session);
    });
    watch.run('Weiter an einer Vorbelegung', () => passingWarnings(at, id));
  }
  // These do not look at the answer: one of an ordinary question and the last one say it all.
  for (const id of new Set([asked[0], asked.at(-1)])) {
    if (id === undefined) continue;
    watch.run('Schnellantwort', () => quickAnswer(at, id, null));
    watch.run('leer lassen', () => leaveEmpty(at, id));
    watch.run('vorerst überspringen', () => deferEmptied(at, id));
    watch.run('Seite überspringen', () =>
      deferPage(at, { id: 'seite', title: 'Seite', fields: asked }),
    );
  }
  // Only an opened list is filled; a table has one per column.
  watch.run('Suchliste öffnen', () => {
    const context = { definition, data: answers };
    for (const id of new Set(asked)) {
      const field = fields.get(id);
      for (const one of field ? [field, ...(field.columns ?? []).slice(0, 5)] : []) {
        filterOptions([...suggestionOptions(one, context), ...optionsOf(one)], 'a 1');
      }
    }
  });
  const calendars = [...fields.values()].filter((f) => f.type === 'calendar' && f.role === role);
  watch.run('Kalendertag antippen', () => {
    const data = currentPart(at.questionnaire, role)?.data;
    for (const calendar of calendars.slice(0, 5)) {
      const entries = calendarEntries(data?.[calendar.id]);
      cycleDay(entries, '2026-11-03', calendar.options ?? []).map(entryText);
    }
  });
  const payrolls = [...fields.values()].filter((f) => f.type === 'payrollTable' && f.role === role);
  for (const table of payrolls.slice(0, 5)) {
    payrollWork(watch, table, answers[table.id] ?? null);
  }
  const summary = watch.run('Zusammenfassung', () => summaryOf(at));
  const confirmed = watch.run('Hinweise bestätigen', () =>
    (summary?.missingNotices ?? []).slice(0, 3).reduce((s, id) => {
      noticeFromSummary(s, id);
      return acknowledge(s, id, true);
    }, at),
  );
  watch.screen('Unterschreiben', SignatureScreen, {
    session: at,
    tracker: new InputTracker(),
    onSealed: nothing,
    onBack: nothing,
  } as unknown as ComponentProps<typeof SignatureScreen>);
  watch.run('Abschließen', () => seal(confirmed ?? at, SEALING));
  watch.run('Unterbrechen', () => markSaved(leaveRole(at)));
}

/** Changing a sealed part, and answers taken over from this file and into it. */
export function afterwards(watch: Watch, session: Session): void {
  const { questionnaire, form } = session;
  for (const { id } of form.definition.roles) {
    watch.run('neue Fassung', () => startNewVersion(session, id));
    watch.run('Abschluss zurücknehmen', () => reopen(session, id));
  }
  const source = { questionnaire, form, altered: false };
  watch.run('Angaben aus dieser Datei übernehmen', () => {
    const fresh = startSession(form, 'aaaaaaaa-5d4a-4b6f-9a1c-2e7d8f9a0b1c');
    return takeOver(fresh, source);
  });
}

/** The station of the Kanzlei with the file, another newest version of it and another one. */
export function kanzlei(watch: Watch, built: Omit<Built, 'draft'>): void {
  const { form } = built;
  const files = [
    inboxFile('erste.pdf', built.sealed, form),
    inboxFile('zweite.pdf', built.twin, form),
    inboxFile('andere.pdf', built.other, form),
  ];
  const inbox = files.reduce<Inbox>((box, file) => addToInbox(box, file).inbox, EMPTY_INBOX);
  const show = (step: string, shown: Inbox) =>
    watch.screen(step, KanzleiScreen, {
      registry: NO_FORMS,
      initialInbox: shown,
      onFilled: nothing,
      onLinkTyped: nothing,
      onBack: nothing,
    } as unknown as ComponentProps<typeof KanzleiScreen>);
  show('Kanzlei: Eingang', inbox);
  watch.run('Kanzlei: Datei entfernen', () => removeFromInbox(inbox, files[0]?.fileSha256 ?? ''));
  const chosen = currentPart(built.twin, 'person')?.seal?.contentHash;
  const decided = watch.run('Kanzlei: Entscheidungen', () => {
    const { groups } = mergeInbox(inbox, NO_FORMS);
    const group = groups.flatMap((g) => g.sourceIds);
    const first = chosen
      ? decide(
          inbox,
          {
            kind: 'chooseVersion',
            questionnaireId: built.sealed.questionnaireId,
            role: 'person',
            contentHash: chosen,
          },
          group,
        )
      : inbox;
    return decide(
      first,
      {
        kind: 'link',
        questionnaireIds: [built.sealed.questionnaireId, built.other.questionnaireId],
      },
      group,
    );
  });
  if (!decided) return;
  show('Kanzlei: entschieden', decided);
  // „Formular ansehen“ and the hand-over of the first group put together.
  const group = watch
    .run('Kanzlei: Zusammenführen', () => mergeInbox(decided, NO_FORMS))
    ?.groups.find((g) => g.questionnaire);
  if (group?.questionnaire) {
    watch.screen('Kanzlei: Formular ansehen', FormView, {
      questionnaire: group.questionnaire,
      definition: form.definition,
    });
    handOver(watch, group.questionnaire, form);
  }
  watch.run('Kanzlei: Empfangsvermerke', () => {
    for (const group of mergeInbox(decided, NO_FORMS).groups) {
      filesOfGroup(group, decided);
      typedForGroup(withTyped({}, group, 'x'), group);
      withKanzleiReceipts(group, decided, '0.1.0');
    }
  });
  watch.run('Kanzlei: Entscheidung zurücknehmen', () => {
    for (const decision of decided.decisions) withdraw(decided, decision);
    inboxRegistry(NO_FORMS, decided);
  });
}

/**
 * The hand-over to the payroll program: the fixture mapping for the real form it knows, for the
 * crafted one a mapping that writes its answers in every way there is.
 */
const craftedMapping = ({ definition }: RegisteredForm): ExportMapping => {
  const derivations = (definition.derivations ?? []).slice(0, 5).map(({ id }) => id);
  const parsed = parseExportMappings([
    {
      format: 'fragebogen.export',
      version: 1,
      target: 'LuG',
      title: 'Netz',
      form: definition.id,
      importVersion: '1.0',
      special: beispiel[0]?.special,
      inputs: [
        {
          id: 'frei',
          label: 'Frei',
          options: [{ value: '1', label: 'Eins' }],
          context: ['pText', 'pTabelle'],
          defaultFrom: { field: 'pText' },
        },
        { id: 'zahl', label: 'Zahl', digits: [1, 4], default: '7' },
      ],
      employee: {
        number: { field: 'pZahl' },
        name: { field: 'pText' },
        firstName: { field: 'agText' },
        start: { field: 'pDatum', format: 'date' },
        firstMonth: { field: 'pMonat', format: 'month' },
      },
      records: [
        {
          mask: 'Netz|Texte',
          fields: [
            { name: 'Text', values: [{ field: 'pText', note: 'prüfen' }] },
            { name: 'Kurz', values: [{ field: 'pNotiz', maxLength: 30 }] },
            { name: 'Teil', values: [{ field: 'pText', slice: [0, 5] }] },
            { name: 'Zusammen(a;b)', values: [{ field: 'kzText' }, { input: 'frei' }] },
            { name: 'Erste', values: [{ first: [{ field: 'pKopie' }, { input: 'zahl' }] }] },
          ],
        },
        {
          mask: 'Netz|Werte',
          when: { field: 'pJa', equals: true },
          fields: [
            { name: 'Wahl', values: [{ field: 'pWahl', map: { a: 'A' } }] },
            { name: 'Ja', values: [{ field: 'pJa', format: 'jn' }] },
            { name: 'Geld', values: [{ field: 'pGeld', format: 'decimal' }] },
            { name: 'Summe', values: [{ sum: ['pZahl', 'pGeld'] }] },
            { name: 'IBAN', values: [{ field: 'pIban' }] },
            { name: 'Lohnart', values: [{ blank: true }] },
          ],
        },
        ...derivations.map((derivation) => ({
          mask: `Netz|${derivation}`,
          fields: [{ name: 'Vorschlag', values: [{ derivation }] }],
        })),
      ],
    },
  ]);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.mappings[0] as ExportMapping;
};

export const mappingsOf = (form: RegisteredForm): ExportMapping[] =>
  form.definition.id === 'netz'
    ? [craftedMapping(form)]
    : MAPPINGS.filter((mapping) => mappingFor(mapping, form.definition));

const monthFormat = parsePayrollFormat(
  JSON.parse(
    readFileSync(new URL('../fixtures/export/monatswerte.json', import.meta.url), 'utf8'),
  ) as unknown,
);
if (!monthFormat.ok) throw new Error(JSON.stringify(monthFormat.issues));
const MONTH_FORMAT = monthFormat.format;

/** The values of a month as a file, before and after the Kanzlei typed every missing number. */
function handOverMonth(watch: Watch, questionnaire: Questionnaire, definition: FormDefinition) {
  const fields = definition.sections.flatMap((section) => section.fields);
  if (!fields.some(({ type }) => type === 'payrollTable')) return;
  const made = (entries: PayrollEntries) =>
    watch.run('Monatswerte: Datei', () =>
      payrollImport(questionnaire, definition, MONTH_FORMAT, entries),
    );
  const open = made({ advisor: '', numbers: {} });
  const numbers = Object.fromEntries((open?.numbers ?? []).map(({ key }, i) => [key, `${i + 1}`]));
  const full = made({ advisor: '1234', client: '1', numbers });
  for (const { text = '' } of full?.files ?? []) {
    const wrong = text
      .split('\r\n')
      .slice(1, -1)
      .find((line) => !/^\d+(;(\d+(,\d\d)?|UR|KR)?){8}$/.test(line));
    if (wrong !== undefined)
      watch.problems.push({ step: 'Monatswerte: Datei', what: `a line „${wrong.slice(0, 99)}“` });
  }
  const said = JSON.stringify([open?.left, open?.notes, open?.blocking, full?.blocking]).length;
  if (said > MAX_TEXT)
    watch.problems.push({ step: 'Monatswerte: Datei', what: `messages of ${said} characters` });
  watch.screen('Monatswerte: Karte', PayrollImportCard, {
    questionnaire,
    definition,
    format: MONTH_FORMAT,
    advisor: '1234',
    onAdvisor: nothing,
    entries: undefined,
    onEntries: nothing,
  } as unknown as ComponentProps<typeof PayrollImportCard>);
}

export function handOver(watch: Watch, questionnaire: Questionnaire, form: RegisteredForm): void {
  const { definition } = form;
  handOverMonth(watch, questionnaire, definition);
  for (const mapping of mappingsOf(form)) {
    const unfit = checkExportMapping(mapping, definition);
    if (unfit.length > 0) throw new Error(`the mapping does not fit: ${JSON.stringify(unfit)}`);
    for (const mode of EMPLOYEE_MODES) {
      const inputs =
        mode === 'neu' ? {} : Object.fromEntries((mapping.inputs ?? []).map(({ id }) => [id, '1']));
      const beside = watch.run(`Eingaben der Übergabe: ${mode}`, () =>
        answersBeside(questionnaire, definition, mapping),
      );
      const typed = Object.fromEntries(
        Object.entries(inputs).map(([id, text]) => [id, { text, beside: beside?.[id] ?? '' }]),
      );
      const entries = { mandant: '1', employeeNumber: '1', mode, inputs: typed };
      watch.screen(`Übergabe an die Lohnabrechnung: ${mode}`, LugExport, {
        questionnaire,
        definition,
        mapping,
        entries,
        onEntries: nothing,
      } as unknown as ComponentProps<typeof LugExport>);
      const written = watch.run(`Importdatei: ${mode}`, () =>
        buildLugImport(questionnaire, definition, mapping, {
          mandantennummer: '1',
          mitarbeiternummer: '1',
          mode,
          inputs,
        }),
      );
      if (!written) continue;
      const lines = [...written.problems, ...written.notes, ...written.checks];
      const said = JSON.stringify(lines).length;
      if (said > MAX_TEXT) {
        const step = `Importdatei: ${mode}`;
        watch.problems.push({ step, what: `messages of ${said} characters` });
      }
    }
  }
}

/** Everything above for one file. */
export function everything(watch: Watch, built: Built, file: Crafted): void {
  const session = opened(watch, built.form, built.sealed);
  if (session) {
    overview(watch, session, file.open);
    pdfLogic(watch, session);
    memoryAndLinks(watch, session, file);
    afterwards(watch, session);
    kanzlei(watch, built);
    handOver(watch, session.questionnaire, built.form);
  }
  const open = opened(watch, built.form, built.draft);
  if (open) interview(watch, open, file);
}

/** What the payroll table and its calendar page do with the first and the fullest person of a file. */
function payrollWork(watch: Watch, field: FieldDefinition, value: FieldValue): void {
  const table = watch.run('Lohntabelle lesen', () => readPayroll(value));
  if (!table) return;
  watch.run('Lohntabelle: Summen', () => sumNotes(payrollSums(table)));
  const draft = watch.run('Lohntabelle bearbeiten', () => {
    const own = payroll.addRow(payroll.draftOf(table));
    const { columns, id } = payroll.addColumn(own.columns, 'betrag');
    const wider = { ...own, columns };
    wider.rows.forEach((row) => payroll.hasTypedValue(row));
    payroll.columnInUse(wider, id);
    payroll.holdsLastMonth(wider, id);
    payroll.rawOf(payroll.lateValuesOnly(payroll.removeColumn(wider, id), own.rows));
    payroll.draftCells(columns).forEach(({ target }) => cellField(target));
    supplementOf(table, readPayroll(null));
    return wider;
  });
  if (!draft) return;
  const { columns, rows } = draft;
  const fullest = [...rows].sort((a, b) => b.days.length - a.days.length)[0];
  for (const row of new Set([rows[0], fullest])) {
    if (!row) continue;
    watch.run('Kalender einer Person', () => {
      payroll.entryKinds(columns).forEach(({ id }) => isDayMark(id));
      payroll.tapsOnly(columns, row);
      payroll.calendarTotals(columns, row);
      payroll.typedBesideCalendar(columns, row);
      payroll.unreadableEntry(columns, row);
      payroll.entriesOutsideMonth(row, '2026-11');
      payroll.calendarToTable(columns, payroll.tapDay(row, '2026-11-30', 'krank'));
      payroll.firstHours(columns);
      // The page shows every day of the month.
      for (let day = 1; day <= 30; day++) {
        const date = `2026-11-${String(day).padStart(2, '0')}`;
        payroll.dayName(date);
        const entries = payroll.entriesOf(columns, row, date);
        payroll.entryKeys(columns, row.rowId, entries);
        if (day === 1) payroll.withDay(columns, row, date, entries);
      }
    });
    watch.run('Lohntabelle prüfen', () => {
      normalizeFieldValue(field, payroll.rawOf(payroll.changeRow(draft, row.rowId, (r) => r)));
    });
    watch.run('Person entfernen', () => payroll.removeRow(draft, row.rowId));
  }
}
