// App frame: start, overview ("Wer füllt jetzt aus?"), interview, signature, completion. All state
// is in memory (session.ts); files are the way out. Only the hosted app keeps unsaved changes in
// this browser for a while (logic/resume.ts). Rules come from the logic layer.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { APP_NAME, APP_VERSION } from '../appInfo';
import { APP_CONFIG } from '../config';
import { BUNDLED_FORMS, DRAFT_PREVIEW } from '../io/bundledForms';
import { InputTracker, newQuestionnaireId } from '../io/environment';
import { handOut } from '../io/files';
import {
  accessConfirmedThisVisit,
  clearAccess,
  confirmAccessForVisit,
  loadAccess,
  saveAccess,
} from '../io/accessStore';
import { clearResume, loadResume, saveResume } from '../io/resumeStore';
import { accessGateNeeded, accessToken } from '../logic/accessGate';
import { AccessGate } from './AccessGate';
import { LegalFooter, LegalLinks } from './LegalLinks';
import { TEST_AREA } from './testbereich/catalogue';
import { TesterInvite } from './testbereich/TesterInvite';
import { buildPackage, packageText } from '../logic/dataPackage';
import type { Inbox } from '../logic/kanzlei';
import { fileNameFor } from '../logic/fileNames';
import { inTurn } from '../logic/inTurn';
import { fieldLabel, fieldsById, roleOf } from '../logic/form';
import type { Questionnaire } from '../logic/model';
import type { FormRegistry, RegisteredForm } from '../logic/formRegistry';
import { currentPart } from '../logic/questionnaire';
import {
  MASTER_DATA_LINK_MESSAGES,
  masterDataLinkBase,
  parseMasterDataFragment,
  type ParsedMasterDataLink,
} from '../logic/masterDataLink';
import {
  resumeAction,
  resumeAllowed,
  resumeArrivals,
  resumeMasterData,
  resumePackageText,
  resumeRecord,
  type ResumeRead,
  type ResumeRecord,
} from '../logic/resume';
import {
  dropDraft,
  dropDraftQuestion,
  enterRole,
  fillMasterData,
  leaveRole,
  markSaved,
  neverShown,
  reopen,
  roleToFillNext,
  startNewVersion,
  startSession,
  takeOver,
  type Session,
  type SessionResult,
} from '../logic/session';
import { Banner, Card, type BannerMessage } from './common';
import { DoneScreen } from './DoneScreen';
import { focusHeading, focusIsLost, showAboveButtons, useReplacedFocus } from './focus';
import { FlowSteps } from './FlowGuide';
import { InterviewScreen } from './InterviewScreen';
import { KanzleiScreen } from './KanzleiScreen';
import { MasterDataLinkForm } from './MasterDataLinkForm';
import { LINK_TYPED_LOST } from './pendingCommit';
import { RolesScreen } from './RolesScreen';
import { SignatureScreen } from './SignatureScreen';
import { StartScreen } from './StartScreen';
import { contentMoved, useStrayClicks } from './strayClicks';
import {
  createPdf,
  fromResumeText,
  fromTransferLink,
  fromTransferText,
  namesFile,
  openAnyFile,
  type OpenResult,
} from './pdfActions';
import { linkMayLeaveAddressBar } from '../logic/linkArrival';
import { linkDataOfRole } from '../logic/masterDataFills';
import { ResumeOffer } from './ResumeOffer';
import { SaveLinkButton, SaveLinkDialog } from './SaveLinkDialog';
import {
  holdsOtherMasterData,
  joinedMasterData,
  linkDataFor,
  masterDataForRole,
  masterDataRolesText,
  offersTemplate,
  templateOf,
  withoutOtherTemplate,
  unusableFieldKeys,
  type MasterData,
  type Template,
} from '../logic/masterData';
import {
  lockedTransferLink,
  transferOffer,
  type GoesOn,
  type TransferOffer,
} from '../logic/transferLink';
import type { MadePdf, ProtectionChoice } from './useProtection';
import { UnlockLinkScreen } from './UnlockLinkScreen';
import { usePasswordDialog } from './usePasswordDialog';
import { describeRevised } from '../logic/validity';

type Screen =
  | { kind: 'start' }
  | { kind: 'roles' }
  | { kind: 'interview' }
  /** „So läuft es ab“ before the first question, when a link leads straight into a part. */
  | { kind: 'intro' }
  | { kind: 'sign' }
  | { kind: 'done'; role: string }
  | { kind: 'kanzlei' }
  | { kind: 'stammdaten' }
  /** „Vorlage erstellen“: the link page filled from the questionnaire, then back to where it was. */
  | { kind: 'vorlage'; back: 'interview' | 'roles'; template: Template };

const tracker = new InputTracker();

const RESUME_NOTES: Partial<Record<ResumeRead['kind'], BannerMessage>> = {
  expired: {
    tone: 'info',
    text: 'Ein angefangener Fragebogen war länger als 7 Tage in diesem Browser gemerkt und wurde jetzt beim Öffnen gelöscht.',
  },
  outdated: {
    tone: 'info',
    text: 'Ein angefangener Fragebogen aus einer älteren Fassung der App ließ sich nicht übernehmen und wurde gelöscht. Gespeicherte Dateien sind davon nicht betroffen.',
  },
  damaged: {
    tone: 'warning',
    text: 'Ein angefangener Fragebogen in diesem Browser war beschädigt und wurde gelöscht. Gespeicherte Dateien sind davon nicht betroffen.',
  },
};

/** What a start point of the test area opens, prepared for the test. */
export interface PreparedStart {
  title: string;
  /** The interview of the open role, the overview „Wer füllt jetzt aus?“ or the Kanzlei station. */
  screen: 'interview' | 'overview' | 'kanzlei';
  session?: Session;
  /** The Kanzlei station's prepared inputs. */
  inbox?: Inbox;
}

const START_SCREENS = { interview: 'interview', overview: 'roles', kanzlei: 'kanzlei' } as const;

const START_TEXTS: Readonly<Record<PreparedStart['screen'], string>> = {
  interview:
    'Die übrigen Angaben sind schon ausgefüllt – Sie beginnen bei der Frage, um die es im Test geht.',
  overview: 'Die Teile sind schon ausgefüllt und abgeschlossen.',
  kanzlei: 'Die Eingänge sind schon eingelesen.',
};

export function App({ start }: { start?: PreparedStart }) {
  if (!BUNDLED_FORMS.ok) {
    return (
      <main className="shell">
        <Banner
          message={{
            tone: 'error',
            text: 'Die mitgelieferten Formulare sind fehlerhaft. Bitte eine andere Version der App verwenden.',
            detail: BUNDLED_FORMS.issues.map((issue) => `${issue.path}: ${issue.message}`),
          }}
        />
        <LegalFooter />
      </main>
    );
  }
  return start ? (
    <Workspace registry={BUNDLED_FORMS.registry} start={start} />
  ) : (
    <LinkGate registry={BUNDLED_FORMS.registry} />
  );
}

/** Whether the access notice of the local configuration is still to be confirmed in this visit. */
const accessNeeded = (): boolean =>
  !accessConfirmedThisVisit() &&
  accessGateNeeded({
    notice: APP_CONFIG.accessNotice,
    protocol: location.protocol,
    remembered: loadAccess(),
  });

/** The access notice as a page of its own; confirmed once per visit unless remembered. */
function AccessPage({ notice, onConfirmed }: { notice: string; onConfirmed: () => void }) {
  return (
    <main className="shell">
      <header className="app-header">
        <div>
          <h1>{APP_NAME}</h1>
        </div>
      </header>
      <AccessGate
        notice={notice}
        onConfirm={(remember) => {
          if (remember) saveAccess(accessToken(notice));
          confirmAccessForVisit();
          onConfirmed();
        }}
      />
      <LegalFooter />
    </main>
  );
}

/**
 * A link protected by a password asks for it first (Tobias 2026-11-06), but not before the access
 * notice (audit 2026-12-24); all else goes on.
 */
function LinkGate({ registry }: { registry: FormRegistry }) {
  const [locked] = useState(() => lockedTransferLink(location.hash));
  const [unlocked, setUnlocked] = useState<string | undefined>();
  const [skipped, setSkipped] = useState(false);
  const [accessOpen, setAccessOpen] = useState(accessNeeded);
  const asksPassword = locked !== undefined && unlocked === undefined && !skipped;
  const page = asksPassword ? `password|${accessOpen}` : 'workspace';
  useReplacedFocus(page);
  const strayClicks = useStrayClicks(page);
  const shown = () => {
    if (!asksPassword) {
      return <Workspace registry={registry} {...(unlocked === undefined ? {} : { unlocked })} />;
    }
    if (accessOpen && APP_CONFIG.accessNotice !== undefined) {
      return (
        <AccessPage notice={APP_CONFIG.accessNotice} onConfirmed={() => setAccessOpen(false)} />
      );
    }
    return (
      <UnlockLinkScreen
        locked={locked}
        onOpened={setUnlocked}
        onSkip={() => {
          history.replaceState(null, '', location.pathname + location.search);
          setSkipped(true);
        }}
      />
    );
  };
  return <div {...strayClicks}>{shown()}</div>;
}

/**
 * Single answers of a link that this version of the form has no such question for: named, never dropped
 * silently (2026-12-26). Another version of the form made the link, or somebody typed it.
 */
function unusableText({ definition }: RegisteredForm, record: MasterData): string | undefined {
  const ids = unusableFieldKeys(definition, record).map((id) => fieldLabel(definition, id));
  if (ids.length === 0) return undefined;
  return `Ihr Link belegt auch Fragen vor, die sich in dieser Fassung des Formulars nicht vorbelegen lassen: ${ids.join(', ')}. Danach wird gefragt.`;
}

/** The part a saved link goes on with; undefined unless it is open there (a crafted link). */
function continueSaved(session: Session, { role, masterData }: GoesOn): Session | undefined {
  if (currentPart(session.questionnaire, role)?.status !== 'draft') return undefined;
  const entered = enterRole({ ...session, ...(masterData ? { masterData } : {}) }, role);
  return entered.ok ? entered.session : undefined;
}

/** The banner a fresh start shows: start point, bookmark link that opened a form, or a link error. */
function startBanner(
  start: PreparedStart | undefined,
  remembered: ParsedMasterDataLink,
  linked: RegisteredForm | undefined,
): BannerMessage | undefined {
  if (start) {
    return {
      tone: 'info',
      text: `Vorbereitet: ${start.title}. ${START_TEXTS[start.screen]}`,
    };
  }
  if (!remembered.ok) {
    return {
      tone: 'warning',
      text: `Stammdaten-Link: ${MASTER_DATA_LINK_MESSAGES[remembered.issue]}`,
      detail: remembered.detail,
    };
  }
  if (remembered.form === undefined) return undefined;
  // Neither every form nor every link carries master data; a part takes them once it is entered.
  const roles = linked ? masterDataRolesText(linked.definition, remembered.data ?? {}) : '';
  const filled =
    roles === ''
      ? ''
      : ` Die Angaben aus dem Link werden eingetragen, sobald der Teil ${roles} geöffnet wird.`;
  const unusable = linked && unusableText(linked, remembered.data ?? {});
  const detail = [
    ...(unusable === undefined ? [] : [unusable]),
    ...(remembered.endMissing
      ? [
          'Der Link sagt nicht, wo er endet: Er ist älter als der 27.12.2026 oder wurde abgeschnitten. Bitte prüfen Sie die Angaben in der Zusammenfassung, und erstellen Sie ihn bei Gelegenheit neu.',
        ]
      : []),
  ];
  return linked
    ? {
        tone: detail.length === 0 ? 'info' : 'warning',
        text: `Neuer Fragebogen „${linked.definition.title}“ aus Ihrem Lesezeichen.${filled}`,
        ...(detail.length === 0 ? {} : { detail }),
      }
    : {
        tone: 'warning',
        text: `Ihr Lesezeichen soll einen neuen Fragebogen „${remembered.form}“ öffnen; diese Fassung der App enthält ihn nicht. Bitte wählen Sie unten selbst.`,
      };
}

function Workspace({
  registry,
  start,
  unlocked,
}: {
  registry: FormRegistry;
  start?: PreparedStart;
  /** The questionnaire text of a protected link, opened with its password. */
  unlocked?: string;
}) {
  // A link that passes a questionnaire on opens it like a file read in (Tobias 2026-11-05).
  const transferred = useMemo(
    () =>
      start
        ? undefined
        : unlocked !== undefined
          ? fromTransferText(
              unlocked,
              registry,
              'Aus einem geschützten Link zur Weitergabe geöffnet.',
            )
          : fromTransferLink(location.hash, registry),
    [registry, start, unlocked],
  );
  const received = useMemo(() => {
    const session =
      transferred?.kind === 'session' ? { ...transferred.session, onlyInLink: true } : undefined;
    // Saved in the middle of a part: it goes on there, filled from the same bookmark as before.
    const goesOn = transferred?.kind === 'session' ? transferred.goesOn : undefined;
    const saved = session && goesOn && continueSaved(session, goesOn);
    if (saved) {
      const message: BannerMessage | undefined =
        transferred?.message.tone === 'success'
          ? { tone: 'info', text: 'Hier geht es mit Ihrem gespeicherten Stand weiter.' }
          : undefined;
      return {
        session: { ...saved, dirty: false },
        screen: 'interview' as const,
        // Nothing was found that the person has to know: then only that it goes on here.
        ...(message ? { message } : {}),
      };
    }
    // Only prefilled so far (the Kanzlei in the SEPA-Mandat): straight into the role left to fill.
    const role = session && roleToFillNext(session);
    const entered = session && role !== undefined ? enterRole(session, role) : undefined;
    // Nothing to keep or to warn about before the person does something (audit 2026-12-25).
    return entered?.ok
      ? { session: { ...entered.session, dirty: false }, screen: 'intro' as const }
      : session && { session, screen: 'roles' as const };
  }, [transferred]);
  const remembered = useMemo(() => parseMasterDataFragment(location.hash), []);
  // A bookmark link that names a form opens a new questionnaire of its newest version at once.
  const linked = useMemo(
    () =>
      !start && remembered.ok && remembered.form ? registry.latest(remembered.form) : undefined,
    [registry, remembered, start],
  );
  const [session, setSession] = useState<Session | undefined>(
    () =>
      start?.session ??
      received?.session ??
      (linked ? startSession(linked, newQuestionnaireId()) : undefined),
  );
  // The session as it is now, for work that awaits: writing a PDF or reading a scan freezes the page
  // for seconds, and a click queued meanwhile runs before the work ends (audit 2026-11-14: the old
  // session was then put back — a blank interview screen, a withdrawn signature undone).
  const currentSession = useRef(session);
  useLayoutEffect(() => {
    currentSession.current = session;
  }, [session]);
  const [screen, setScreen] = useState<Screen>(
    start
      ? { kind: START_SCREENS[start.screen] }
      : { kind: received?.screen ?? (linked ? 'roles' : 'start') },
  );
  // Likewise the screen: only the start page opens a file (audit 2026-12-24).
  const currentScreen = useRef(screen);
  useLayoutEffect(() => {
    currentScreen.current = screen;
  }, [screen]);
  // An interrupted questionnaire of this browser (hosted app only); read once at the start.
  const storage = useMemo(() => resumeAllowed(location.protocol), []);
  const [resumeRead] = useState<ResumeRead>(() =>
    storage ? loadResume(new Date().toISOString()) : { kind: 'none' },
  );
  const [offer, setOffer] = useState<ResumeRecord | undefined>(() =>
    resumeRead.kind === 'found' ? resumeRead.record : undefined,
  );
  const [resumeNote, setResumeNote] = useState<BannerMessage | undefined>(
    () => RESUME_NOTES[resumeRead.kind],
  );
  // QR codes read so far from photos of a print-out, until all parts are there. Files are read one
  // after the other: a photo opened while the one before was still being read started without that
  // one's codes and lost them (2026-12-23, MT-35 in the CI).
  const collected = useRef<Uint8Array[]>([]);
  const [readInTurn] = useState(inTurn);
  // Whether the Kanzlei station holds files read in, kept nowhere else.
  const [inboxFilled, setInboxFilled] = useState(false);
  // The questionnaire opened from a file or with „Fortsetzen“: the link the app was opened with may be
  // another firm's, so it fills this one only where nothing there contradicts it (audit 2026-12-25).
  const [broughtIn, setBroughtIn] = useState<string | undefined>();
  const { dialog: passwordDialog, ask: askPassword } = usePasswordDialog();
  // The access notice of the local configuration, asked once per visit unless remembered.
  const [accessOpen, setAccessOpen] = useState(accessNeeded);
  const [banner, setBanner] = useState<BannerMessage | undefined>(
    () =>
      (received && 'message' in received ? received.message : undefined) ??
      transferred?.message ??
      startBanner(start, remembered, linked),
  );
  /**
   * A message that answers a click: brought into sight, the button may be far below it. It moves the
   * cards, so the second click of a double click would press another button (audit 2026-12-25).
   */
  const report = (message: BannerMessage) => {
    contentMoved();
    setBanner({ ...message, reveal: true });
  };

  // The answers of a link stay out of the address bar once read: a reload does not read them again.
  // A master-data link that was read goes too (audit 2026-11-18): the same link opened again in
  // this tab then moves the fragment, and main.tsx starts anew; so does a link the app could not
  // follow (an error, a form it lacks) — its message was shown once. Not before the access notice
  // is confirmed and the offer of an interrupted questionnaire is answered (`linkMayLeaveAddressBar`),
  // nor before something is done with a questionnaire passed on: until then a reload must still find
  // the link.
  const linkMayLeave = linkMayLeaveAddressBar({
    hash: location.hash,
    accessOpen: accessOpen && APP_CONFIG.accessNotice !== undefined,
    offerOpen: offer !== undefined,
    untouched: received !== undefined && session?.questionnaire === received.session.questionnaire,
  });
  useEffect(() => {
    if (linkMayLeave) history.replaceState(null, '', location.pathname + location.search);
  }, [linkMayLeave]);

  useEffect(() => {
    tracker.start();
    return () => tracker.stop();
  }, []);

  // Every new page begins at its top (Chrome evaluation 2026-11-13, B28: the summary opened in the
  // middle of its list, the signature page at its end).
  // „Entwurf verwerfen“ takes its own button away: the overview then begins anew as well.
  const [draftsDropped, setDraftsDropped] = useState(0);
  const page = `${screen.kind}|${session?.role ?? ''}|${session?.stepKey ?? ''}|${draftsDropped}`;
  const shownPage = useRef(page);
  const shownScreen = useRef<HTMLDivElement>(null);
  // For a double click the workspace behind the access notice is a new page too, and so is an
  // overview that moves up once the offer above it is gone (audit 2026-12-25).
  const strayClicks = useStrayClicks(`${accessOpen}|${offer !== undefined}|${page}`);
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    document.querySelector('main.shell')?.scrollIntoView?.({ block: 'start' });
    // A screen that replaced the pressed button begins at its heading, as the steps of the interview
    // do (which has taken the focus itself by now); never on opening the app (2026-12-23).
    if (focusIsLost()) focusHeading(shownScreen.current);
    // On a phone the title and a message about the last answer fill the screen: the page then begins
    // just far enough down for its heading above the button row (audit 2026-12-25).
    showAboveButtons(shownScreen.current?.querySelector<HTMLElement>('.card h2'));
  }, [page]);
  // The access notice and the offer of an interrupted questionnaire are no pages of their own.
  useReplacedFocus(`${accessOpen}|${offer !== undefined}`);

  useEffect(() => {
    if (resumeRead.kind !== 'none' && resumeRead.kind !== 'found') clearResume();
  }, [resumeRead]);

  const storageRefused = useRef(false);
  // Keeps unsaved changes in this browser, written at once on every change (a delayed save lost the
  // last answer when the page closed, 2026-11-04); a PDF, an interim file, closing or discarding
  // removes them. The form is not written — it comes from the app by its hash.
  useEffect(() => {
    const action = resumeAction({ allowed: storage, offerOpen: offer !== undefined, session });
    if (action === 'none') return;
    if (action === 'clear' || !session) {
      clearResume();
      return;
    }
    const carried = registry.byHash(session.form.definitionHash) !== undefined;
    const saved = saveResume(
      resumeRecord({
        title: session.form.definition.title,
        definitionHash: session.form.definitionHash,
        questionnaire: session.questionnaire,
        arrivals: session.arrivals,
        masterData: session.masterData,
        ...(carried ? {} : { definition: session.form.definition }),
        savedAt: new Date().toISOString(),
      }),
    );
    if (!saved && !storageRefused.current) {
      // Said once, after this render: the browser refuses (full, blocked) and keeps nothing.
      storageRefused.current = true;
      queueMicrotask(() =>
        setResumeNote({
          tone: 'warning',
          text: 'Dieser Browser kann den Fragebogen nicht für später merken (zum Beispiel bei gesperrtem Speicher). Bitte bei einer Unterbrechung „Zwischenstand speichern“.',
        }),
      );
    }
  }, [session, offer, storage, registry]);

  // The inbox counts only while its station is open: leaving the station drops it.
  const losesInbox = screen.kind === 'kanzlei' && inboxFilled;
  // Input typed in the open question or table, not yet taken over into the session.
  const [stepTyped, setStepTyped] = useState(false);
  // Entries of the Stammdaten-Link form (its page or the Kanzlei station) in no copied link yet.
  const [linkTyped, setLinkTyped] = useState(false);
  const unsaved = session?.dirty === true || stepTyped || losesInbox || linkTyped;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const apply = (result: SessionResult, next: Screen): boolean => {
    if (!result.ok) {
      report({ tone: 'error', text: result.message, detail: result.detail });
      return false;
    }
    setSession(result.session);
    setScreen(next);
    setBanner(
      result.warnings.length > 0 ? { tone: 'warning', text: result.warnings.join(' ') } : undefined,
    );
    return true;
  };

  const startNew = (form: RegisteredForm) => {
    setSession(startSession(form, newQuestionnaireId()));
    setScreen({ kind: 'roles' });
    setBanner(undefined);
  };

  /** Fills the link's master data into the role just entered; later answers fill the rest. */
  const withLink = (next: Session): { session: Session; info?: BannerMessage } => {
    // The data this questionnaire is filled from already, also those kept with one continued.
    const { definition, definitionHash } = next.form;
    const visit = remembered.ok ? linkDataFor(remembered, definition.id) : undefined;
    // In a questionnaire begun before, another template's answers would stand unasked.
    const opened = next.questionnaire.questionnaireId === broughtIn;
    const data =
      next.masterData?.record ??
      (visit && opened ? withoutOtherTemplate(next.questionnaire, next.form, visit) : visit);
    if (!data) return { session: next };
    const filled = fillMasterData(next, data);
    if (!filled.ok) return { session: next };
    // Asked only until the link has filled it: an answer changed since is no other firm's.
    const foreign =
      opened &&
      next.masterData === undefined &&
      holdsOtherMasterData(next.questionnaire, next.form, data);
    if (foreign) {
      // Said also when there is nothing to fill right now: a question opened later stays empty as well.
      if (!masterDataForRole(definition, next.role ?? '', data)) return { session: next };
      return {
        session: next,
        info: {
          tone: 'info',
          text: 'Die Stammdaten aus Ihrem Lesezeichen wurden nicht übernommen, weil in diesem Fragebogen schon andere stehen. Bitte füllen Sie offene Angaben selbst aus.',
        },
      };
    }
    // Said once, and by the first message for the version the link opens (startBanner).
    const unusable =
      next.masterData === undefined && definitionHash !== linked?.definitionHash
        ? unusableText(next.form, data)
        : undefined;
    const refused = [
      ...(filled.differing.length === 0
        ? []
        : [
            `Ihr Link nennt etwas anderes als die übernommene Datei: ${filled.differing.join(', ')}. Es gilt, was in der Datei stand. Bitte prüfen Sie diese Angaben.`,
          ]),
      ...filled.skipped,
      ...(unusable === undefined ? [] : [unusable]),
    ];
    if (filled.applied.length === 0 && refused.length === 0) return { session: filled.session };
    const table = fieldsById(definition);
    const answered = filled.applied.filter((id) => table.get(id)?.type !== 'payrollTable');
    return {
      session: filled.session,
      info: {
        tone: refused.length > 0 ? 'warning' : 'info',
        text:
          answered.length > 0
            ? 'Die Antworten aus Ihrem Link stehen schon da und werden nicht mehr gefragt. In der Zusammenfassung sehen Sie alle und können sie ändern.'
            : filled.applied.length > 0
              ? 'Die Lohnarten aus Ihrem Link stehen schon in der Lohntabelle.'
              : filled.skipped.length === 0 && filled.differing.length > 0
                ? 'Aus Ihrem Link wurde nichts eingetragen.'
                : 'Stammdaten aus Ihrem Lesezeichen konnten nicht übernommen werden.',
        detail: refused,
      },
    };
  };

  /**
   * Opens a role's part, also a new version or a reopened one: the link fills what is still empty
   * there. One message says both what changed (in `tone`) and what the link did.
   */
  const continueRole = (result: SessionResult, tone: 'info' | 'warning' = 'warning') => {
    if (!result.ok) return apply(result, screen);
    tracker.reset();
    const { session: next, info } = withLink(result.session);
    setSession(next);
    setScreen({ kind: 'interview' });
    if (result.warnings.length === 0) return setBanner(info);
    const changed = result.warnings.join(' ');
    setBanner(
      info
        ? {
            ...info,
            tone: info.tone === 'warning' ? 'warning' : tone,
            text: `${changed} ${info.text}`,
          }
        : { tone, text: changed },
    );
  };

  const enter = (role: string) => {
    if (session) continueRole(enterRole(session, role), 'info');
  };

  /**
   * A written file reached the person ("Teilen", "Speichern"), or the clipboard took the link, which
   * may answer late (audit 2026-12-25): the questionnaire it shows counts as saved — not one that
   * was changed or opened since.
   */
  const delivered = (written: Session) => () =>
    setSession((now) =>
      now && now.questionnaire === written.questionnaire ? markSaved(now) : now,
    );

  const saveInterim = () => {
    if (!session) return;
    const { questionnaire, form } = session;
    const file = handOut(
      fileNameFor(form.definition.id, questionnaire.questionnaireId, 'interim'),
      packageText(buildPackage(questionnaire, form)),
      'application/json',
    );
    const { download } = file.delivery;
    if (download) setSession(markSaved(session));
    report({
      file,
      onDelivered: delivered(session),
      about: questionnaire,
      tone: 'success',
      text: download
        ? 'Zwischenstand gespeichert. Die Datei enthält alle Angaben – bitte sicher aufbewahren.'
        : 'Zwischenstand erstellt. Bitte die Datei teilen oder speichern: Sie enthält alle Angaben – bitte sicher aufbewahren.',
    });
  };

  /**
   * Reads a PDF, interim file or photo; photos of a print-out are collected until complete. `use`
   * says whether it took the questionnaire: if not, the codes of its print-out stay, so opening the
   * last photo again completes it (audit 2026-12-25). Any other outcome is said only while the file is
   * still `wanted`, and names the file once the person has gone on to something else.
   */
  const readOpened = (
    file: File,
    wanted: () => boolean,
    use: (opened: Extract<OpenResult, { kind: 'session' }>) => boolean,
  ): Promise<void> => {
    const chosenOn = currentScreen.current.kind;
    return readInTurn(async () => {
      const { result: opened } = await openAnyFile(file, registry, collected.current, askPassword);
      if (opened.kind === 'session') {
        if (!use(opened)) return;
      } else if (wanted()) {
        const { message } = opened;
        const named = currentScreen.current.kind === chosenOn || namesFile(message, file.name);
        report(named ? message : { ...message, text: `„${file.name}“: ${message.text}` });
      }
      collected.current = opened.collected ?? collected.current;
    });
  };

  // How many files opened on the start page are still being read.
  const [reading, setReading] = useState(0);
  const open = async (file: File) => {
    setReading((count) => count + 1);
    const wanted = () => true;
    await readOpened(file, wanted, (opened) => {
      // Whatever was begun while the file was read is never replaced by it.
      if (currentScreen.current.kind !== 'start') {
        report({
          tone: 'warning',
          text: `„${file.name}“ wurde gelesen, aber nicht geöffnet, weil Sie inzwischen etwas anderes begonnen haben. Bitte die Datei später auf der Startseite noch einmal öffnen.`,
        });
        return false;
      }
      setSession(opened.session);
      setBroughtIn(opened.session.questionnaire.questionnaireId);
      setScreen({ kind: 'roles' });
      setBanner(opened.message);
      return true;
    }).finally(() => setReading((count) => count - 1));
  };

  // Likewise of the files read for a takeover, said at its own button (audit 2026-12-24).
  const [takingOver, setTakingOver] = useState(0);
  const takeOverFile = async (file: File) => {
    if (!session) return;
    setTakingOver((count) => count + 1);
    // Closed meanwhile: whatever is open now has nothing to do with that file (audit 2026-12-25).
    const stillOpen = () =>
      currentSession.current?.questionnaire.questionnaireId ===
      session.questionnaire.questionnaireId;
    await readOpened(file, stillOpen, (opened) => {
      // Only what was answered or begun meanwhile stands against it: saving an interim file or
      // copying the link leaves the questionnaire as it was (audit 2026-12-24).
      const now = currentSession.current;
      if (!now || !stillOpen()) return false;
      if (now.questionnaire !== session.questionnaire || now.role !== session.role) {
        report({
          tone: 'warning',
          text: 'Der Fragebogen wurde geändert, während die Datei gelesen wurde. Bitte die Datei noch einmal übernehmen.',
        });
        return false;
      }
      const result = takeOver(now, {
        questionnaire: opened.session.questionnaire,
        form: opened.session.form,
        altered: opened.altered,
      });
      if (!result.ok) {
        report({ tone: 'error', text: result.message });
        return false;
      }
      setSession(result.session);
      report({
        tone: result.applied === 0 ? 'warning' : 'info',
        text:
          result.applied === 0
            ? `Aus „${opened.session.form.definition.title}“ ließ sich nichts übernehmen.`
            : `Angaben aus „${opened.session.form.definition.title}“ übernommen. Bitte im Interview alles prüfen – unterschrieben ist damit noch nichts.`,
        detail: result.lines,
      });
      return true;
    }).finally(() => setTakingOver((count) => count - 1));
  };

  // While the PDF is written the page stands still for seconds: the button says so and is locked
  // (Chrome evaluation 2026-11-13, part 3 B26). The questionnaire it was made of marks it as made (B11).
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMade, setPdfMade] = useState<
    { questionnaire: Questionnaire; file: BannerMessage['file']; handedOver: boolean } & MadePdf
  >();
  const pdf = async (password?: string) => {
    if (!session || pdfBusy) return;
    setPdfBusy(true);
    // Paint „PDF wird erstellt …“ before the work blocks the page.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    try {
      const result = await createPdf(session, { password });
      const { tone, file } = result.message;
      report({
        ...result.message,
        onDelivered: () => {
          delivered(session)();
          setPdfMade((now) => (now && now.file === file ? { ...now, handedOver: true } : now));
        },
      });
      if (tone === 'success') {
        const handedOver = file?.delivery.download === true;
        setPdfMade({ questionnaire: session.questionnaire, password, file, handedOver });
      }
      // Something done while the page stood still wins; the PDF shows the state it was made for.
      if (currentSession.current !== session) return;
      setSession(result.session);
    } finally {
      setPdfBusy(false);
    }
  };
  // On a phone nothing is downloaded: until it is shared or stored, the PDF is only in its message.
  const madePdf =
    pdfMade?.questionnaire === session?.questionnaire &&
    (pdfMade?.handedOver === true || (banner !== undefined && banner.file === pdfMade?.file))
      ? pdfMade
      : undefined;
  // The message of a PDF that opens another way than chosen now goes: its „Teilen“ would hand it out.
  const onProtectionChosen = (password: string | undefined) =>
    setBanner((now) =>
      now?.file !== undefined && now.file === pdfMade?.file && pdfMade.password !== password
        ? undefined
        : now,
    );

  // Always asked (second test report, Tobias 2026-11-01: "hier kam keine Warnmeldung").
  const clearAll = () => {
    if (
      !confirm(
        'Alle Daten auf diesem Gerät löschen?\n\nDer geöffnete Fragebogen und alle Angaben verschwinden aus der App. Das lässt sich nicht rückgängig machen. Bereits gespeicherte Dateien bleiben erhalten.',
      )
    ) {
      return;
    }
    setSession(undefined);
    clearResume();
    clearAccess();
    // Drop the master-data fragment as well and start from a clean page.
    location.replace(location.pathname + location.search);
  };

  const close = () => {
    if (
      session?.dirty &&
      !confirm('Nicht gespeicherte Angaben gehen verloren. Fragebogen schließen?')
    ) {
      return;
    }
    setSession(undefined);
    setScreen({ kind: 'start' });
    setBanner(undefined);
  };

  // "Fragebogen verwerfen": always asked, whatever was saved; files already downloaded stay.
  const discard = () => {
    if (
      !confirm(
        'Fragebogen endgültig verwerfen?\n\nAlle Angaben dieses Fragebogens werden aus der App gelöscht. Das lässt sich nicht rückgängig machen. Bereits gespeicherte Dateien (PDF oder Zwischenstand) bleiben erhalten.',
      )
    ) {
      return;
    }
    setSession(undefined);
    setScreen({ kind: 'start' });
    setBanner({ tone: 'success', text: 'Der Fragebogen wurde verworfen.' });
  };

  // „Entwurf verwerfen“ in the overview: a version begun by mistake blocked the PDF for good.
  const discardOneDraft = (role: string) => {
    if (!session || !confirm(dropDraftQuestion(session, role))) return;
    if (!apply(dropDraft(session, role), { kind: 'roles' })) return;
    setDraftsDropped((count) => count + 1);
    setBanner({ tone: 'success', text: 'Der Entwurf wurde verworfen.' });
  };

  /** Asks before the Kanzlei station or the page of the Stammdaten-Link goes with what it holds. */
  const mayLeaveStation = (question: string): boolean => {
    const losses = [
      ...(losesInbox ? ['Die eingelesenen Eingänge und Ihre Entscheidungen gehen verloren.'] : []),
      ...(linkTyped ? [LINK_TYPED_LOST] : []),
    ];
    return losses.length === 0 || confirm(`${losses.join(' ')} ${question}`);
  };

  const leaveStation = () => {
    if (mayLeaveStation('Zur Startseite?')) setScreen({ kind: 'start' });
  };

  // „Vorlage erstellen“, where the newest version of the form allows it; its link opens that version.
  const newest = session && registry.latest(session.form.definition.id)?.definition;
  const template =
    session && newest && offersTemplate(session.questionnaire, newest, session.role)
      ? (back: 'interview' | 'roles') => {
          const { questionnaire, form, masterData } = session;
          const made = templateOf(
            questionnaire,
            form.definition,
            newest,
            masterData?.record,
            (role) => neverShown(session, role),
          );
          setBanner(undefined);
          setScreen({ kind: 'vorlage', back, template: made });
        }
      : undefined;

  const continueResumed = () => {
    if (!offer) return;
    // The offer stays above every screen: answers given meanwhile are kept nowhere yet, nor is the
    // inbox of the Kanzlei station or an uncopied Stammdaten-Link.
    if (!mayLeaveStation('Den angefangenen Fragebogen fortsetzen?')) return;
    if (
      (session?.dirty || stepTyped) &&
      !confirm(
        'Nicht gespeicherte Angaben des geöffneten Fragebogens gehen verloren. Den angefangenen Fragebogen fortsetzen?',
      )
    ) {
      return;
    }
    const text = resumePackageText(offer, (hash) => registry.byHash(hash)?.definition);
    if (text === undefined) {
      clearResume();
      setOffer(undefined);
      setBanner({
        tone: 'error',
        text: `Der angefangene Fragebogen „${offer.title}“ lässt sich nicht fortsetzen: Diese Fassung der App enthält sein Formular nicht mehr. Er wurde aus dem Browser gelöscht.`,
      });
      return;
    }
    const opened = fromResumeText(text, registry, resumeArrivals(offer));
    setOffer(undefined);
    setResumeNote(undefined);
    if (opened.kind !== 'session') {
      clearResume();
      setBanner(opened.message);
      return;
    }
    // The link it was begun with, which the reload took away; one of this visit that contradicts it
    // goes first (withLink).
    const kept = resumeMasterData(offer);
    const { questionnaire, form } = opened.session;
    const visit = (remembered.ok && linkDataFor(remembered, form.definition.id)) || {};
    const record = kept && joinedMasterData(kept.record, visit, questionnaire, form);
    const masterData = kept && record ? { masterData: { ...kept, record } } : {};
    // Still saved nowhere else: kept in the browser until a PDF or an interim file exists.
    setSession({ ...opened.session, dirty: true, ...masterData });
    setBroughtIn(opened.session.questionnaire.questionnaireId);
    setScreen({ kind: 'roles' });
    setBanner(opened.message);
  };

  const deleteResumed = () => {
    if (
      !confirm(
        'Den angefangenen Fragebogen aus diesem Browser löschen?\n\nDas lässt sich nicht rückgängig machen. Bereits gespeicherte Dateien bleiben erhalten.',
      )
    ) {
      return;
    }
    clearResume();
    setOffer(undefined);
    setResumeNote(undefined);
    setBanner({ tone: 'success', text: 'Der angefangene Fragebogen wurde gelöscht.' });
  };

  /** The link offered besides the PDF; none that this app itself could not open. */
  const transferOf = ({ questionnaire, form, role, masterData }: Session, goesOn = false) => {
    const base = masterDataLinkBase(location.href, APP_CONFIG.appAddress);
    const here = base === location.href.split('#')[0];
    const lacksForm = here && registry.byHash(form.definitionHash) === undefined;
    if (!goesOn || role === undefined) return transferOffer(questionnaire, form, base, lacksForm);
    const data = linkDataOfRole(masterData, form.definition, role);
    return transferOffer(questionnaire, form, base, lacksForm, {
      role,
      ...(data === undefined ? {} : { masterData: data }),
    });
  };

  // „Als Link speichern“: the link of the moment it was asked for, and the password once chosen.
  const [savingLink, setSavingLink] = useState<{ session: Session; transfer: TransferOffer }>();
  const [savedWith, setSavedWith] = useState<{ id: string; choice: ProtectionChoice }>();
  const saveLink = (current: Session) =>
    setSavingLink({ session: current, transfer: transferOf(current, true) });
  // A copy opened from a file whose build names no address has no link another device could open.
  const linkPossible = /^https?:/.test(masterDataLinkBase(location.href, APP_CONFIG.appAddress));

  const role = session?.role;
  // Stays undefined without a role: the line below shows the label only when there is one.
  const roleLabel =
    session === undefined || role === undefined
      ? undefined
      : roleOf(session.form.definition, role)?.label;

  // Clients only (Tobias 2026-11-13): nothing of the app before the notice is confirmed.
  if (accessOpen && APP_CONFIG.accessNotice !== undefined) {
    return <AccessPage notice={APP_CONFIG.accessNotice} onConfirmed={() => setAccessOpen(false)} />;
  }

  return (
    <main className="shell" {...strayClicks}>
      {DRAFT_PREVIEW && (
        <Banner
          message={{
            tone: 'warning',
            text: 'Vorschau mit Formular-Entwürfen zur Prüfung – bitte keine echten Daten eingeben.',
          }}
        />
      )}
      <header className="app-header">
        <div>
          <h1>{session ? session.form.definition.title : APP_NAME}</h1>
          {session && (
            <p className="muted">
              Fragebogen {session.questionnaire.questionnaireId.slice(0, 8)} · Formular{' '}
              {session.form.definition.version}
              {roleLabel ? ` · Sie füllen aus als: ${roleLabel}` : ''}
            </p>
          )}
        </div>
      </header>

      {offer && (
        <ResumeOffer
          record={offer}
          otherOpen={session !== undefined}
          onContinue={continueResumed}
          onDelete={deleteResumed}
        />
      )}
      {resumeNote && <Banner message={resumeNote} onClose={() => setResumeNote(undefined)} />}
      {banner && (banner.about === undefined || banner.about === session?.questionnaire) && (
        <Banner message={banner} onClose={() => setBanner(undefined)} />
      )}
      {passwordDialog}

      <div ref={shownScreen}>
        {screen.kind === 'start' && (
          <StartScreen
            registry={registry}
            onNew={startNew}
            onOpen={(f) => void open(f)}
            reading={reading > 0}
            onKanzlei={() => {
              setBanner(undefined);
              setScreen({ kind: 'kanzlei' });
            }}
            onMasterDataLink={() => {
              setBanner(undefined);
              setScreen({ kind: 'stammdaten' });
            }}
            onClearAll={clearAll}
          />
        )}
        {screen.kind === 'kanzlei' && (
          <KanzleiScreen
            registry={registry}
            {...(start?.inbox ? { initialInbox: start.inbox } : {})}
            {...(remembered.ok && remembered.data ? { remembered: remembered.data } : {})}
            {...(remembered.ok && remembered.form ? { rememberedForm: remembered.form } : {})}
            onFilled={setInboxFilled}
            onLinkTyped={setLinkTyped}
            onBack={leaveStation}
          />
        )}
        {screen.kind === 'stammdaten' && (
          <Card title="Stammdaten-Link erstellen oder ändern">
            <MasterDataLinkForm
              registry={registry}
              onTyped={setLinkTyped}
              {...(remembered.ok && remembered.data ? { initial: remembered.data } : {})}
              {...(remembered.ok && remembered.form ? { initialForm: remembered.form } : {})}
            />
            <div className="nav">
              <button type="button" className="link" onClick={leaveStation}>
                Zur Startseite
              </button>
            </div>
          </Card>
        )}
        {session && screen.kind === 'vorlage' && (
          <Card title="Vorlage erstellen">
            <MasterDataLinkForm
              registry={registry}
              onTyped={setLinkTyped}
              initial={screen.template.data}
              initialForm={session.form.definition.id}
              template={{
                personal: screen.template.personal.map((id) =>
                  fieldLabel(session.form.definition, id),
                ),
                tables: screen.template.tables.map((id) => fieldLabel(session.form.definition, id)),
                otherCase: screen.template.otherCase.map((id) =>
                  fieldLabel(session.form.definition, id),
                ),
              }}
            />
            <div className="nav">
              <button
                type="button"
                onClick={() => {
                  if (mayLeaveStation('Zurück zum Fragebogen?')) setScreen({ kind: screen.back });
                }}
              >
                Zurück zum Fragebogen
              </button>
            </div>
          </Card>
        )}
        {session && screen.kind === 'roles' && (
          <RolesScreen
            // „Fortsetzen“ may put another questionnaire here: the password choice is not its own.
            key={session.questionnaire.questionnaireId}
            session={session}
            onEnter={enter}
            onNewVersion={(r) => continueRole(startNewVersion(session, r))}
            onReopen={(r) => continueRole(reopen(session, r))}
            onDiscardDraft={discardOneDraft}
            onSaveInterim={saveInterim}
            onTakeOver={(f) => void takeOverFile(f)}
            takingOver={takingOver > 0}
            onPdf={(password) => void pdf(password)}
            pdfBusy={pdfBusy}
            madePdf={madePdf}
            onProtectionChosen={onProtectionChosen}
            onClose={close}
            onDiscard={discard}
            transfer={transferOf(session)}
            onLinkCopied={delivered(session)}
            {...(template ? { onTemplate: () => template('roles') } : {})}
          />
        )}
        {session && screen.kind === 'intro' && (
          <Card title="So läuft es ab">
            {roleLabel && (
              <p>
                Dieser Fragebogen ist für Sie vorbereitet. Sie füllen aus als:{' '}
                <strong>{roleLabel}</strong>.
              </p>
            )}
            <FlowSteps session={session} link={transferOf(session).kind === 'link'} />
            <div className="nav">
              <button
                type="button"
                className="primary"
                onClick={() => setScreen({ kind: 'interview' })}
              >
                Beginnen
              </button>
            </div>
          </Card>
        )}
        {session && screen.kind === 'interview' && (
          <InterviewScreen
            session={session}
            forms={registry.forms.map((form) => form.definition)}
            onSession={setSession}
            onBanner={setBanner}
            onTyped={setStepTyped}
            onSign={() => setScreen({ kind: 'sign' })}
            onPause={(current) => {
              setSession(leaveRole(current));
              setScreen({ kind: 'roles' });
            }}
            onSaveInterim={saveInterim}
            onSaveLink={linkPossible ? saveLink : undefined}
            onDiscard={discard}
            {...(template ? { onTemplate: () => template('interview') } : {})}
          />
        )}
        {session && screen.kind === 'sign' && (
          <SignatureScreen
            session={session}
            tracker={tracker}
            onBack={() => setScreen({ kind: 'interview' })}
            onSealed={(sealed, sealedRole, warnings) => {
              setSession(sealed);
              setScreen({ kind: 'done', role: sealedRole });
              setBanner(
                warnings.length > 0 ? { tone: 'warning', text: warnings.join(' ') } : undefined,
              );
            }}
          />
        )}
        {session && screen.kind === 'done' && (
          <DoneScreen
            session={session}
            role={screen.role}
            onOverview={() => setScreen({ kind: 'roles' })}
            onSaveInterim={saveInterim}
            onPdf={(password) => void pdf(password)}
            pdfBusy={pdfBusy}
            madePdf={madePdf}
            onProtectionChosen={onProtectionChosen}
            transfer={transferOf(session)}
            onLinkCopied={delivered(session)}
          />
        )}
        {session && linkPossible && (screen.kind === 'sign' || screen.kind === 'intro') && (
          <p className="pause">
            <SaveLinkButton onSave={() => saveLink(session)} />
          </p>
        )}
      </div>
      {savingLink && (
        <SaveLinkDialog
          transfer={savingLink.transfer}
          title={savingLink.session.form.definition.title}
          signing={screen.kind === 'sign'}
          choice={
            savedWith?.id === savingLink.session.questionnaire.questionnaireId
              ? savedWith.choice
              : undefined
          }
          onChoice={(choice) =>
            setSavedWith({ id: savingLink.session.questionnaire.questionnaireId, choice })
          }
          onCopied={delivered(savingLink.session)}
          onSaveInterim={saveInterim}
          onClose={() => setSavingLink(undefined)}
        />
      )}

      <footer className="footer">
        {APP_NAME} {APP_VERSION}
        {APP_CONFIG.kanzleiName ? ` · ${APP_CONFIG.kanzleiName}` : ''} · läuft vollständig auf
        diesem Gerät
        {session && (
          <>
            <br />
            Formular {session.form.definition.id} {session.form.definition.version}
            {describeRevised(session.form.definition)
              ? ` · ${describeRevised(session.form.definition)}`
              : ''}
          </>
        )}
        <LegalLinks />
        {TEST_AREA && <TesterInvite />}
      </footer>
    </main>
  );
}
