// Feedback and focus on screen, audit 2026-12-23 cycle 5 (findings 4, 5, 6, 12, 13): "kopiert" only
// for the text shown, the link screen's error tied to its input, the focus after a removed row, the
// Kanzlei's reading never stuck on "Wird gelesen …", repeated lines of a message all shown. Rendered
// to markup or read from the source; the screens themselves are in tests/e2e.
import { readFileSync } from 'node:fs';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FieldDefinition } from '../../src/logic/model';
import type { MasterDataEntry } from '../../src/logic/masterDataCatalog';
import { normalizeRows } from '../../src/logic/normalize';
import { createQuestionnaire, currentPart } from '../../src/logic/questionnaire';
import { answer, enterRole, startSession, stepsFor, type Session } from '../../src/logic/session';
import { copyFeedback, keyedLines, rowAfterRemoval, typedSince } from '../../src/ui/fieldKinds';
import { FieldInput } from '../../src/ui/FieldInput';
import { InterviewScreen } from '../../src/ui/InterviewScreen';
import { EntryInput } from '../../src/ui/MasterDataLinkForm';
import { unreadableFile } from '../../src/ui/pdfActions';
import { ResumeOffer } from '../../src/ui/ResumeOffer';
import { TableStep } from '../../src/ui/TableStep';
import { TransferLinkSection } from '../../src/ui/TransferLinkSection';
import { registeredFrom } from '../support/formFiles';
import { QUESTIONNAIRE_ID, tableForm } from '../support/sample';

// Keeps what the calendar was given, so that a test can tap a day.
const calendar = vi.hoisted(() => ({ tap: undefined as ((raw: string[]) => void) | undefined }));
vi.mock('../../src/ui/CalendarInput', () => ({
  CalendarInput: (props: { onChoose: (raw: string[]) => void }) => {
    calendar.tap = props.onChoose;
    return null;
  },
}));

const source = (name: string) => readFileSync(`src/ui/${name}`, 'utf8');
const noop = () => undefined;

describe('copy feedback (finding 4)', () => {
  it('shows the outcome for the text that was copied', () => {
    expect(copyFeedback({ text: 'abc', outcome: 'ok' }, 'abc')).toBe('ok');
    expect(copyFeedback({ text: 'abc', outcome: 'manual' }, 'abc')).toBe('manual');
  });

  it('shows nothing once the text changed, e.g. after "Neues Kennwort"', () => {
    expect(copyFeedback({ text: 'alt', outcome: 'ok' }, 'neu')).toBeUndefined();
    expect(copyFeedback(undefined, 'neu')).toBeUndefined();
  });

  it('is what the copy button shows, with the text each attempt was for', () => {
    const link = source('MasterDataLink.tsx');
    expect(link).toContain('copyFeedback(copied, url)');
    expect(link).toContain("setCopied({ text: url, outcome: 'ok' })");
    expect(link).toContain("setCopied({ text: url, outcome: 'manual' })");
    expect(link).not.toMatch(/copied === '/);
  });
});

// Audit 2026-12-25: with every part done the link still went to „die Person, die als Nächstes ausfüllt“.
describe('whom a link to pass on is for', () => {
  const markup = (recipient: string | undefined, interim = false) =>
    renderToStaticMarkup(
      createElement(TransferLinkSection, {
        transfer: {
          kind: 'link',
          url: 'https://fragebogen.test/#x',
          base: 'https://fragebogen.test/',
          questionnaire: createQuestionnaire(QUESTIONNAIRE_ID, tableForm()),
          interim,
        },
        title: 'Beispiel',
        recipient,
        choice: undefined,
        onRequest: noop,
        onLinkCopied: noop,
      }),
    );

  it('is the next person while someone fills in, then the recipient of the form', () => {
    expect(markup(undefined)).toContain('nur an Personen, für die sie bestimmt sind.');
    expect(markup('Lohnabrechnende Stelle')).toContain('nur an: Lohnabrechnende Stelle.');
    expect(markup('Lohnabrechnende Stelle')).not.toContain('als Nächstes');
  });

  // Audit 2026-12-25: „… unterschrieben ist damit noch nichts“ stood right under a signature just given.
  it('says of an interim state what stays open and what is done, true for both', () => {
    const text = markup(undefined, true);
    expect(text).not.toContain('noch nichts');
    expect(text).toContain('abgeschlossene und unterschriebene Teile gehen unverändert mit');
  });
});

// Audit 2026-12-25: nothing is kept while the offer is open (resumeAction), and nobody said so; the
// questionnaire begun below it was lost with the tab.
describe('the offer of an interrupted questionnaire', () => {
  const markup = (otherOpen: boolean) =>
    renderToStaticMarkup(
      createElement(ResumeOffer, {
        record: {
          title: 'Test',
          savedAt: '2026-12-24T10:00:00.000Z',
        } as ComponentProps<typeof ResumeOffer>['record'],
        otherOpen,
        onContinue: noop,
        onDelete: noop,
      }),
    );

  it('says that another questionnaire open below is not kept, and what to do', () => {
    expect(markup(false)).not.toContain('merkt sich dieser Browser');
    expect(markup(true)).toContain('merkt sich dieser Browser den Fragebogen unten nicht');
    expect(markup(true)).toContain('Zwischenstand speichern');
  });
});

describe('error on the Stammdaten-Link screen (finding 5)', () => {
  const entry: MasterDataEntry = {
    key: 'betriebsnummer',
    question: 'Betriebsnummer',
    field: {
      id: 'betriebsnummer',
      role: 'arbeitgeber',
      type: 'text',
      label: 'Betriebsnummer',
      required: false,
      purpose: 'Test',
    },
    forms: ['Test'],
  };
  const markup = (error: string | undefined) =>
    renderToStaticMarkup(createElement(EntryInput, { entry, raw: '12', error, onChange: noop }));

  it('marks the input invalid and described by the message while there is one', () => {
    const shown = markup('Bitte 8 Ziffern.');
    expect(shown).toMatch(/<input[^>]*aria-invalid="true"/);
    expect(shown).toMatch(/<input[^>]*aria-describedby="master-betriebsnummer-error"/);
    expect(shown).toMatch(/<p[^>]*id="master-betriebsnummer-error"[^>]*>Bitte 8 Ziffern\.<\/p>/);
  });

  it('leaves the input alone without one', () => {
    const shown = markup(undefined);
    expect(shown).not.toContain('aria-invalid');
    // The button below names its question that way (2026-12-26).
    expect(shown).not.toMatch(/<input[^>]*aria-describedby/);
  });
});

describe('focus after removing a table row (finding 6)', () => {
  it('goes to the row moving up into its place, else to the new last one', () => {
    expect(rowAfterRemoval(['r1', 'r3'], 1)).toBe('r3');
    expect(rowAfterRemoval(['r1', 'r2'], 2)).toBe('r2');
    expect(rowAfterRemoval(['r2'], 0)).toBe('r2');
  });

  it('goes nowhere among the rows when none is left', () => {
    expect(rowAfterRemoval([], 0)).toBeUndefined();
  });

  it('can reach every row and the heading', () => {
    const form = tableForm();
    const started = enterRole(startSession(form, QUESTIONNAIRE_ID), 'person');
    if (!started.ok) throw new Error(started.message);
    const filled = answer(started.session, 'kinder', [
      { rowId: 'r1', kindName: 'Anna', kindGeburtsdatum: '01.02.2015', kindVerhaeltnis: null },
    ]);
    if (!filled.ok) throw new Error(filled.message);
    const session: Session = { ...filled.session, stepKey: 'question:kinder' };
    const field = session.form.definition.sections
      .flatMap((section) => section.fields)
      .find((candidate) => candidate.id === 'kinder');
    const step = stepsFor(session).find((candidate) => candidate.key === 'question:kinder');
    if (!field || step?.kind !== 'question') throw new Error('fixture changed');
    const shown = renderToStaticMarkup(
      createElement(TableStep, {
        session,
        field,
        step,
        steps: stepsFor(session),
        onSession: noop,
        onWarnings: noop,
        onTyped: noop,
      }),
    );
    expect(shown).toMatch(/<fieldset[^>]*id="field-kinder-r1-row"[^>]*tabindex="-1"/);
    expect(shown).toMatch(/<h2[^>]*id="field-kinder-main-label"[^>]*tabindex="-1"/);
    const table = source('TableStep.tsx');
    expect(table).toContain('focusAfterChange.current =');
    expect(table).toContain('document.getElementById(target)?.focus()');
  });
});

describe('reading files at the Kanzlei (finding 12)', () => {
  const screen = source('KanzleiScreen.tsx');
  const addFiles = screen.slice(screen.indexOf('const addFiles'), screen.indexOf('const [writing'));

  it('ends "Wird gelesen …" in a finally, so a failing reader never leaves it on', () => {
    expect(addFiles).toMatch(/finally \{[^}]*setBusy\(false\);\s*\}/s);
    expect(addFiles.match(/setBusy\(false\)/g)).toHaveLength(1);
  });

  it('reports a file whose reader failed and goes on with the next', () => {
    expect(addFiles).toMatch(
      /catch \(error\) \{[\s\S]{0,300}?unreadableFile\(error\)[\s\S]{0,40}?continue;/,
    );
    expect(unreadableFile(new Error('kaputt'))).toEqual({
      tone: 'error',
      text: 'Die Datei lässt sich nicht lesen.',
      detail: ['Error: kaputt'],
    });
  });
});

describe('repeated lines of a message (finding 13)', () => {
  it('keeps every line with a key of its own', () => {
    const keyed = keyedLines(['Gleich', 'Anders', 'Gleich']);
    expect(keyed.map((entry) => entry.line)).toEqual(['Gleich', 'Anders', 'Gleich']);
    expect(new Set(keyed.map((entry) => entry.key)).size).toBe(3);
  });

  it('is how the banner and the notice text key their lists', () => {
    const common = source('common.tsx');
    expect(common).not.toMatch(/key=\{line\}/);
    expect(common.match(/keyedLines\(/g)).toHaveLength(2);
  });
});

// Audit 2026-12-23, cycle 8 (auditor B, findings 1–3). The screens themselves: tests/e2e.
describe('nothing typed is dropped and no button does nothing, cycle 8', () => {
  it('lets „Zurück“ take over what a question or a table has typed', () => {
    expect(typedSince('', 'Müller')).toBe(true);
    expect(typedSince('Müller', '')).toBe(true);
    expect(typedSince('Vorschlag', 'Vorschlag')).toBe(false);
    const interview = source('InterviewScreen.tsx');
    expect(interview).toContain('if (typedSince(first.text, text)) leave(previousStep);');
    expect(interview).toContain('onBack={back}');
    expect(source('Nav.tsx')).toContain(
      'onClick={onBack ?? (() => onSession(previousStep(session)))}',
    );
    const table = source('TableStep.tsx');
    expect(table).toMatch(/className="back"\s+disabled=\{first\}\s+onClick=\{back\}/);
    expect(table).toContain('if (rows === untouched) return session;');
  });

  it('says when the signature pad takes no further stroke', () => {
    expect(source('SignatureScreen.tsx')).toMatch(
      /\{strokesFull\(strokes\) && \(\s+<p className="field-error" role="alert">/,
    );
  });

  it('locks „Daten speichern (JSON)“ while a file is written, like the PDF button', () => {
    const buttons = source('KanzleiScreen.tsx').match(
      /disabled=\{writing !== undefined\}\s+onClick=\{\(\) => void write\(group, '(?:json|pdf)'\)\}/g,
    );
    expect(buttons).toHaveLength(2);
  });
});

// Audit 2026-12-23, cycle 9 (auditor B): a protected interim link said „Kennwort oben“ with no
// password above it, and „ändern“ was out of reach.
describe('the chosen protection on the overview, cycle 9', () => {
  it('shows wherever a link is offered, not only once the PDF can be made', () => {
    expect(source('RolesScreen.tsx')).toContain(
      "{((anySealed && blockers.length === 0) || transfer.kind === 'link') && protection.status}",
    );
  });
});

// Audit 2026-12-23, cycle 11: outside the interview the arrow keys choose (RadioButtons), but the
// Stammdaten-Link form did not say so, so there they only moved the focus.
describe('radio keys outside the interview, cycle 11', () => {
  it('lets the arrows choose wherever a choice does not move on at once', () => {
    for (const name of ['MasterDataLinkForm.tsx', 'TableStep.tsx', 'SignatureScreen.tsx']) {
      expect(source(name)).toMatch(/^\s+selectOnArrow$/m);
    }
    expect(source('InterviewScreen.tsx')).not.toContain('selectOnArrow');
  });
});

// Audit 2026-12-24: a calendar as a question of its own moved on with the first day tapped.
describe('a calendar as a question of its own', () => {
  it('stays on its step after a tap, so that further days can be marked', () => {
    const raw = structuredClone(tableForm().definition);
    const owned = { role: 'person', required: false, purpose: 'Test' };
    raw.sections[0]?.fields.push(
      { ...owned, id: 'monat', type: 'month', label: 'Monat' },
      {
        ...owned,
        id: 'abwesenheit',
        type: 'calendar',
        label: 'Abwesenheit',
        monthFrom: 'monat',
        options: [{ id: 'urlaub', label: 'Urlaub' }],
      },
    );
    const started = enterRole(startSession(registeredFrom(raw), QUESTIONNAIRE_ID), 'person');
    if (!started.ok) throw new Error(started.message);
    const filled = answer(started.session, 'monat', '11.2026');
    if (!filled.ok) throw new Error(filled.message);
    let session: Session = { ...filled.session, stepKey: 'question:abwesenheit' };
    const tap = (days: string[]) => {
      calendar.tap = undefined;
      renderToStaticMarkup(
        createElement(InterviewScreen, {
          session,
          forms: [],
          onSession: (next: Session) => {
            session = next;
          },
          onBanner: noop,
          onTyped: noop,
          onSign: noop,
          onPause: noop,
          onSaveInterim: noop,
          onSaveLink: undefined,
          onDiscard: noop,
        }),
      );
      if (!calendar.tap) throw new Error('no calendar shown');
      (calendar.tap as (raw: string[]) => void)(days);
    };
    tap(['2026-11-03:urlaub']);
    expect(session.stepKey).toBe('question:abwesenheit');
    tap(['2026-11-03:urlaub', '2026-11-04:urlaub']);
    expect(session.stepKey).toBe('question:abwesenheit');
    expect(currentPart(session.questionnaire, 'person')?.data['abwesenheit']).toEqual([
      '2026-11-03:urlaub',
      '2026-11-04:urlaub',
    ]);
  });
});

// Audit 2026-12-25: the browser cut a text at the field's maximum without a word, so half a first name
// or half a list of restrictions was signed.
describe('a text longer than its field takes', () => {
  const NAMES = 'Maximilian Alexander Friedrich Wilhelm';
  const NOTE = 'Zu lang: höchstens 30 Zeichen, bitte um 8 kürzen.';
  const name: FieldDefinition = {
    id: 'vorname',
    role: 'person',
    type: 'text',
    label: 'Vornamen',
    required: true,
    purpose: 'Test',
    maxLength: 30,
  };
  const input = (field: FieldDefinition, text: string, errorId?: string) =>
    renderToStaticMarkup(
      createElement(FieldInput, {
        field,
        id: 'field-vorname',
        value: undefined,
        text,
        onText: noop,
        onChoose: noop,
        onSubmit: noop,
        ...(errorId === undefined ? {} : { errorId }),
      }),
    );

  it('stays whole in the box, and a line says so at once', () => {
    for (const field of [name, { ...name, multiline: true }]) {
      expect(input(field, NAMES)).toContain(NAMES);
      expect(input(field, NAMES)).toContain(NOTE);
      expect(input(field, NAMES).toLowerCase()).not.toContain('maxlength');
      expect(input(field, 'Maximilian')).not.toContain('Zu lang');
    }
    expect(source('SignatureScreen.tsx')).not.toContain('maxLength');
  });

  it('is named once: the message of „Weiter“ takes the place of the line', () => {
    expect(input(name, NAMES, 'field-vorname-error')).not.toContain('Zu lang');
  });

  // The table and the Stammdaten-Link form show their entries with the same component.
  it('is refused in a table cell too', () => {
    const table: FieldDefinition = {
      id: 'kinder',
      role: 'person',
      type: 'repeatGroup',
      label: 'Kinder',
      required: false,
      purpose: 'Test',
      columns: [name],
    };
    expect(normalizeRows(table, [{ rowId: 'r1', vorname: NAMES }])).toEqual({
      ok: false,
      issue: 'text.tooLong',
      row: 0,
      column: 'vorname',
    });
    for (const file of ['TableStep.tsx', 'MasterDataLinkForm.tsx'])
      expect(source(file)).toContain('<FieldInput');
  });
});

// Audit 2026-12-25: a SEPA mandate or a client's consent was to go into a „Personalakte“ too.
describe('where the Kanzlei files the PDF', () => {
  it('names no Personalakte, which only the payroll has: button, message, start page and PDF', () => {
    const shown = ['ui/KanzleiScreen.tsx', 'ui/StartScreen.tsx', 'io/pdfWriter.ts'];
    for (const file of shown)
      expect(readFileSync(`src/${file}`, 'utf8'), file).not.toContain('Personalakte');
    // The Erfassungsblatt is made for the payroll only.
    const messages = source('pdfActions.ts').match(/text: .*Personalakte.*|\? .*Personalakte.*/g);
    expect(messages).toEqual([expect.stringContaining('Erfassungsblatt')]);
  });
});

describe('what the start page says about the browser memory', () => {
  it('names every way the kept questionnaire goes (resume.ts), not only the PDF and discarding', () => {
    const text = /'([^']*merkt sich dieser Browser[^']*)'/.exec(source('StartScreen.tsx'))?.[1];
    for (const word of ['7 Tage', 'PDF', 'Zwischenstand', 'Link', 'geschlossen', 'verworfen'])
      expect(text).toContain(word);
  });

  // Tobias 2026-12-25: „höchstens 7 Tage“ was untrue for whoever never opens the app again.
  it('promises the deletion only for the next opening after 7 days', () => {
    for (const file of ['StartScreen.tsx', 'ResumeOffer.tsx'])
      expect(source(file).toLowerCase()).toContain(
        'nach 7 tagen wird er beim nächsten öffnen dieser seite gelöscht',
      );
    for (const file of ['StartScreen.tsx', 'ResumeOffer.tsx', 'App.tsx'])
      expect(source(file)).not.toContain('höchstens 7 Tage');
  });
});
