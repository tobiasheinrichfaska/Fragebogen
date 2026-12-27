// "Stammdaten-Link erstellen oder ändern" (Tobias 2026-11-03): every master datum of the forms in
// this app once, entered like in the interview, and the bookmark link it makes — for the employer
// on the start page, for a Mandant in the Kanzlei station. For a link that opens one form any other
// question of its preparing station can be added (Tobias 2026-12-26). Every entry says whether it is
// in the link, and what holds without it. The catalogue, the checks and what the values exclude come
// from the logic layer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config';
import { editValue } from '../logic/display';
import { latestForms, type FormRegistry, type RegisteredForm } from '../logic/formRegistry';
import { ISSUE_MESSAGES, issueMessage, type IssueBounds, type IssueCode } from '../logic/issues';
import {
  fieldOfKey,
  linkDataFor,
  masterDataRolesText,
  RETIRED_MASTER_DATA,
  storedValue,
  type MasterData,
} from '../logic/masterData';
import {
  catalogEntries,
  entriesOutside,
  masterDataCatalog,
  masterDataExclusions,
  masterDataInput,
  masterDataNotAsked,
  presettableEntries,
  unknownMasterDataKeys,
  withoutEntry,
  type MasterDataCatalog,
  type MasterDataEntry,
  type PresettableEntry,
} from '../logic/masterDataCatalog';
import {
  fragmentOf,
  MASTER_DATA_LINK_MAX_LENGTH,
  MASTER_DATA_LINK_MESSAGES,
  masterDataFragment,
  masterDataLinkBase,
  parseMasterDataFragment,
} from '../logic/masterDataLink';
import type { FieldValue, FormDefinition } from '../logic/model';
import { draftColumn, removeColumn } from '../logic/payrollDraft';
import { readPayroll } from '../logic/payrollTable';
import { Banner, type BannerMessage } from './common';
import { FieldInput } from './FieldInput';
import { PayrollColumns } from './PayrollColumns';
import { holdsEntry, isTextLike, rowAfterRemoval } from './fieldKinds';
import { MasterDataLink } from './MasterDataLink';
import { LINK_TYPED_LOST, useTyped } from './pendingCommit';
import { SearchSelect } from './SearchSelect';
import { contentMoved } from './strayClicks';

interface Props {
  registry: FormRegistry;
  /** The link the app was opened with: its values are the start. */
  initial?: MasterData;
  /** The form that link opens. */
  initialForm?: string;
  /** „Vorlage erstellen“: the entries come from a questionnaire; what of it stays out, by label. */
  template?: {
    personal: readonly string[];
    tables: readonly string[];
    otherCase: readonly string[];
  };
  /** Whether it holds entries that are in no copied link yet (stable: a state setter). */
  onTyped: (typed: boolean) => void;
}

/** Typed text for text-like entries, the chosen option or yes/no otherwise; null = no answer. */
type Inputs = Readonly<Record<string, unknown>>;

/** What the page holds, as typed or as a link read in gave it. */
interface Entries {
  /** Every master datum of the app's forms. */
  inputs: Inputs;
  /** Per form the single questions added for it (masterData.ts, `fieldKey`). */
  singles: Readonly<Record<string, Inputs>>;
  /** What this app does not know, e.g. from a newer version: stays in the link of `form` unchanged. */
  kept: { data: MasterData; form?: string | undefined };
}

function entriesOf(
  catalog: MasterDataCatalog,
  forms: readonly RegisteredForm[],
  record: MasterData = {},
  form?: string,
): Entries {
  const inputs = (entries: readonly MasterDataEntry[]) =>
    Object.fromEntries(
      entries.map(({ key, field }) => {
        const value = record[key];
        if (isTextLike(field)) return [key, editValue(field, value ?? null)];
        return [key, value === undefined ? null : storedValue(field, value)];
      }),
    );
  const single = singlesOf(forms, form).filter(({ key }) => Object.hasOwn(record, key));
  const known = new Set(single.map(({ key }) => key));
  const unknown = [
    ...unknownMasterDataKeys(catalog, record).filter(
      (key) => !Object.hasOwn(RETIRED_MASTER_DATA, key),
    ),
    ...Object.keys(record).filter((key) => fieldOfKey(key) !== undefined && !known.has(key)),
  ];
  return {
    inputs: inputs(catalogEntries(catalog)),
    singles: form === undefined ? {} : { [form]: inputs(single) },
    kept: { data: Object.fromEntries(unknown.map((key) => [key, record[key] ?? null])), form },
  };
}

const retiredIn = (record: MasterData = {}): string[] =>
  Object.entries(RETIRED_MASTER_DATA).flatMap(([key, label]) =>
    Object.hasOwn(record, key) ? [label] : [],
  );

/** The questions a link for this form may preselect besides the master data. */
function singlesOf(
  forms: readonly RegisteredForm[],
  form: string | undefined,
): readonly PresettableEntry[] {
  const opened = forms.find(({ definition }) => definition.id === form);
  return opened ? presettableEntries(opened.definition) : [];
}

const issueText = (issue: string, bounds?: IssueBounds) =>
  issue in ISSUE_MESSAGES ? issueMessage(issue as IssueCode, bounds) : 'Diese Angabe ist ungültig.';

/** Whether every entry holds the same in both; an emptied one is as good as one never filled. */
const sameInputs = (a: Inputs = {}, b: Inputs = {}) => {
  const held = (raw: unknown = null) => (holdsEntry(raw) ? JSON.stringify(raw) : 'null');
  return Object.keys({ ...a, ...b }).every((key) => held(a[key]) === held(b[key]));
};
const sameEntries = (a: Entries, b: Entries) =>
  sameInputs(a.inputs, b.inputs) &&
  sameInputs(a.kept.data, b.kept.data) &&
  Object.keys({ ...a.singles, ...b.singles }).every((form) =>
    sameInputs(a.singles[form], b.singles[form]),
  );

/** The select's value while nothing is chosen; no form id can be "#". */
const NOT_CHOSEN = '#';

/**
 * What a read link opens: its form while this app has it, the start page for a link without one;
 * undefined = still to choose.
 */
function opensOf(
  forms: readonly RegisteredForm[],
  data: MasterData | undefined,
  form: string | undefined,
): string | undefined {
  if (form !== undefined) {
    return forms.some((f) => f.definition.id === form) ? form : undefined;
  }
  return data === undefined ? undefined : '';
}

export function MasterDataLinkForm({ registry, initial, initialForm, template, onTyped }: Props) {
  const forms = useMemo(() => latestForms(registry), [registry]);
  // What the link opens is chosen first, then only that form's data are shown (Tobias 2026-11-05);
  // "" = the start page with the data of every form, undefined = not chosen yet.
  const [opens, setOpens] = useState(() => opensOf(forms, initial, initialForm));
  const catalog = useMemo(() => masterDataCatalog(forms), [forms]);
  const opened = forms.find((form) => form.definition.id === opens);
  const shown = useMemo(
    () => (opened ? masterDataCatalog([opened]) : opens === '' ? catalog : undefined),
    [catalog, opened, opens],
  );
  const [entries, setEntries] = useState(() => entriesOf(catalog, forms, initial, initialForm));
  const { inputs, singles, kept } = entries;
  // The entries as the link read in or copied last holds them: nothing is lost with them (audit
  // 2026-12-24). A copied link holds those of its own form only.
  const [linked, setLinked] = useState(entries);
  const typed = !sameEntries(entries, linked);
  useTyped(onTyped, typed);
  const added = (opened && singles[opened.definition.id]) ?? {};
  const copied = () => {
    const held = shown ? catalogEntries(shown).map(({ key }) => [key, inputs[key] ?? null]) : [];
    setLinked({
      inputs: { ...linked.inputs, ...(Object.fromEntries(held) as Inputs) },
      singles: opened ? { ...linked.singles, [opened.definition.id]: added } : linked.singles,
      kept,
    });
  };
  const [pasted, setPasted] = useState('');
  const [message, setMessage] = useState<BannerMessage | undefined>();
  // What an older link holds that no form asks for any more.
  const [retired, setRetired] = useState(() => retiredIn(initial));

  // Until a form is chosen all of it is shown; a single answer stays with its own form.
  const keptHere = opens === undefined ? kept.data : (linkDataFor(kept, opens) ?? {});
  const record: MasterData = { ...keptHere };
  const errors = new Map<string, string>();
  const single = useMemo(() => singlesOf(forms, opens), [forms, opens]);
  const chosen = single.filter(({ key }) => Object.hasOwn(added, key));
  const all = { ...inputs, ...added };
  for (const entry of shown ? [...catalogEntries(shown), ...chosen] : []) {
    const raw = all[entry.key] ?? null;
    if (!holdsEntry(raw)) continue;
    const result = masterDataInput(entry, raw);
    if (result.ok) {
      if (result.value !== null) record[entry.key] = result.value;
    } else errors.set(entry.key, issueText(result.issue, entry.field));
  }
  // Values of other forms' data stay out of this link — named, never dropped silently.
  const left = shown
    ? [
        ...entriesOutside(catalog, shown).filter(({ key }) => holdsEntry(inputs[key] ?? null)),
        ...Object.entries(singles).flatMap(([form, held]) =>
          form === opens
            ? []
            : singlesOf(forms, form).filter(({ key }) => holdsEntry(held[key] ?? null)),
        ),
      ].map((entry) => `${entry.question} (${entry.forms.join(', ')})`)
    : [];
  left.push(
    ...Object.keys(kept.data)
      .filter((key) => !Object.hasOwn(keptHere, key))
      .map((key) => `${key} (${kept.form ?? ''})`),
  );
  const link =
    opens !== undefined && errors.size === 0 && (Object.keys(record).length > 0 || opens !== '')
      ? masterDataFragment(record, opens === '' ? undefined : opens)
      : undefined;
  const filledIn = !shown ? [] : opened ? [opened] : forms;
  const effects = [
    ...masterDataExclusions(filledIn, record).map((exclusion) =>
      exclusion.kind === 'always'
        ? `${exclusion.form}: Mit diesen Vorbelegungen lässt sich der Fragebogen nicht abschließen und nicht weitergeben – ${exclusion.message}`
        : `${exclusion.form}: Je nach den Angaben zur Person lässt sich der Fragebogen nicht abschließen und nicht weitergeben – ${exclusion.message}`,
    ),
    ...masterDataNotAsked(filledIn, record).map(
      ({ form, question, when }) =>
        `${form}: Die Angabe zu „${question}“ wird nur eingetragen, wenn ${when}.`,
    ),
  ];
  // Neither every form nor every link carries master data.
  const roles = opened ? masterDataRolesText(opened.definition, record) : '';
  const filled =
    roles === ''
      ? ''
      : `; die Angaben aus dem Link werden eingetragen, sobald dort der Teil ${roles} geöffnet wird`;
  const base = masterDataLinkBase(location.href, APP_CONFIG.appAddress);

  const readPasted = () => {
    const parsed = parseMasterDataFragment(fragmentOf(pasted));
    if (!parsed.ok) {
      setMessage({
        tone: 'error',
        text: MASTER_DATA_LINK_MESSAGES[parsed.issue],
        detail: parsed.detail,
      });
      return;
    }
    if (!parsed.data) {
      setMessage({ tone: 'warning', text: 'Das ist kein Stammdaten-Link dieser App.' });
      return;
    }
    if (typed && !confirm(`${LINK_TYPED_LOST} Den eingefügten Link einlesen?`)) return;
    const now = opensOf(forms, parsed.data, parsed.form);
    const count = Object.keys(parsed.data).length;
    const read = entriesOf(catalog, forms, parsed.data, parsed.form);
    setEntries(read);
    setLinked(read);
    setRetired(retiredIn(parsed.data));
    setOpens(now);
    // The button is locked with the emptied box: the focus goes on to the next question.
    document.getElementById('master-opens')?.focus({ preventScroll: true });
    setPasted('');
    setMessage({
      tone: now === undefined ? 'warning' : 'success',
      text:
        (count === 0
          ? 'Link eingelesen: Er enthält keine Stammdaten.'
          : `Link eingelesen: ${count} ${count === 1 ? 'Angabe' : 'Angaben'}. Sie können sie jetzt ändern.`) +
        (now === undefined
          ? ' Das Formular, das der Link öffnet, gibt es in dieser App nicht – bitte wählen Sie, was der Link öffnen soll.'
          : ''),
    });
  };

  const set = (key: string, raw: unknown) =>
    setEntries({ ...entries, inputs: { ...inputs, [key]: raw } });

  return (
    <div className="master-link-form">
      {catalog.conflicts.length > 0 && (
        <Banner
          message={{
            tone: 'error',
            text: 'Die Formulare dieser App verstehen einige Angaben verschieden. Bitte diese Angaben nicht verwenden.',
            detail: catalog.conflicts,
          }}
        />
      )}
      {template && (
        <>
          <p>
            Die Vorlage ist ein Link mit Ihren bisherigen Antworten. Prüfen Sie unten, was er
            enthalten soll, und kopieren Sie ihn am Ende der Seite. Jedes Öffnen beginnt einen neuen
            Fragebogen; der jetzige bleibt unverändert. Was im Link steht, wird dort nicht mehr
            gefragt. Es steht in der Zusammenfassung und lässt sich ändern.
          </p>
          {template.personal.length > 0 && (
            <p className="muted">
              Nicht übernommen, weil es nur diese eine Person betrifft:{' '}
              {template.personal.join(', ')}.
            </p>
          )}
          {template.tables.length > 0 && (
            <p className="muted">
              Nicht übernommen, weil ein Link keine Tabellen aufnehmen kann:{' '}
              {template.tables.join(', ')}.
            </p>
          )}
          {template.otherCase.length > 0 && (
            <p className="muted">
              Nicht übernommen, weil ein Link diese Antwort bei der gewählten Art der Beschäftigung
              nicht aufnehmen kann; danach wird jedes Mal gefragt: {template.otherCase.join(', ')}.
            </p>
          )}
        </>
      )}
      {!template && (
        <>
          <p>
            In den Link gehören Angaben, die in jedem Fragebogen gleich sind, etwa zum Betrieb oder
            zur Kanzlei. Öffnet er ein bestimmtes Formular, können Sie auch Fragen vorbelegen, die
            Sie meistens gleich beantworten. Daten einzelner Personen gehören nicht hinein. Was Sie
            leer lassen, steht nicht im Link: Der Fragebogen fragt dann danach. Was im Link steht,
            wird nicht mehr gefragt. Es steht in der Zusammenfassung und lässt sich ändern.
          </p>
          <div className="master-entry">
            <label htmlFor="master-paste">Vorhandenen Link einfügen (optional)</label>
            <div className="master-link">
              <input
                id="master-paste"
                value={pasted}
                onChange={(event) => setPasted(event.target.value)}
                placeholder="https://…#stammdaten=1&…"
              />
              <button type="button" disabled={pasted.trim() === ''} onClick={readPasted}>
                Einlesen
              </button>
            </div>
          </div>
        </>
      )}
      {message && <Banner message={message} onClose={() => setMessage(undefined)} />}

      {!template && (
        <div className="master-entry">
          <label htmlFor="master-opens" className="master-question">
            Was soll der Link öffnen?
          </label>
          <select
            id="master-opens"
            value={opens ?? NOT_CHOSEN}
            onChange={(event) => setOpens(event.target.value)}
          >
            {opens === undefined && (
              <option value={NOT_CHOSEN} disabled>
                Bitte wählen …
              </option>
            )}
            {forms.map((form) => (
              <option key={form.definition.id} value={form.definition.id}>
                einen neuen Fragebogen „{form.definition.title}“
              </option>
            ))}
            <option value="">die Startseite (das Formular wählt man dort)</option>
          </select>
          <p className="help">
            Danach zeigt die Seite nur die Angaben, die dieses Formular nutzt; für die Startseite
            die aller Formulare. Der Link nennt nur das Formular, keine Fassung: Er öffnet immer die
            neueste Fassung, auch nach einer Aktualisierung der App.
          </p>
        </div>
      )}

      {shown?.groups.map((group) => (
        <div key={group.title} className="summary-section">
          <h3>{group.title}</h3>
          {group.entries.map((entry) => (
            <EntryInput
              key={entry.key}
              entry={entry}
              raw={inputs[entry.key] ?? null}
              error={errors.get(entry.key)}
              onChange={(raw) => set(entry.key, raw)}
            />
          ))}
        </div>
      ))}
      {opened && shown?.groups.length === 0 && (
        <p className="muted">
          „{opened.definition.title}“ hat keine Stammdaten. Ohne weitere Angaben öffnet der Link nur
          einen neuen Fragebogen.
        </p>
      )}
      {opened && single.length > 0 && (
        <SingleAnswers
          // Another form, other questions: nothing typed in the search box goes over.
          key={opened.definition.id}
          form={opened.definition}
          entries={single}
          inputs={added}
          errors={errors}
          onChange={(next) =>
            setEntries({ ...entries, singles: { ...singles, [opened.definition.id]: next } })
          }
        />
      )}

      {left.length > 0 && (
        <p className="muted">
          Nicht in diesem Link, weil sie zu anderen Formularen gehören: {left.join('; ')}.
        </p>
      )}

      {retired.length > 0 && (
        <p className="muted">
          Wird nicht mehr gefragt und steht deshalb nicht im neuen Link: {retired.join(', ')}. Der
          alte Link funktioniert weiter.
        </p>
      )}

      {Object.keys(keptHere).length > 0 && (
        <p className="muted">
          Der Link enthält weitere Angaben, die diese Version der App nicht kennt. Sie bleiben
          unverändert im Link: {Object.keys(keptHere).join(', ')}.{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              // The button goes with its sentence, and what follows moves up.
              contentMoved();
              document.getElementById('master-result')?.focus({ preventScroll: true });
              setEntries({ ...entries, kept: { ...kept, data: {} } });
            }}
          >
            Aus dem Link nehmen
          </button>
        </p>
      )}

      {effects.length > 0 && (
        <Banner
          message={{ tone: 'warning', text: 'Was diese Angaben bewirken:', detail: effects }}
        />
      )}

      <div className="summary-section">
        <h3 id="master-result" tabIndex={-1}>
          Ihr Link
        </h3>
        {opens === undefined && (
          <p className="muted">Wählen Sie zuerst, was der Link öffnen soll.</p>
        )}
        {errors.size > 0 && (
          <p className="field-error" role="alert">
            Bitte erst die markierten Angaben berichtigen.
          </p>
        )}
        {opens !== undefined && errors.size === 0 && link === undefined && (
          <p className="muted">Sobald eine Angabe ausgefüllt ist, erscheint hier der Link.</p>
        )}
        {link?.ok === false && (
          <p className="field-error" role="alert">
            {link.issue === 'tooLong'
              ? `Der Link wäre mit ${Number(link.detail[0]).toLocaleString('de-DE')} Zeichen zu lang, höchstens ${MASTER_DATA_LINK_MAX_LENGTH.toLocaleString('de-DE')} sind möglich. Bitte lange Texte kürzen oder Angaben herausnehmen.`
              : MASTER_DATA_LINK_MESSAGES[link.issue]}
          </p>
        )}
        {link?.ok && (
          <>
            {/* Also copied by hand, as the page asks when the browser refuses the button. */}
            <div onCopy={copied}>
              <MasterDataLink url={`${base}${link.fragment}`} onCopied={copied} />
            </div>
            <p className="muted">
              {link.fragment.length.toLocaleString('de-DE')} von{' '}
              {MASTER_DATA_LINK_MAX_LENGTH.toLocaleString('de-DE')} Zeichen. Legen Sie den Link als
              Lesezeichen an oder geben Sie ihn weiter.{' '}
              {opened
                ? `Geöffnet beginnt er einen neuen Fragebogen „${opened.definition.title}“${filled}.`
                : 'Geöffnet trägt er die Angaben in jeden neuen Fragebogen ein.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * „Weitere Angaben vorbelegen“ (Tobias 2026-12-26: „beliebige Informationen als Vorbelegung“): any other
 * question of the station that prepares this form, picked from a list, then an entry like the others.
 */
export function SingleAnswers({
  form,
  entries,
  inputs,
  errors,
  onChange,
}: {
  form: FormDefinition;
  /** Every question that can be added, in form order. */
  entries: readonly PresettableEntry[];
  /** Those added, by key. */
  inputs: Inputs;
  errors: ReadonlyMap<string, string>;
  onChange: (inputs: Inputs) => void;
}) {
  const [search, setSearch] = useState('');
  const added = entries.filter(({ key }) => Object.hasOwn(inputs, key));
  const more = entries.filter(({ key }) => !Object.hasOwn(inputs, key));
  // A new entry takes the focus, it may stand far above the list; so does the one that moves into the
  // place of a removed one, whose button goes with it.
  const focusAfterChange = useRef<string | undefined>(undefined);
  useEffect(() => {
    const target = focusAfterChange.current;
    if (target === undefined) return;
    focusAfterChange.current = undefined;
    document.getElementById(target)?.focus();
  }, [inputs]);
  const owners = new Set(entries.map(({ field }) => field.role));
  const parts = form.roles.filter(({ id }) => owners.has(id)).map(({ label }) => `„${label}“`);
  const remove = (key: string) => {
    const remaining = added.map((entry) => entry.key).filter((other) => other !== key);
    const neighbour = rowAfterRemoval(
      remaining,
      added.findIndex((entry) => entry.key === key),
    );
    focusAfterChange.current =
      neighbour === undefined ? 'master-more' : `master-${neighbour}-label`;
    contentMoved();
    onChange(Object.fromEntries(remaining.map((other) => [other, inputs[other]])));
  };
  return (
    <div className="summary-section">
      <h3 id="master-more" tabIndex={-1}>
        Weitere Angaben vorbelegen
      </h3>
      <p className="muted">
        Hier können Sie auch andere Fragen aus dem Teil {parts.join(' und ')} vorbelegen, die Sie
        meistens gleich beantworten. Kommt eine Frage nur in manchen Fällen, gilt die Vorbelegung
        dann. Bitte keine Daten einzelner Personen, zum Beispiel Name oder Geburtsdatum: Der Link
        bleibt in Lesezeichen und Nachrichten stehen.
      </p>
      {added.map((entry) => (
        <EntryInput
          key={entry.key}
          entry={entry}
          raw={inputs[entry.key] ?? null}
          error={errors.get(entry.key)}
          onChange={(raw) => onChange({ ...inputs, [entry.key]: raw })}
          onRemove={() => remove(entry.key)}
        />
      ))}
      {more.length > 0 && (
        <div className="master-entry">
          <label htmlFor="master-more-search">
            {added.length === 0 ? 'Frage hinzufügen' : 'Weitere Frage hinzufügen'}
          </label>
          <SearchSelect
            id="master-more-search"
            options={more.map(({ key, name, keywords }) => ({ value: key, label: name, keywords }))}
            text={search}
            onText={setSearch}
            onPick={({ value }) => {
              setSearch('');
              focusAfterChange.current = `master-${value}-label`;
              onChange({ ...inputs, [value]: null });
            }}
            placeholder="Stichwort eingeben"
          />
        </div>
      )}
    </div>
  );
}

export function EntryInput({
  entry,
  raw,
  error,
  onChange,
  onRemove,
}: {
  entry: MasterDataEntry;
  raw: unknown;
  error: string | undefined;
  onChange: (raw: unknown) => void;
  /** Only an entry the person added goes altogether. */
  onRemove?: () => void;
}) {
  const id = `master-${entry.key}`;
  const textLike = isTextLike(entry.field);
  const held = holdsEntry(raw);
  return (
    <div className="master-entry">
      <p id={`${id}-label`} className="master-question" tabIndex={-1}>
        {entry.question}
      </p>
      {entry.help !== undefined && <p className="help">{entry.help}</p>}
      {entry.field.type === 'payrollTable' ? (
        <WageTypes id={id} raw={raw} onChange={onChange} />
      ) : (
        <FieldInput
          field={entry.field}
          id={id}
          value={textLike ? undefined : (raw as FieldValue)}
          text={textLike && typeof raw === 'string' ? raw : ''}
          onText={onChange}
          onChoose={onChange}
          onSubmit={() => undefined}
          selectOnArrow
          {...(error === undefined ? {} : { errorId: `${id}-error` })}
        />
      )}
      <p className="clear-choice muted">
        {/* What holds without the entry was told nowhere (Tobias 2026-12-26: „Wie kann ich Einträge, die
            einen Standard haben, auslassen?“); a refused one says so itself. */}
        {error === undefined &&
          (held ? 'Kommt in den Link. ' : `Nicht im Link – ${withoutEntry(entry)}. `)}
        {onRemove ? (
          <button
            type="button"
            className="link"
            aria-describedby={`${id}-label`}
            onClick={onRemove}
          >
            Frage entfernen
          </button>
        ) : (
          held && (
            <button
              type="button"
              className="link"
              aria-describedby={`${id}-label`}
              onClick={() => {
                // The button goes with the answer: the focus stays at the question (audit 2026-12-24).
                document.getElementById(`${id}-label`)?.focus({ preventScroll: true });
                onChange(null);
              }}
            >
              Aus dem Link nehmen
            </button>
          )
        )}
      </p>
      {error !== undefined && (
        <p className="field-error" role="alert" id={`${id}-error`}>
          {error}
        </p>
      )}
      {entry.forms.length > 1 && <p className="muted">Genutzt in: {entry.forms.join(', ')}</p>}
    </div>
  );
}

/** The columns of the payroll table, the only thing of it a link holds. */
function WageTypes({
  id,
  raw,
  onChange,
}: {
  id: string;
  raw: unknown;
  onChange: (raw: unknown) => void;
}) {
  const columns = readPayroll(raw).columns.map(draftColumn);
  const change = (next: readonly { number: string }[]) =>
    onChange(
      next.length === 0
        ? null
        : {
            columns: next.map((one) => ({ ...one, number: one.number === '' ? null : one.number })),
            rows: [],
          },
    );
  return (
    <PayrollColumns
      id={id}
      columns={columns}
      onChange={change}
      onRemove={(column) => {
        change(removeColumn({ columns, rows: [] }, column.id).columns);
        return true;
      }}
    />
  );
}
