// Station Kanzlei (step 9): read many files at once, see them grouped by questionnaire, decide what
// the app must not decide itself (which questionnaires belong together, which version counts),
// see contradictions and gaps, and write the merged result — PDF for the files, JSON for
// the next run. All rules are in logic/kanzlei.ts and logic/merge.ts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_VERSION } from '../appInfo';
import { EXPORT_MAPPINGS, PAYROLL_FORMAT } from '../config';
import { downloadFile } from '../io/files';
import { buildPackage, packageText } from '../logic/dataPackage';
import { proposalLine, RARE_CASE } from '../logic/derivations';
import { displayValue } from '../logic/display';
import { mappingFor } from '../logic/exportMapping';
import { fileNameFor } from '../logic/fileNames';
import { fieldLabelIn, fieldsById } from '../logic/form';
import type { FormRegistry } from '../logic/formRegistry';
import { hintLine } from '../logic/hints';
import { joinOffers, type JoinCandidate, type JoinOffer } from '../logic/joining';
import {
  addToInbox,
  completeText,
  decide,
  decisionsOfGroup,
  describeDecision,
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
  type TypedPerGroup,
} from '../logic/kanzlei';
import {
  MERGE_CONFLICT_MESSAGES,
  MERGE_NOTE_MESSAGES,
  type MergeConflict,
  type MergeGroup,
} from '../logic/merge';
import type { MasterData } from '../logic/masterData';
import type { FormDefinition, MergeDecision } from '../logic/model';
import { blockerLine } from '../logic/requirements';
import { sessionFromFile } from '../logic/session';
import { formatLocalDateTime } from '../logic/time';
import { transferFragmentsIn } from '../logic/transferLink';
import { Banner, Card, type BannerMessage } from './common';
import { FormView } from './FormView';
import { LugExport, type HandOverEntries } from './LugExport';
import { MasterDataLinkForm } from './MasterDataLinkForm';
import { PayrollImportCard, type MonthEntries } from './PayrollImportCard';
import { useCardFocus } from './focus';
import { usePasswordDialog } from './usePasswordDialog';
import {
  createPdf,
  namesFile,
  openAnyFile,
  openPastedLink,
  unreadableFile,
  type Received,
} from './pdfActions';
import { errorLink } from './fieldKinds';
import { withDetail } from '../logic/issues';

interface Props {
  registry: FormRegistry;
  /** The master-data link the app was opened with, as the start of a Mandant's link. */
  remembered?: MasterData;
  /** The form that link opens. */
  rememberedForm?: string;
  /** Inputs prepared by a start point of the test area. */
  initialInbox?: Inbox;
  /**
   * Whether files of this visit are read in, partly read (photos of a print-out) or still being
   * read: they are lost when the station is left.
   */
  onFilled: (filled: boolean) => void;
  /** Whether the form of the Stammdaten-Link holds entries that are in no copied link yet. */
  onLinkTyped: (typed: boolean) => void;
  onBack: () => void;
}

/** A file or a pasted link to read; `codes`: the QR codes of the photos read so far. */
interface Source {
  name: string;
  open: (codes: readonly Uint8Array[]) => Promise<Received>;
}

interface FileReport {
  name: string;
  message: BannerMessage;
}

/** A report whose file goes into the inbox, if it holds a questionnaire. */
interface ReadFile extends FileReport {
  entry?: InboxFile;
}

/** What writing a group's PDF or JSON led to, and the state of the group it was written from. */
interface Written {
  questionnaireId: string;
  state: string;
  kind: 'pdf' | 'json';
  message: BannerMessage;
}

const PRINT_OUT_COMPLETE: BannerMessage = {
  tone: 'info',
  text: 'Dieser Ausdruck ist schon vollständig eingelesen; diese Datei wird nicht mehr gebraucht.',
};

const READ_ALREADY: BannerMessage = {
  tone: 'info',
  text: 'Das ist schon eingelesen und zählt einmal.',
};

const PART_STATUS = {
  signed: 'unterschrieben',
  sealed: 'abgeschlossen',
  draft: 'Entwurf',
} as const;

/** What a group consists of: its files and the decisions that concern it. */
function groupState(group: MergeGroup, inbox: Inbox): string {
  return JSON.stringify([
    group.questionnaireId,
    filesOfGroup(group, inbox).map((file) => file.fileSha256),
    decisionsOfGroup(group, inbox),
  ]);
}

/**
 * The inbox with the files just read, and their reports. Only a file in this inbox counts as read
 * already: one removed while the files were read was reported so and was in no inbox (audit
 * 2026-12-25).
 */
function takeIn(inbox: Inbox, added: readonly ReadFile[]) {
  let next = inbox;
  const reports = added.map(({ entry, ...report }): FileReport => {
    if (entry === undefined) return report;
    const fresh = addToInbox(next, entry);
    next = fresh.inbox;
    return fresh.duplicate ? { ...report, message: READ_ALREADY } : report;
  });
  return { inbox: next, reports };
}

export function KanzleiScreen({
  registry,
  remembered,
  rememberedForm,
  initialInbox,
  onFilled,
  onLinkTyped,
  onBack,
}: Props) {
  const [inbox, setInbox] = useState<Inbox>(initialInbox ?? EMPTY_INBOX);
  // The inbox as it is now, for files whose reading began earlier.
  const currentInbox = useRef(inbox);
  useEffect(() => {
    currentInbox.current = inbox;
  }, [inbox]);
  const [reports, setReports] = useState<FileReport[]>(() =>
    (initialInbox?.files ?? []).map((file) => ({
      name: file.name,
      message: {
        tone: 'info',
        text: 'Vorbereiteter Eingang aus dem Testbereich – nicht aus einer Datei gelesen.',
      },
    })),
  );
  // Folded while every file was read; what needs a look is never hidden (audit 2026-12-24).
  const [reportsOpen, setReportsOpen] = useState(false);
  const [collected, setCollected] = useState<Uint8Array[]>([]);
  // The print-outs put together from photos, with the file that completed each.
  const printOuts = useRef(new Map<string, string>());
  const [viewing, setViewing] = useState<string | undefined>();
  // What writing a group's files led to, shown in its card at the pressed button (audit 2026-12-24).
  // Only for the state of the group it was written from: a refusal is over once the missing part came.
  // One per card and kind of file: on a touch device a PDF is only in its message (audit 2026-12-25).
  const [written, setWritten] = useState<readonly Written[]>([]);
  // What was typed for the hand-over, per mapping and group.
  const [entries, setEntries] = useState<Readonly<Record<string, TypedPerGroup<HandOverEntries>>>>(
    {},
  );
  // The same for the values of a month; the adviser number is that of the Kanzlei, for every report.
  const [months, setMonths] = useState<TypedPerGroup<MonthEntries>>({});
  const [advisor, setAdvisor] = useState('');
  const [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState('');
  const [noLink, setNoLink] = useState(false);
  const linksRead = useRef(0);
  const { dialog: passwordDialog, ask: askPassword } = usePasswordDialog();
  const keepFocus = useCardFocus();
  const input = useRef<HTMLInputElement>(null);
  const merged = useMemo(() => mergeInbox(inbox, registry), [inbox, registry]);
  const forms = useMemo(() => inboxRegistry(registry, inbox), [inbox, registry]);
  const offers = useMemo(() => joinOffers(merged, inbox, forms), [merged, inbox, forms]);
  const fileName = (sha: string) => inbox.files.find((f) => f.fileSha256 === sha)?.name ?? sha;

  // Leaving also loses the QR codes of photos read so far and a file still being read.
  const filled = (inbox !== initialInbox && inbox.files.length > 0) || collected.length > 0 || busy;
  useEffect(() => onFilled(filled), [onFilled, filled]);

  const addFiles = (files: readonly File[]) =>
    addSources(
      files.map((file) => ({
        name: file.name,
        open: (codes) => openAnyFile(file, registry, codes, askPassword),
      })),
    );

  /** The links of the pasted text, the message around them included (Tobias 2026-12-26). */
  const addLinks = () => {
    const fragments = transferFragmentsIn(pasted);
    setNoLink(fragments.length === 0);
    if (fragments.length === 0) return;
    setPasted('');
    void addSources(
      fragments.map((fragment) => {
        const name = `Link ${(linksRead.current += 1)}`;
        return { name, open: () => openPastedLink(fragment, name, registry, askPassword) };
      }),
    );
  };

  const addSources = async (sources: readonly Source[]) => {
    setBusy(true);
    let codes = collected;
    const added: ReadFile[] = [];
    try {
      // One after the other: photos of one print-out add up their QR codes.
      for (const file of sources) {
        let opened: Received;
        try {
          opened = await file.open(codes);
        } catch (error) {
          // A file that cannot be read is reported and the next one is still read (cycle 5, 12).
          added.push({ name: file.name, message: unreadableFile(error) });
          continue;
        }
        const { result, fileSha256, received } = opened;
        // A spare photo of a print-out whose questionnaire is in the inbox adds nothing.
        const completedBy = printOuts.current.get(result.printOut ?? '');
        if (
          result.kind === 'partial' &&
          [...currentInbox.current.files, ...added.flatMap((report) => report.entry ?? [])].some(
            (entry) => entry.fileSha256 === completedBy,
          )
        ) {
          added.push({ name: file.name, message: PRINT_OUT_COMPLETE });
          continue;
        }
        // A file between two photos of one print-out leaves their codes (audit 2026-12-23).
        codes = result.collected ?? codes;
        if (result.kind !== 'session' || fileSha256 === undefined) {
          added.push({ name: file.name, message: result.message });
          continue;
        }
        const { questionnaire, form, origin } = result.session;
        const entry: InboxFile = {
          name: file.name,
          fileSha256,
          questionnaire,
          form,
          origin,
          received,
        };
        if (result.printOut !== undefined) printOuts.current.set(result.printOut, fileSha256);
        added.push({ name: file.name, message: result.message, entry });
      }
    } finally {
      // Added to the inbox as it is now: a decision or removal made while the files were read stays
      // (audit 2026-11-14: the inbox of the start was put back).
      const taken = takeIn(currentInbox.current, added);
      setInbox(taken.inbox);
      setCollected(codes);
      setReports((current) => [...current, ...taken.reports]);
      const toCheck = taken.reports.some(
        (r) => r.message.tone === 'error' || r.message.tone === 'warning',
      );
      if (toCheck || codes.length > 0) setReportsOpen(true);
      setBusy(false);
    }
  };

  // Writing the PDF stands the page still for seconds: locked meanwhile, so a second click does not
  // write a second PDF (audit 2026-11-14).
  // The group whose PDF is being written; the others' buttons are locked too, but keep their label.
  const [writing, setWriting] = useState<string | undefined>();
  const write = async (group: MergeGroup, kind: 'pdf' | 'json') => {
    if (writing !== undefined) return;
    const { questionnaireId } = group;
    const state = groupState(group, inbox);
    const setBanner = (message: BannerMessage) =>
      setWritten((now) => [
        ...now.filter(
          (w) => w.questionnaireId !== questionnaireId || (w.state === state && w.kind !== kind),
        ),
        { questionnaireId, state, kind, message },
      ]);
    const result = withKanzleiReceipts(group, inbox, APP_VERSION);
    const form = result && forms.byHash(result.questionnaire.form.definitionHash);
    if (!result || !form) {
      setBanner({ tone: 'error', text: 'Für diesen Fragebogen fehlt die Formulardefinition.' });
      return;
    }
    const refused = result.refused.map((r) => `${r.fileName}: ${r.reason}`);
    const origin = registry.byHash(form.definitionHash) ? 'published' : 'embedded';
    if (kind === 'json') {
      downloadFile(
        fileNameFor(form.definition.id, result.questionnaire.questionnaireId, 'merged'),
        packageText(buildPackage(result.questionnaire, form)),
        'application/json',
      );
      setBanner({
        tone: refused.length > 0 ? 'warning' : 'success',
        text: 'Daten der Zusammenführung gespeichert (mit Eingangsvermerken der Kanzlei).',
        detail: refused,
      });
      return;
    }
    const first = filesOfGroup(group, inbox)[0];
    const session = sessionFromFile(
      { questionnaire: result.questionnaire, form, origin },
      {
        local: first?.received.local ?? '',
        utc: first?.received.utc ?? '',
        source: 'file',
      },
    );
    setWriting(group.questionnaireId);
    try {
      // Paint „PDF wird erstellt …“ before the work blocks the page.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const created = await createPdf(session, { forFiling: true });
      setBanner({
        ...created.message,
        detail: [...(created.message.detail ?? []), ...refused],
      });
    } finally {
      setWriting(undefined);
    }
  };

  return (
    <>
      {passwordDialog}
      <Card title="Kanzlei: Eingänge zusammenführen">
        <p>
          Lesen Sie alle PDFs, Zwischenstände oder Fotos ein, die zu den Fragebögen eingegangen sind
          – auch mehrere auf einmal. Die App ordnet sie nach Fragebogen, prüft jede Fassung und
          entscheidet nie selbst, wenn etwas nicht eindeutig ist.
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.json,application/pdf,application/json,image/*"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            if (files.length > 0) void addFiles(files);
          }}
        />
        <div className="nav">
          <button type="button" className="link" onClick={onBack}>
            Zur Startseite
          </button>
          <button
            type="button"
            className="primary"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) input.current?.click();
            }}
          >
            {busy ? 'Wird gelesen …' : 'Dateien hinzufügen …'}
          </button>
        </div>
        <form
          className="paste-link"
          onSubmit={(event) => {
            event.preventDefault();
            // The second click of a double click finds the box emptied by the first.
            if (!busy && pasted.trim() !== '') addLinks();
          }}
        >
          <label htmlFor="kanzlei-link">Oder einen Link zur Weitergabe einfügen</label>
          <div className="master-link">
            <textarea
              id="kanzlei-link"
              rows={2}
              value={pasted}
              spellCheck={false}
              placeholder="https://…#weitergabe=…"
              onChange={(event) => {
                setPasted(event.target.value);
                setNoLink(false);
              }}
              {...(noLink ? errorLink('kanzlei-link-error') : {})}
            />
            <button type="submit" aria-disabled={busy || pasted.trim() === ''}>
              Link einlesen
            </button>
          </div>
          {noLink && (
            <p className="field-error" role="alert" id="kanzlei-link-error">
              Darin steht kein Link zur Weitergabe. Bitte den ganzen Link einfügen; er enthält
              „#weitergabe=“.
            </p>
          )}
        </form>
        {reports.length > 0 && (
          <details
            className="file-reports"
            open={reportsOpen}
            onToggle={(event) => setReportsOpen(event.currentTarget.open)}
          >
            <summary>Prüfergebnis je Datei ({reports.length})</summary>
            {reports.map((report, i) => (
              <Banner
                key={`${report.name}-${i}`}
                message={
                  namesFile(report.message, report.name)
                    ? report.message
                    : { ...report.message, text: `${report.name}: ${report.message.text}` }
                }
              />
            ))}
          </details>
        )}
        {inbox.files.length > 0 && (
          <ul className="inbox">
            {inbox.files.map((file) => (
              <li key={file.fileSha256}>
                <span>
                  {file.name}
                  <span className="muted">
                    {' '}
                    · {file.form.definition.title} {file.form.definition.version} · Fragebogen{' '}
                    {file.questionnaire.questionnaireId.slice(0, 8)}
                    {file.origin === 'embedded' ? ' · Formular nur aus der Datei' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={(event) => {
                    keepFocus(event.currentTarget);
                    setInbox(removeFromInbox(inbox, file.fileSha256));
                  }}
                >
                  entfernen
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Stammdaten-Link für einen Mandanten">
        <details className="master-link-form">
          <summary>Stammdaten-Link erstellen oder ändern</summary>
          <MasterDataLinkForm
            registry={registry}
            onTyped={onLinkTyped}
            {...(remembered ? { initial: remembered } : {})}
            {...(rememberedForm === undefined ? {} : { initialForm: rememberedForm })}
          />
        </details>
      </Card>

      {merged.proposals.length > 0 && (
        <Card title="Gehören diese Fragebögen zusammen?">
          <p className="muted">
            Sie haben keine gemeinsame ID, stimmen aber in einigen Angaben überein. Bitte nur
            zusammenführen, wenn es dieselbe Person und derselbe Vorgang ist.
          </p>
          <ul className="roles">
            {merged.proposals.map((proposal) => (
              <li key={proposal.questionnaireIds.join('-')} className="role">
                <span>
                  Fragebogen {proposal.questionnaireIds.map((id) => id.slice(0, 8)).join(' und ')}
                  <span className="state">Übereinstimmend: {proposal.matchKeys.join(', ')}</span>
                </span>
                <button
                  type="button"
                  onClick={(event) => {
                    keepFocus(event.currentTarget);
                    setInbox(
                      decide(inbox, {
                        kind: 'link',
                        questionnaireIds: [...proposal.questionnaireIds],
                      }),
                    );
                  }}
                >
                  Zusammenführen
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {merged.groups.map((group) => {
        const groupFiles = filesOfGroup(group, inbox);
        // Same form for every file of a group, else it is a formMismatch conflict.
        const definition = forms.byHash(groupFiles[0]?.form.definitionHash ?? '')?.definition;
        const title = definition?.title ?? 'Fragebogen';
        const decisions = decisionsOfGroup(group, inbox);
        const state = groupState(group, inbox);
        const { questionnaire } = group;
        const ready = questionnaire !== undefined;
        const complete = completeText(group);
        const offer = offers.get(group.questionnaireId);
        return (
          <Card
            key={group.questionnaireId}
            title={`${title} · ${group.questionnaireId.slice(0, 8)}`}
          >
            <p id={cardId(group.questionnaireId)} className="muted">
              {groupFiles.length} Datei(en)
              {group.sourceIds.length > 1
                ? ` · zusammengeführt aus ${group.sourceIds.map((id) => id.slice(0, 8)).join(', ')}`
                : ''}
            </p>
            {group.conflicts.map((conflict, i) => (
              <ConflictView
                key={`${conflict.code}-${conflict.role ?? ''}-${i}`}
                conflict={conflict}
                group={group}
                definition={definition}
                fileName={fileName}
                onChoose={(decision, pressed) => {
                  keepFocus(pressed);
                  setInbox(decide(inbox, decision, group.sourceIds));
                }}
              />
            ))}
            {group.notes.length > 0 && (
              <Banner
                message={{
                  tone: 'info',
                  text: 'Hinweise zur Zusammenführung:',
                  detail: group.notes.map((note) =>
                    withDetail(MERGE_NOTE_MESSAGES[note.code], note.detail),
                  ),
                }}
              />
            )}
            {group.contradictions.length > 0 && (
              <Banner
                message={{
                  tone: 'warning',
                  text: 'Widersprüche:',
                  detail: group.contradictions.map((c) => c.message),
                }}
              />
            )}
            {group.rareCase && <Banner message={{ tone: 'warning', text: RARE_CASE }} />}
            {group.derivations.length > 0 && (
              <Banner
                message={{
                  tone: 'info',
                  text: 'Vorschläge (die App entscheidet nicht – bitte prüfen):',
                  detail: group.derivations.map(proposalLine),
                }}
              />
            )}
            {group.hints.length > 0 && (
              <Banner
                message={{
                  tone: 'info',
                  text: 'Prüfhinweise:',
                  detail: group.hints.map(hintLine),
                }}
              />
            )}
            {ready && group.gaps.length > 0 && (
              <Banner
                message={{
                  tone: 'warning',
                  text: 'Es fehlt noch:',
                  detail: group.gaps.map(blockerLine),
                }}
              />
            )}
            {offer && (
              <JoinOfferView
                offer={offer}
                onJoin={(candidate, pressed) => {
                  const questionnaireIds = [
                    group.questionnaireId,
                    candidate.questionnaireId,
                  ].sort();
                  // The joined questionnaire goes on in the card of the smaller id.
                  keepFocus(pressed, document.getElementById(cardId(questionnaireIds[0] ?? '')));
                  setInbox(decide(inbox, { kind: 'link', questionnaireIds }));
                }}
              />
            )}
            {complete && (
              <Banner
                message={{ tone: complete.toClarify ? 'info' : 'success', text: complete.text }}
              />
            )}
            {decisions.length > 0 && (
              <div className="decisions">
                <h3>Ihre Entscheidungen</h3>
                <ul>
                  {decisions.map((decision) => (
                    <li key={JSON.stringify(decision)}>
                      {describeDecision(decision, definition, inbox, group)}{' '}
                      <button
                        type="button"
                        className="link"
                        onClick={(event) => {
                          keepFocus(event.currentTarget);
                          setInbox(withdraw(inbox, decision));
                        }}
                      >
                        zurücknehmen
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {written
              .filter((w) => w.state === state)
              .map((w) => (
                <Banner
                  key={w.kind}
                  message={w.message}
                  onClose={() => setWritten((now) => now.filter((other) => other !== w))}
                />
              ))}
            {ready && (
              <div className="nav">
                <button
                  type="button"
                  onClick={() =>
                    setViewing(
                      viewing === group.questionnaireId ? undefined : group.questionnaireId,
                    )
                  }
                >
                  {viewing === group.questionnaireId ? 'Formular schließen' : 'Formular ansehen'}
                </button>
                <button
                  type="button"
                  disabled={writing !== undefined}
                  onClick={() => void write(group, 'json')}
                >
                  Daten speichern (JSON)
                </button>
                <button
                  type="button"
                  className="primary"
                  aria-disabled={writing !== undefined}
                  onClick={() => void write(group, 'pdf')}
                >
                  {writing === group.questionnaireId ? 'PDF wird erstellt …' : 'PDF zur Ablage'}
                </button>
              </div>
            )}
            {viewing === group.questionnaireId && group.questionnaire && definition && (
              <FormView questionnaire={group.questionnaire} definition={definition} />
            )}
            {questionnaire &&
              definition &&
              EXPORT_MAPPINGS.filter((mapping) => mappingFor(mapping, definition)).map(
                (mapping) => (
                  <LugExport
                    key={mapping.title}
                    questionnaire={questionnaire}
                    definition={definition}
                    mapping={mapping}
                    entries={typedForGroup(entries[mapping.title], group)}
                    onEntries={(typed) =>
                      setEntries({
                        ...entries,
                        [mapping.title]: withTyped(entries[mapping.title], group, typed),
                      })
                    }
                  />
                ),
              )}
            {questionnaire && definition && PAYROLL_FORMAT?.form === definition.id && (
              <PayrollImportCard
                questionnaire={questionnaire}
                definition={definition}
                format={PAYROLL_FORMAT}
                advisor={advisor}
                onAdvisor={setAdvisor}
                entries={typedForGroup(months, group)}
                onEntries={(typed) => setMonths(withTyped(months, group, typed))}
              />
            )}
          </Card>
        );
      })}
    </>
  );
}

const cardId = (questionnaireId: string) => `fragebogen-${questionnaireId}`;

/** The other questionnaires that hold the missing part; which of them belongs to it a human decides. */
function JoinOfferView({
  offer,
  onJoin,
}: {
  offer: JoinOffer;
  onJoin: (candidate: JoinCandidate, pressed: HTMLElement) => void;
}) {
  const list = (candidates: readonly JoinCandidate[]) => (
    <ul className="roles">
      {candidates.map((candidate) => (
        <li key={candidate.questionnaireId} className="role">
          <div>
            <strong>{candidate.who === '' ? 'Ohne Namen' : candidate.who}</strong>
            <span className="state">
              {candidate.parts.join(', ')} · Fragebogen {candidate.questionnaireId.slice(0, 8)} ·{' '}
              {candidate.files.join(', ')}
            </span>
            {candidate.agreeing.length > 0 && (
              <span className="state">Übereinstimmend: {candidate.agreeing.join(', ')}</span>
            )}
            {candidate.differing.map((line, i) => (
              <span key={i} className="state">
                {line}
              </span>
            ))}
            {candidate.obstacle !== undefined && <p>{candidate.obstacle}</p>}
          </div>
          {candidate.obstacle === undefined && (
            <button type="button" onClick={(event) => onJoin(candidate, event.currentTarget)}>
              Zusammenführen
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="join-offer">
      <h3>Liegt der fehlende Teil in einem anderen Fragebogen?</h3>
      {[...offer.near, ...offer.others].some((one) => one.obstacle === undefined) && (
        <p className="muted">
          Bitte nur zusammenführen, wenn es dieselbe Person und derselbe Vorgang ist. Das lässt sich
          wieder zurücknehmen.
        </p>
      )}
      {offer.near.length > 0 && list(offer.near)}
      {offer.others.length > 0 && (
        <details>
          <summary>Fragebögen ohne übereinstimmenden Namen ansehen ({offer.others.length})</summary>
          {list(offer.others)}
        </details>
      )}
      {offer.more > 0 && (
        <p className="muted">
          {offer.more} weitere sind hier nicht genannt. Gehört der fehlende Teil dazu, bitte nur die
          beiden Dateien einlesen, die zusammengehören.
        </p>
      )}
    </div>
  );
}

function ConflictView({
  conflict,
  group,
  definition,
  fileName,
  onChoose,
}: {
  conflict: MergeConflict;
  group: MergeGroup;
  definition: FormDefinition | undefined;
  fileName: (sha: string) => string;
  onChoose: (decision: MergeDecision, pressed: HTMLElement) => void;
}) {
  const fields = definition ? fieldsById(definition) : new Map();
  const role = conflict.role;
  return (
    <div className="conflict">
      <Banner
        message={{
          tone: 'error',
          text: MERGE_CONFLICT_MESSAGES[conflict.code],
          detail: conflict.detail,
        }}
      />
      {conflict.candidates.length > 0 && (
        <table className="compare">
          <thead>
            <tr>
              <th>Angabe</th>
              {/* The version's own number, as the note after the choice names it. */}
              {conflict.candidates.map((candidate, i) => (
                <th key={i}>
                  Fassung {candidate.version}: {PART_STATUS[candidate.status]} am{' '}
                  {formatLocalDateTime(candidate.signedAtLocal)}
                  <span className="muted"> aus {candidate.sources.map(fileName).join(', ')}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {conflict.comparison.map((row) => {
              const field = fields.get(row.fieldId);
              return (
                <tr key={row.fieldId}>
                  <th scope="row">{fieldLabelIn(fields, row.fieldId)}</th>
                  {row.values.map((value, i) => (
                    <td key={i}>{field ? displayValue(field, value) : JSON.stringify(value)}</td>
                  ))}
                </tr>
              );
            })}
            {conflict.code === 'versionConflict' && role !== undefined && (
              <tr>
                <th scope="row" />
                {conflict.candidates.map((candidate) => (
                  <td key={candidate.contentHash}>
                    <button
                      type="button"
                      onClick={(event) =>
                        onChoose(
                          {
                            kind: 'chooseVersion',
                            questionnaireId: group.questionnaireId,
                            role,
                            contentHash: candidate.contentHash,
                          },
                          event.currentTarget,
                        )
                      }
                    >
                      Diese Fassung gilt
                    </button>
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
