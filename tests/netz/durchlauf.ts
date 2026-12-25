// Everything the app does with a file somebody sends: opening it, every screen, the Kanzlei station,
// taking answers over, links, the browser memory and the logic of the PDF. Each step runs with a
// time limit that also stops an endless calculation, so a freeze costs the budget and not the run.
// The screens are the real ones, rendered as text: what a component computes while it renders is
// what would freeze or blank the page, because the app has no error boundary.
import { Script } from 'node:vm';
import { createElement, type ComponentProps, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InputTracker } from '../../src/io/environment';
import { calendarEntries, cycleDay, entryText } from '../../src/logic/calendar';
import { decodeDataLines, encodeDataLines, inflatePackage } from '../../src/logic/dataPages';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { derive, isRareCase, proposalLine } from '../../src/logic/derivations';
import { mappingFor, parseExportMappings, type ExportMapping } from '../../src/logic/exportMapping';
import { fileNameFor } from '../../src/logic/fileNames';
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { fieldsById } from '../../src/logic/form';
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
  joinedMasterData,
  masterDataForRole,
  masterDataRolesText,
} from '../../src/logic/masterData';
import { canonicalize } from '../../src/logic/jcs';
import { fragmentOf, parseMasterDataFragment } from '../../src/logic/masterDataLink';
import type { Questionnaire } from '../../src/logic/model';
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
  parseTransferFragment,
  transferFragment,
  transferOffer,
  transferPackageText,
  transferPlaintext,
  unlockedText,
} from '../../src/logic/transferLink';
import { findingLines, verifyQuestionnaire } from '../../src/logic/verify';
import { DoneScreen } from '../../src/ui/DoneScreen';
import { FormView } from '../../src/ui/FormView';
import { InterviewScreen } from '../../src/ui/InterviewScreen';
import { KanzleiScreen } from '../../src/ui/KanzleiScreen';
import { LugExport } from '../../src/ui/LugExport';
import { fromPackageText, fromTransferText } from '../../src/ui/pdfActions';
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
/** A page of more text than this stops answering however quickly it was put together. */
const MAX_TEXT = 40_000_000;

export interface Problem {
  step: string;
  what: string;
}

/** What went wrong in one file; the measured times are for tuning the net (NETZ=zeiten). */
export class Watch {
  readonly problems: Problem[] = [];
  readonly times: { step: string; ms: number }[] = [];

  private readonly frozen = new Set<string>();

  constructor(private readonly budget: number = BUDGET_MS) {}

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

const after = (result: SessionResult | undefined): Session | undefined =>
  result?.ok === true ? result.session : undefined;

/** Opens the file as `openAnyFile` does; undefined where the app refuses it with a message. */
export function opened(
  watch: Watch,
  form: RegisteredForm,
  questionnaire: Questionnaire,
  refusable: boolean,
): Session | undefined {
  const text = packageText(buildPackage(questionnaire, form));
  const result = watch.run('Datei öffnen', () => fromPackageText(text, NO_FORMS, ARRIVAL, []));
  if (result?.kind === 'error' && !refusable) {
    // A net that is refused at the door finds nothing: the generator is at fault then.
    watch.problems.push({
      step: 'Datei öffnen',
      what: `the crafted file is refused: ${(result.message.detail ?? []).join(' | ').slice(0, 300)}`,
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
  watch.run('Entwurf verwerfen', () => {
    for (const { id } of form.definition.roles) {
      dropDraftQuestion(session, id);
      dropDraft(session, id);
    }
  });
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
  watch.run('Browser-Speicher', () => {
    const record = resumeRecord({
      title: form.definition.title,
      definitionHash: form.definitionHash,
      questionnaire,
      definition: form.definition,
      arrivals: session.arrivals,
      masterData: { record: file.master, fills: {} },
      savedAt: NOW.utc,
    });
    const read = readResume(JSON.stringify(record), NOW.utc);
    if (read.kind !== 'found') throw new Error(`the browser memory answers "${read.kind}"`);
    resumePackageText(read.record, () => undefined);
    resumeArrivals(read.record);
    resumeMasterData(read.record);
  });
  // The app opens a link of any length: only the one it makes itself is short.
  watch.run('Link erstellen und lesen', () => {
    const made = transferFragment(questionnaire);
    const long = canonicalize(questionnaire.parts);
    parseTransferFragment(made.ok ? made.fragment : `#weitergabe=3&pruef=x&daten=${long}`);
    parseMasterDataFragment(
      fragmentOf(`${ADDRESS}#stammdaten=1&firma=${encodeURIComponent(long)}`),
    );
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
    joinedMasterData({}, file.master, questionnaire, form);
    masterDataRolesText(form.definition, file.master);
    masterDataForRole(form.definition, file.open, file.master);
  });
}

/** The open draft: every kind of step, the summary, signing, and the steps between. */
export function interview(watch: Watch, session: Session, file: Crafted): void {
  const role = file.open;
  const entered = after(watch.run(`Rolle ${role} öffnen`, () => enterRole(session, role)));
  if (!entered) return;
  const filled = watch.run('Stammdaten eintragen', () => fillMasterData(entered, file.master));
  const at = filled?.ok ? filled.session : entered;
  const { definition } = at.form;
  const steps = watch.run('Schritte', () => stepsFor(at)) ?? [];
  const fields = fieldsById(definition);
  // Of every kind of field the first step, the last one and the one with the largest field.
  const kinds = new Map<string, { key: string; size: number }[]>();
  for (const step of steps) {
    const field = step.kind === 'question' ? fields.get(step.fieldId) : undefined;
    const kind = field
      ? `${field.type}${field.multiline === true ? ', mehrzeilig' : ''}`
      : step.kind;
    const size = field ? JSON.stringify(field).length : 0;
    const found = kinds.get(kind);
    if (found) found.push({ key: step.key, size });
    else kinds.set(kind, [{ key: step.key, size }]);
  }
  const shown = new Map<string, string>();
  for (const [kind, found] of kinds) {
    const largest = [...found].sort((x, y) => y.size - x.size)[0];
    const picked = {
      [kind]: found[0],
      [`${kind}, letzter`]: found.at(-1),
      [`${kind}, größter`]: largest,
    };
    for (const [name, step] of Object.entries(picked)) {
      if (step && ![...shown.values()].includes(step.key)) shown.set(name, step.key);
    }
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
  const asked = [...shown.values()].flatMap((key) =>
    key.startsWith('question:') ? [key.slice('question:'.length)] : [],
  );
  for (const id of new Set([asked[0], asked.at(-1)])) {
    if (id === undefined) continue;
    const value = currentPart(at.questionnaire, role)?.data[id] ?? null;
    watch.run('Antwort eintragen', () => answer(at, id, value));
    watch.run('Antwort ändern', () => {
      const editing = after(answer(editFromSummary(at, id), id, 'x'));
      if (editing) nextStep(editing);
      quickAnswer(at, id, null);
      leaveEmpty(at, id);
      deferEmptied(at, id);
    });
  }
  const calendars = [...fields.values()].filter((f) => f.type === 'calendar' && f.role === role);
  watch.run('Kalendertag antippen', () => {
    const data = currentPart(at.questionnaire, role)?.data;
    for (const calendar of calendars.slice(0, 5)) {
      const entries = calendarEntries(data?.[calendar.id]);
      cycleDay(entries, '2026-11-03', calendar.options ?? []).map(entryText);
    }
  });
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
  watch.run('neue Fassung', () => {
    for (const { id } of form.definition.roles) startNewVersion(session, id);
  });
  watch.run('Abschluss zurücknehmen', () => {
    for (const { id } of form.definition.roles) reopen(session, id);
  });
  const source = { questionnaire, form, altered: false };
  watch.run('Angaben aus dieser Datei übernehmen', () => {
    const fresh = startSession(form, 'aaaaaaaa-5d4a-4b6f-9a1c-2e7d8f9a0b1c');
    return takeOver(fresh, source);
  });
}

/** The station of the Kanzlei with the file, another newest version of it and another one. */
export function kanzlei(watch: Watch, built: Built): void {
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

/** The hand-over to the payroll program for a form the mapping knows. */
export function handOver(watch: Watch, questionnaire: Questionnaire, form: RegisteredForm): void {
  for (const mapping of MAPPINGS.filter((m: ExportMapping) => mappingFor(m, form.definition))) {
    watch.screen('Übergabe an die Lohnabrechnung', LugExport, {
      questionnaire,
      definition: form.definition,
      mapping,
      entries: { mandant: '1', employeeNumber: '1', mode: 'neu', inputs: {} },
      onEntries: nothing,
    } as unknown as ComponentProps<typeof LugExport>);
  }
}

/** Everything above for one file. */
export function everything(watch: Watch, built: Built, file: Crafted): void {
  const session = opened(watch, built.form, built.sealed, file.refusable);
  if (session) {
    overview(watch, session, file.open);
    pdfLogic(watch, session);
    memoryAndLinks(watch, session, file);
    afterwards(watch, session);
    kanzlei(watch, built);
    handOver(watch, session.questionnaire, built.form);
  }
  const open = opened(watch, built.form, built.draft, file.refusable);
  if (open) interview(watch, open, file);
}
